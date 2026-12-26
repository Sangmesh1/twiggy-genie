"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Minus,
  Plus,
  ShieldAlert,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import type { CartSummary } from "@/lib/types";

interface CartPanelProps {
  cart: CartSummary;
  userBudget: number;
  isLoggedIn: boolean;
  onRefreshCart: () => Promise<void>;
  onOrderPlaced: (orderId: string) => void;
  onRequestAuth: () => void;
}

interface PreviewState {
  confirmation_id: string;
  expires_at: string;
  requires_high_value_confirmation: boolean;
  exceeds_user_budget: boolean;
  warnings: string[];
  delivery_address: string;
}

export function CartPanel({
  cart,
  userBudget,
  isLoggedIn,
  onRefreshCart,
  onOrderPlaced,
  onRequestAuth,
}: CartPanelProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [highValueAck, setHighValueAck] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function updateQty(dishId: string, nextQty: number) {
    setBusyId(dishId);
    setError("");
    setPreview(null);
    setHighValueAck(false);
    try {
      const res = await fetch("/api/cart/items", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dish_id: dishId, quantity: nextQty }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.message || d.error || "Could not update item");
      }
      await onRefreshCart();
    } finally {
      setBusyId(null);
    }
  }

  async function handleClear() {
    setBusyId("clear");
    setPreview(null);
    setHighValueAck(false);
    setError("");
    try {
      await fetch("/api/cart", { method: "DELETE" });
      await onRefreshCart();
    } finally {
      setBusyId(null);
    }
  }

  async function handlePreview() {
    setBusyId("preview");
    setError("");
    setSuccess("");
    setHighValueAck(false);
    try {
      const res = await fetch("/api/orders/preview", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.message || data.error || "Preview failed");
        return;
      }
      setPreview({
        confirmation_id: data.confirmation_id,
        expires_at: data.expires_at,
        requires_high_value_confirmation: Boolean(data.requires_high_value_confirmation),
        exceeds_user_budget: Boolean(data.exceeds_user_budget),
        warnings: data.warnings ?? [],
        delivery_address: data.delivery_address,
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handlePlaceOrder() {
    if (!preview) return;
    setBusyId("place");
    setError("");
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmation_id: preview.confirmation_id,
          confirm_high_value: highValueAck,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.message || data.error || "Order failed");
        return;
      }
      setPreview(null);
      setHighValueAck(false);
      setSuccess(`Order ${data.order.id} placed!`);
      await onRefreshCart();
      onOrderPlaced(data.order.id);
    } finally {
      setBusyId(null);
    }
  }

  if (!isLoggedIn) {
    return (
      <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
        <div className="h-12 w-12 rounded-2xl bg-orange-50 flex items-center justify-center text-orange-500 mb-3">
          <ShoppingBag className="h-6 w-6" />
        </div>
        <h3 className="font-semibold text-slate-900 text-sm">Sign in to use your cart</h3>
        <p className="text-xs text-slate-500 mt-1 mb-4">
          Every cart is isolated per user and protected by code-level diet & allergen checks.
        </p>
        <button
          onClick={onRequestAuth}
          className="rounded-xl bg-[#fc8019] hover:bg-[#ea580c] text-white px-4 py-2 text-xs font-semibold"
        >
          Sign in / Demo Login
        </button>
      </div>
    );
  }

  if (cart.items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
        <div className="h-12 w-12 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400 mb-3">
          <ShoppingBag className="h-6 w-6" />
        </div>
        <h3 className="font-semibold text-slate-800 text-sm">Your cart is empty</h3>
        <p className="text-xs text-slate-500 mt-1">
          Ask Genie in chat or browse restaurants to add safe dishes.
        </p>
        {success && (
          <div className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
            <CheckCircle2 className="h-4 w-4" />
            {success}
          </div>
        )}
      </div>
    );
  }

  const exceedsBudget = userBudget > 0 && cart.total > userBudget;
  const highValue = cart.total > 2000;

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#e7e2da]">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-orange-600">
            Ordering from
          </p>
          <h3 className="font-bold text-slate-900 text-sm">{cart.restaurant_name}</h3>
          {cart.estimated_eta_minutes !== null && (
            <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
              <Clock className="h-3.5 w-3.5" />~{cart.estimated_eta_minutes} mins delivery
            </p>
          )}
        </div>
        <button
          onClick={handleClear}
          disabled={busyId === "clear"}
          title="Clear cart"
          aria-label="Clear cart"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 transition"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto py-3 space-y-2.5">
        {cart.items.map((item) => (
          <div
            key={item.dish_id}
            className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-2.5"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span
                  className={`h-2.5 w-2.5 rounded-xs border shrink-0 flex items-center justify-center ${
                    item.veg_type === "veg"
                      ? "border-emerald-600"
                      : item.veg_type === "egg"
                      ? "border-amber-500"
                      : "border-red-600"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      item.veg_type === "veg"
                        ? "bg-emerald-600"
                        : item.veg_type === "egg"
                        ? "bg-amber-500"
                        : "bg-red-600"
                    }`}
                  />
                </span>
                <p className="text-xs font-semibold text-slate-900 truncate">{item.dish_name}</p>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                ₹{item.unit_price} each · {item.jain_friendly ? "Jain · " : ""}
                Spice {item.spice_level}/5
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={() => updateQty(item.dish_id, item.quantity - 1)}
                disabled={busyId === item.dish_id}
                aria-label={`Decrease quantity of ${item.dish_name}`}
                className="h-6 w-6 rounded-lg border border-slate-200 bg-white flex items-center justify-center hover:bg-slate-100"
              >
                <Minus className="h-3 w-3" />
              </button>
              <span className="w-5 text-center text-xs font-bold">{item.quantity}</span>
              <button
                onClick={() => updateQty(item.dish_id, item.quantity + 1)}
                disabled={busyId === item.dish_id}
                aria-label={`Increase quantity of ${item.dish_name}`}
                className="h-6 w-6 rounded-lg border border-slate-200 bg-white flex items-center justify-center hover:bg-slate-100"
              >
                <Plus className="h-3 w-3" />
              </button>
              <span className="w-12 text-right text-xs font-bold text-slate-900">
                ₹{item.line_total}
              </span>
            </div>
          </div>
        ))}
      </div>

      <div className="border-t border-[#e7e2da] pt-3 space-y-2">
        {highValue && (
          <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 p-2.5 text-[11px] text-red-800">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              Total exceeds <strong>₹2,000</strong>. Server enforces an explicit second confirmation
              before placing.
            </span>
          </div>
        )}
        {!highValue && exceedsBudget && (
          <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 p-2.5 text-[11px] text-amber-800">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>Above your ₹{userBudget} default budget.</span>
          </div>
        )}

        <div className="text-xs space-y-1 text-slate-600">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span>₹{cart.subtotal}</span>
          </div>
          <div className="flex justify-between">
            <span>Delivery fee {cart.subtotal >= 499 ? "(Free ₹499+)" : ""}</span>
            <span>₹{cart.delivery_fee}</span>
          </div>
          <div className="flex justify-between font-bold text-slate-900 text-sm pt-1 border-t border-slate-100">
            <span>Total</span>
            <span>₹{cart.total}</span>
          </div>
        </div>

        {error && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-[11px] text-red-700">
            {error}
          </div>
        )}

        {!preview ? (
          <button
            onClick={handlePreview}
            disabled={busyId === "preview"}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#fc8019] hover:bg-[#ea580c] text-white font-semibold py-2.5 text-xs transition disabled:opacity-60"
          >
            {busyId === "preview" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Preview Order & Get Confirmation ID
          </button>
        ) : (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-2">
            <div className="text-[11px] text-emerald-900">
              <p className="font-semibold flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Two-phase preview locked (5 min TTL)
              </p>
              <code className="block mt-1 font-mono text-[10px] bg-white border border-emerald-200 rounded px-2 py-1 truncate">
                {preview.confirmation_id}
              </code>
              <p className="text-[10px] text-slate-600 mt-1">To: {preview.delivery_address}</p>
            </div>

            {preview.requires_high_value_confirmation && (
              <label className="flex items-start gap-2 text-[11px] text-red-800 cursor-pointer bg-white rounded-lg p-2 border border-red-200">
                <input
                  type="checkbox"
                  checked={highValueAck}
                  onChange={(e) => setHighValueAck(e.target.checked)}
                  className="mt-0.5 accent-red-600"
                />
                <span>
                  I explicitly re-confirm placing this high-value order of{" "}
                  <strong>₹{cart.total}</strong>.
                </span>
              </label>
            )}

            <button
              onClick={handlePlaceOrder}
              disabled={
                busyId === "place" ||
                (preview.requires_high_value_confirmation && !highValueAck)
              }
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2 text-xs transition disabled:opacity-50"
            >
              {busyId === "place" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Confirm & Place Order (₹{cart.total})
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
