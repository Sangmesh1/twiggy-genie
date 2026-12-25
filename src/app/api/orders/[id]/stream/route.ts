import { NextRequest } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { trackOrder } from "@/lib/services/orders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * G3: Live order tracking pushed over Server-Sent Events (SSE).
 * Emits updates every 4 seconds until the order reaches DELIVERED or CANCELLED,
 * or until the client closes the connection (capped at 60s per serverless call).
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const { id } = await context.params;
  const encoder = new TextEncoder();
  let closed = false;

  const stream = new ReadableStream({
    async start(controller) {
      const sendEvent = (event: string, data: unknown) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      const started = Date.now();
      let lastStatus = "";

      while (!closed && Date.now() - started < 55_000) {
        try {
          const tracked = await trackOrder(user.id, id);
          if (!tracked.ok) {
            sendEvent("error", tracked);
            break;
          }

          if (tracked.order.status !== lastStatus) {
            lastStatus = tracked.order.status;
            sendEvent("status", tracked.order);
          }

          if (
            tracked.order.status === "DELIVERED" ||
            tracked.order.status === "CANCELLED"
          ) {
            sendEvent("done", { order_id: id, status: tracked.order.status });
            break;
          }
        } catch {
          sendEvent("error", { message: "Temporary tracking error" });
          break;
        }

        await new Promise((r) => setTimeout(r, 4000));
      }

      if (!closed) {
        closed = true;
        controller.close();
      }
    },
    cancel() {
      closed = true;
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
