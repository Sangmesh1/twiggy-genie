"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock, Package, RefreshCw, XCircle } from "lucide-react";
import type { OrderRecord } from "@/lib/types";

interface OrdersPanelProps {
  isLoggedIn: boolean;
  highlightOrderId: string | null;
  onRequestAuth: () => void;
}

const STATUS_STYLE: Record<string, string> = {
  PLACED: "bg-blue-50 text-blue-700 border-blue-200",
  ACCEPTED: "bg-indigo-50 text-indigo-700 border-indigo-200",
  PREPARING: "bg-amber-50 text-amber-700 border-amber-200",
  OUT_FOR_DELIVERY: "bg-orange-50 text-orange-700 border-orange-200",
  DELIVERED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  CANCELLED: "bg-red-50 text-red-700 border-red-200",
};

export function OrdersPanel({ isLoggedIn, highlightOrderId, onRequestAuth }: OrdersPanelProps) {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeStreamId, setActiveStreamId] = useState<string | null>(null);

  async function fetchOrders() {
    if (!isLoggedIn) return;
    setLoading(true);
    try {
      const res = await fetch("/api/orders");
      if (res.ok) {
        const data = await res.json();
        setOrders(data.orders ?? []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchOrders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoggedIn, highlightOrderId]);

  // G3: Subscribe to SSE live order tracking stream for the newest active order
  useEffect(() => {
    if (!isLoggedIn) return;
    const target =
      (highlightOrderId
        ? orders.find((o) => o.id === highlightOrderId)
        : undefined) ??
      orders.find((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED");

    if (!target || target.status === "DELIVERED" || target.status === "CANCELLED") {
      setActiveStreamId(null);
      return;
    }

    setActiveStreamId(target.id);
    const es = new EventSource(`/api/orders/${target.id}/stream`);

    es.addEventListener("status", (e) => {
      try {
        const updated = JSON.parse((e as MessageEvent).data) as OrderRecord;
        setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      } catch {
        // Ignore parse issues
      }
    });

    es.addEventListener("done", () => {
      es.close();
      setActiveStreamId(null);
    });

    es.onerror = () => {
      es.close();
      setActiveStreamId(null);
    };

    return () => {
      es.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoggedIn, highlightOrderId, orders.length]);

  async function handleCancel(orderId: string) {
    const res = await fetch(`/api/orders/${orderId}/cancel`, { method: "POST" });
    if (res.ok) {
      await fetchOrders();
    }
  }

  if (!isLoggedIn) {
    return (
      <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
        <Package className="h-10 w-10 text-slate-300 mb-3" />
        <p className="text-sm font-semibold text-slate-800">Sign in to track orders</p>
        <button
          onClick={onRequestAuth}
          className="mt-3 rounded-xl bg-[#fc8019] text-white px-4 py-2 text-xs font-semibold"
        >
          Sign in
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-[#e7e2da]">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Your Orders</h3>
          <p className="text-[11px] text-slate-500">
            {activeStreamId ? `Live SSE tracking ${activeStreamId}` : "Simulated lifecycle tracking"}
          </p>
        </div>
        <button
          onClick={fetchOrders}
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          title="Refresh orders"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {orders.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-500">
          No orders yet. Place your first order to watch live status updates!
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto space-y-3 pr-0.5">
          {orders.map((order) => {
            const cancellable =
              order.status === "PLACED" ||
              order.status === "ACCEPTED" ||
              order.status === "PREPARING";
            return (
              <div
                key={order.id}
                className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-900">{order.restaurant_name}</p>
                    <p className="text-[10px] font-mono text-slate-400">{order.id}</p>
                  </div>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                      STATUS_STYLE[order.status] ?? "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {order.status.replaceAll("_", " ")}
                  </span>
                </div>

                <div className="text-[11px] text-slate-600 space-y-0.5">
                  {order.items.map((i) => (
                    <div key={i.dish_id} className="flex justify-between">
                      <span>
                        {i.quantity}x {i.dish_name}
                      </span>
                      <span>₹{i.line_total}</span>
                    </div>
                  ))}
                  <div className="flex justify-between font-bold text-slate-900 pt-1 border-t border-slate-100">
                    <span>Total</span>
                    <span>₹{order.total}</span>
                  </div>
                </div>

                <div className="space-y-1 pt-1">
                  {order.timeline.map((step) => (
                    <div
                      key={step.status}
                      className={`flex items-center gap-2 text-[11px] ${
                        step.reached ? "text-slate-800 font-medium" : "text-slate-400"
                      }`}
                    >
                      {step.status === "CANCELLED" ? (
                        <XCircle className="h-3.5 w-3.5 text-red-500 shrink-0" />
                      ) : step.reached ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                      ) : (
                        <Clock className="h-3.5 w-3.5 text-slate-300 shrink-0" />
                      )}
                      <span>{step.label}</span>
                    </div>
                  ))}
                </div>

                {cancellable && (
                  <button
                    onClick={() => handleCancel(order.id)}
                    className="w-full rounded-lg border border-red-200 text-red-600 hover:bg-red-50 py-1.5 text-[11px] font-semibold transition"
                  >
                    Cancel Order
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
