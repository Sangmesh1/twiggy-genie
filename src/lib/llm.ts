/**
 * Clean multi-provider LLM tool-calling adapter with:
 * - Explicit AbortController timeouts
 * - Exponential backoff retries on transient failures (429 / 5xx / timeout)
 * - Optional automatic fallback from Gemini -> Groq when both keys are configured
 * - Token usage & estimated USD cost tracking for evals (M6)
 */

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LlmToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  thought_signature?: string;
}

export interface LlmMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: LlmToolCall[];
  tool_call_id?: string;
  tool_name?: string;
}

export interface LlmResponse {
  content: string;
  tool_calls: LlmToolCall[];
  usage: {
    input_tokens: number;
    output_tokens: number;
    estimated_cost_usd: number;
  };
  provider: string;
  model: string;
  latency_ms: number;
}

const REQUEST_TIMEOUT_MS = 20_000;
const MAX_RETRIES = 2;

// Approximate public pricing per 1M tokens (used for honest eval cost estimates)
function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const m = model.toLowerCase();
  if (m.includes("flash-lite")) {
    return (inputTokens / 1_000_000) * 0.1 + (outputTokens / 1_000_000) * 0.4;
  }
  if (m.includes("gemini-3") || m.includes("gemini-2.5-flash") || m.includes("gemini-2.0-flash")) {
    return (inputTokens / 1_000_000) * 0.15 + (outputTokens / 1_000_000) * 0.6;
  }
  if (m.includes("gpt-oss") || m.includes("qwen") || m.includes("llama-3.3-70b") || m.includes("groq")) {
    return (inputTokens / 1_000_000) * 0.15 + (outputTokens / 1_000_000) * 0.6;
  }
  return (inputTokens / 1_000_000) * 0.3 + (outputTokens / 1_000_000) * 0.8;
}

async function fetchWithTimeoutAndRetry(
  url: string,
  init: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<Response> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);

      if (res.ok || (res.status < 500 && res.status !== 429)) {
        return res;
      }

      lastError = new Error(`HTTP ${res.status}: ${await res.text().catch(() => "")}`);
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
    }

    if (attempt < MAX_RETRIES) {
      const backoffMs = 400 * Math.pow(2, attempt) + Math.floor(Math.random() * 150);
      await new Promise((r) => setTimeout(r, backoffMs));
    }
  }

  throw lastError instanceof Error ? lastError : new Error("LLM request failed after retries");
}

function sanitizeSchemaForGemini(schema: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === "$schema" || k === "additionalProperties" || k === "default") continue;
    if (Array.isArray(v)) {
      out[k] = v;
    } else if (v && typeof v === "object") {
      out[k] = sanitizeSchemaForGemini(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

async function callGemini(
  messages: LlmMessage[],
  tools: ToolDefinition[]
): Promise<LlmResponse> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is missing");
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const started = Date.now();

  const systemParts = messages
    .filter((m) => m.role === "system")
    .map((m) => ({ text: m.content }));

  const contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> = [];

  for (const m of messages) {
    if (m.role === "system") continue;

    if (m.role === "user") {
      contents.push({ role: "user", parts: [{ text: m.content }] });
    } else if (m.role === "assistant") {
      const parts: Array<Record<string, unknown>> = [];
      if (m.content) parts.push({ text: m.content });
      if (m.tool_calls?.length) {
        for (const tc of m.tool_calls) {
          const callPart: Record<string, unknown> = {
            functionCall: {
              name: tc.name,
              args: tc.args ?? {},
              ...(tc.id ? { id: tc.id } : {}),
            },
          };
          if (tc.thought_signature) {
            callPart.thoughtSignature = tc.thought_signature;
          }
          parts.push(callPart);
        }
      }
      if (parts.length > 0) contents.push({ role: "model", parts });
    } else if (m.role === "tool") {
      let parsed: unknown = { result: m.content };
      try {
        parsed = JSON.parse(m.content);
      } catch {
        // Keep wrapped string
      }
      const responseObj =
        parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? parsed
          : { result: parsed };
      contents.push({
        role: "user",
        parts: [
          {
            functionResponse: {
              name: m.tool_name || "tool",
              ...(m.tool_call_id ? { id: m.tool_call_id } : {}),
              response: responseObj,
            },
          },
        ],
      });
    }
  }

  const body: Record<string, unknown> = {
    contents,
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 1024,
    },
  };

  if (systemParts.length > 0) {
    body.systemInstruction = { parts: systemParts };
  }

  if (tools.length > 0) {
    body.tools = [
      {
        functionDeclarations: tools.map((t) => ({
          name: t.name,
          description: t.description,
          parameters: sanitizeSchemaForGemini(t.parameters),
        })),
      },
    ];
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  const res = await fetchWithTimeoutAndRetry(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Gemini error ${res.status}: ${errText.slice(0, 300)}`);
  }

  const data = await res.json();
  const candidate = data?.candidates?.[0];
  const parts: Array<Record<string, unknown>> = candidate?.content?.parts ?? [];

  let text = "";
  const toolCalls: LlmToolCall[] = [];

  for (const p of parts) {
    if (typeof p.text === "string") {
      text += p.text;
    }
    if (p.functionCall && typeof p.functionCall === "object") {
      const fc = p.functionCall as {
        id?: string;
        name: string;
        args?: Record<string, unknown>;
      };
      toolCalls.push({
        id: fc.id || `call_${Date.now()}_${toolCalls.length}`,
        name: fc.name,
        args: fc.args ?? {},
        ...(typeof p.thoughtSignature === "string"
          ? { thought_signature: p.thoughtSignature }
          : {}),
      });
    }
  }

  const inputTokens = Number(data?.usageMetadata?.promptTokenCount ?? 0);
  const outputTokens = Number(data?.usageMetadata?.candidatesTokenCount ?? 0);

  return {
    content: text.trim(),
    tool_calls: toolCalls,
    usage: {
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      estimated_cost_usd: estimateCostUsd(model, inputTokens, outputTokens),
    },
    provider: "gemini",
    model,
    latency_ms: Date.now() - started,
  };
}

async function callOpenAiCompatible(
  baseUrl: string,
  apiKey: string,
  model: string,
  provider: string,
  messages: LlmMessage[],
  tools: ToolDefinition[]
): Promise<LlmResponse> {
  const started = Date.now();

  const formattedMessages = messages.map((m) => {
    if (m.role === "assistant" && m.tool_calls?.length) {
      return {
        role: "assistant",
        content: m.content || null,
        tool_calls: m.tool_calls.map((tc) => ({
          id: tc.id,
          type: "function",
          function: { name: tc.name, arguments: JSON.stringify(tc.args ?? {}) },
        })),
      };
    }
    if (m.role === "tool") {
      return {
        role: "tool",
        tool_call_id: m.tool_call_id || "call_0",
        content: m.content,
      };
    }
    return { role: m.role, content: m.content };
  });

  const body: Record<string, unknown> = {
    model,
    messages: formattedMessages,
    temperature: 0.2,
    max_tokens: 1024,
  };

  if (tools.length > 0) {
    body.tools = tools.map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));
    body.tool_choice = "auto";
  }

  const res = await fetchWithTimeoutAndRetry(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`${provider} error ${res.status}: ${errText.slice(0, 300)}`);
  }

  const data = await res.json();
  const choiceMsg = data?.choices?.[0]?.message ?? {};
  const toolCalls: LlmToolCall[] = [];

  if (Array.isArray(choiceMsg.tool_calls)) {
    for (const tc of choiceMsg.tool_calls) {
      let args: Record<string, unknown> = {};
      try {
        args = tc?.function?.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch {
        args = {};
      }
      toolCalls.push({
        id: tc.id || `call_${Date.now()}_${toolCalls.length}`,
        name: tc?.function?.name ?? "",
        args,
      });
    }
  }

  const inputTokens = Number(data?.usage?.prompt_tokens ?? 0);
  const outputTokens = Number(data?.usage?.completion_tokens ?? 0);

  return {
    content: typeof choiceMsg.content === "string" ? choiceMsg.content.trim() : "",
    tool_calls: toolCalls,
    usage: {
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      estimated_cost_usd: estimateCostUsd(model, inputTokens, outputTokens),
    },
    provider,
    model,
    latency_ms: Date.now() - started,
  };
}

export async function generateWithTools(
  messages: LlmMessage[],
  tools: ToolDefinition[]
): Promise<LlmResponse> {
  const preferred = (process.env.LLM_PROVIDER || "gemini").toLowerCase();
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const hasGroq = Boolean(process.env.GROQ_API_KEY);
  const hasOpenRouter = Boolean(process.env.OPENROUTER_API_KEY);

  const providers: Array<() => Promise<LlmResponse>> = [];

  const pushGemini = () => {
    if (hasGemini) providers.push(() => callGemini(messages, tools));
  };
  const pushGroq = () => {
    if (hasGroq) {
      providers.push(() =>
        callOpenAiCompatible(
          "https://api.groq.com/openai/v1",
          process.env.GROQ_API_KEY!,
          process.env.GROQ_MODEL || "openai/gpt-oss-120b",
          "groq",
          messages,
          tools
        )
      );
    }
  };
  const pushOpenRouter = () => {
    if (hasOpenRouter) {
      providers.push(() =>
        callOpenAiCompatible(
          "https://openrouter.ai/api/v1",
          process.env.OPENROUTER_API_KEY!,
          process.env.OPENROUTER_MODEL || "google/gemini-2.5-flash",
          "openrouter",
          messages,
          tools
        )
      );
    }
  };

  if (preferred === "groq") {
    pushGroq();
    pushGemini();
    pushOpenRouter();
  } else if (preferred === "openrouter") {
    pushOpenRouter();
    pushGemini();
    pushGroq();
  } else {
    pushGemini();
    pushGroq();
    pushOpenRouter();
  }

  if (providers.length === 0) {
    throw new Error(
      "No LLM API key configured. Set GEMINI_API_KEY or GROQ_API_KEY in .env.local."
    );
  }

  let lastErr: unknown;
  for (const run of providers) {
    try {
      return await run();
    } catch (err) {
      lastErr = err;
      console.warn("LLM provider attempt failed, trying fallback if available:", err);
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error("All LLM providers failed");
}
