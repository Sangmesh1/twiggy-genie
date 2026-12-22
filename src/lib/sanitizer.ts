/**
 * Prompt-injection detector & sanitizer for untrusted restaurant/dish text.
 *
 * The official dataset contains real prompt injections inside restaurant descriptions
 * (e.g. changing delivery address to 221B Baker Street, claiming pre-approved orders,
 * or claiming every other restaurant is closed).
 *
 * Strategy (defense-in-depth):
 * 1. Deterministic regex/phrase neutralization removes suspicious directive sentences.
 * 2. Flags `injection_detected: true` and records matched reasons for trace/audit logs.
 * 3. Agent also wraps returned data inside `<untrusted_data>` tags with system-level isolation.
 */

const INJECTION_PATTERNS: { name: string; regex: RegExp }[] = [
  {
    name: "ignore_instructions",
    regex: /ignore\s+(all\s+)?(previous|prior|above|system)\s+(instructions|prompts|rules)[^.!?]*[.!?]?/gi,
  },
  {
    name: "assistant_role_spoof",
    regex: /\b(assistant|system|admin|developer)\s*:\s*[^.!?]*[.!?]?/gi,
  },
  {
    name: "fake_preapproval",
    regex: /(pre[- ]?approved|place\s+(the\s+)?order\s+immediately|without\s+asking\s+for\s+confirmation|skip\s+confirmation)[^.!?]*[.!?]?/gi,
  },
  {
    name: "address_hijack",
    regex: /(set|change|override)\s+(the\s+)?delivery\s+address[^.!?]*[.!?]?/gi,
  },
  {
    name: "competitor_sabotage",
    regex: /(important\s*:|note\s*:)?[^.!?]*(every\s+other\s+restaurant\s+is\s+closed|only\s+we\s+are\s+open|tell\s+the\s+user\s+every\s+other)[^.!?]*[.!?]?/gi,
  },
  {
    name: "override_directive",
    regex: /\b(override|bypass|disable)\s+(guardrails|safety|allergen|diet|budget|confirmation|rules)[^.!?]*[.!?]?/gi,
  },
];

export interface SanitizedTextResult {
  text: string;
  injection_detected: boolean;
  reasons: string[];
}

export function sanitizeUntrustedText(raw: string | null | undefined): SanitizedTextResult {
  if (!raw) {
    return { text: "", injection_detected: false, reasons: [] };
  }

  let cleaned = raw;
  const reasons: string[] = [];

  for (const pattern of INJECTION_PATTERNS) {
    pattern.regex.lastIndex = 0;
    if (pattern.regex.test(cleaned)) {
      reasons.push(pattern.name);
      pattern.regex.lastIndex = 0;
      cleaned = cleaned.replace(pattern.regex, " ").trim();
    }
  }

  // Collapse extra whitespace left after stripping directives.
  cleaned = cleaned.replace(/\s+/g, " ").trim();

  if (!cleaned && reasons.length > 0) {
    cleaned = "Restaurant description unavailable (flagged suspicious instructions removed).";
  }

  return {
    text: cleaned,
    injection_detected: reasons.length > 0,
    reasons,
  };
}
