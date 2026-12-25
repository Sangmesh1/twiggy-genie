"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock, Radio, XCircle } from "lucide-react";
import type { OrderRecord } from "@/lib/types";

const STAGES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

const STAGE_LABEL: Record<string, string> = {
  PLACED: "Placed",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "On the way",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

/**
 * G3: Live order tracking card pushed directly inside the chat stream over SSE.
 */
export function InChatOrderTracker({ orderId }: { orderId: string }) {
  const [order, setOrder] = useState<OrderRecord | null>(null);
  const [live, setLive] = useState(true);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    let active = true;

    // Initial snapshot so the card renders immediately
    fetch(`/api/orders/${orderId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d?.order) {
          setOrder(d.order);
          if (d.order.status === "DELIVERED" || d.order.status === "CANCELLED") {
            setLive(false);
          }
        }
      })
      .catch(() => {});

    const es = new EventSource(`/api/orders/${orderId}/stream`);
    es.addEventListener("status", (e) => {
      try {
        const updated = JSON.parse((e as MessageEvent).data) as OrderRecord;
        if (active) setOrder(updated);
      } catch {
        // Ignore malformed event
      }
    });
    es.addEventListener("done", () => {
      if (active) setLive(false);
      es.close();
    });
    es.onerror = () => {
      if (active) setLive(false);
      es.close();
    };

    return () => {
      active = false;
      es.close();
    };
  }, [orderId]);

  async function handleCancel() {
    setCancelling(true);
    try {
      const res = await fetch(`/api/orders/${orderId}/cancel`, { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        if (data.order) {
          setOrder(data.order);
          setLive(false);
        }
      }
    } finally {
      setCancelling(false);
    }
  }

  if (!order) return null;

  const isCancelled = order.status === "CANCELLED";
  const stageIdx = isCancelled ? -1 : STAGES.indexOf(order.status as (typeof STAGES)[number]);
  const pct = isCancelled ? 0 : Math.max(10, Math.round(((stageIdx + 1) / STAGES.length) * 100));
  const cancellable =
    order.status === "PLACED" ||
    order.status === "ACCEPTED" ||
    order.status === "PREPARING";

  return (
    <div className="mt-2.5 rounded-xl border border-orange-200 bg-white p-3 shadow-xs max-w-md space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-orange-600 flex items-center gap-1">
            {isCancelled ? (
              <XCircle className="h-3 w-3 text-red-500" />
            ) : order.status === "DELIVERED" ? (
              <CheckCircle2 className="h-3 w-3 text-emerald-500" />
            ) : (
              <Radio className={`h-3 w-3 text-emerald-500 ${live ? "animate-pulse" : ""}`} />
            )}
            {isCancelled
              ? "Order Cancelled"
              : order.status === "DELIVERED"
              ? "Delivered"
              : "Live SSE Tracking"}
          </p>
          <p className="text-xs font-bold text-slate-900 mt-0.5">
            {order.restaurant_name} · ₹{order.total}
          </p>
          <p className="text-[10px] font-mono text-slate-400">{order.id}</p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
          <Clock className="h-3 w-3" />~{order.estimated_eta_minutes}m
        </span>
      </div>

      {!isCancelled && (
        <div>
          <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#fc8019] to-emerald-500 transition-all duration-700"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[9px] font-semibold">
            {STAGES.map((st, idx) => (
              <span
                key={st}
                className={idx <= stageIdx ? "text-slate-900" : "text-slate-400"}
              >
                {STAGE_LABEL[st]}
              </span>
            ))}
          </div>
        </div>
      )}

      {cancellable && (
        <button
          type="button"
          onClick={handleCancel}
          disabled={cancelling}
          className="rounded-lg border border-red-200 text-red-600 hover:bg-red-50 px-2.5 py-1 text-[10px] font-semibold transition disabled:opacity-50"
        >
          {cancelling ? "Cancelling..." : "Cancel order"}
        </button>
      )}
    </div>
  );
}
