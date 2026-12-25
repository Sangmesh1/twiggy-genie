import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth";
import { runGenieAgent } from "@/lib/agent";
import { query } from "@/lib/db";
import { viewCart } from "@/lib/services/cart";
import type { ToolTraceEntry } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const chatRequestSchema = z.object({
  message: z.string().min(1).max(1500),
  session_id: z.string().min(1).max(80).default("default"),
});

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const sessionId = req.nextUrl.searchParams.get("session_id") || "default";
  const rows = await query<{
    id: number;
    role: "user" | "assistant";
    content: string;
    tool_trace: ToolTraceEntry[] | null;
    created_at: string;
  }>(
    `SELECT id, role, content, tool_trace, created_at
     FROM chat_messages
     WHERE user_id = $1 AND session_id = $2
     ORDER BY created_at ASC
     LIMIT 60`,
    [user.id, sessionId]
  );

  return NextResponse.json({ messages: rows });
}

export async function DELETE(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const sessionId = req.nextUrl.searchParams.get("session_id") || "default";
  await query(
    `DELETE FROM chat_messages WHERE user_id = $1 AND session_id = $2`,
    [user.id, sessionId]
  );
  return NextResponse.json({ ok: true });
}

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return NextResponse.json({ error: "Please sign in to chat with Genie." }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = chatRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Enter a message between 1 and 1500 characters." },
      { status: 400 }
    );
  }

  const { message, session_id: sessionId } = parsed.data;

  // Load recent conversation history for multi-turn edits ("make it two", "swap paneer...")
  const historyRows = await query<{ role: "user" | "assistant"; content: string }>(
    `SELECT role, content
     FROM (
       SELECT role, content, created_at
       FROM chat_messages
       WHERE user_id = $1 AND session_id = $2
       ORDER BY created_at DESC
       LIMIT 10
     ) sub
     ORDER BY created_at ASC`,
    [user.id, sessionId]
  );

  await query(
    `INSERT INTO chat_messages (user_id, session_id, role, content)
     VALUES ($1, $2, 'user', $3)`,
    [user.id, sessionId, message]
  );

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      // Keep-alive heartbeat prevents proxies/browsers from closing idle SSE streams
      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          clearInterval(heartbeat);
        }
      }, 8000);

      try {
        const result = await runGenieAgent(user, historyRows, message, {
          onTrace(entry) {
            send("tool_trace", entry);
          },
        });

        await query(
          `INSERT INTO chat_messages (user_id, session_id, role, content, tool_trace)
           VALUES ($1, $2, 'assistant', $3, $4::jsonb)`,
          [user.id, sessionId, result.reply, JSON.stringify(result.tool_trace)]
        );

        const cart = await viewCart(user);

        // Stream reply chunks smoothly for a responsive feel (G1)
        const words = result.reply.split(/(\s+)/);
        const chunkSize = 6;
        for (let i = 0; i < words.length; i += chunkSize) {
          send("delta", { text: words.slice(i, i + chunkSize).join("") });
          if (i + chunkSize < words.length) {
            await new Promise((r) => setTimeout(r, 12));
          }
        }

        send("done", {
          reply: result.reply,
          tool_trace: result.tool_trace,
          metrics: result.metrics,
          degraded: result.degraded,
          cart,
        });
      } catch (err) {
        console.error("Chat stream error:", err);
        send("error", { message: "Something went wrong while talking to Genie." });
      } finally {
        clearInterval(heartbeat);
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
