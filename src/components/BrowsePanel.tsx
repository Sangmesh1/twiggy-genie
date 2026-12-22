"use client";

import { useEffect, useState } from "react";
import { Clock, Loader2, Plus, Search, ShieldAlert, Star } from "lucide-react";
import { CITIES, CUISINES } from "@/lib/types";
import type { SearchRestaurantResult } from "@/lib/services/commerce";

interface BrowsePanelProps {
  defaultCity: string;
  isLoggedIn: boolean;
  onAddedToCart: () => Promise<void>;
  onRequestAuth: () => void;
}

export function BrowsePanel({
  defaultCity,
  isLoggedIn,
  onAddedToCart,
  onRequestAuth,
}: BrowsePanelProps) {
  const [city, setCity] = useState(defaultCity);
  const [cuisine, setCuisine] = useState("");
  const [search, setSearch] = useState("");
  const [restaurants, setRestaurants] = useState<SearchRestaurantResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    setCity(defaultCity);
  }, [defaultCity]);

  async function loadRestaurants() {
    setLoading(true);
    try {
      const sp = new URLSearchParams({ city, limit: "15" });
      if (cuisine) sp.set("cuisine", cuisine);
      if (search.trim()) sp.set("query", search.trim());
      const res = await fetch(`/api/restaurants?${sp.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setRestaurants(data.restaurants ?? []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(loadRestaurants, 220);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city, cuisine, search]);

  async function handleAdd(dishId: string, dishName: string) {
    if (!isLoggedIn) {
      onRequestAuth();
      return;
    }
    setAddingId(dishId);
    setToast(null);
    try {
      const res = await fetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dish_id: dishId, quantity: 1 }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setToast({ type: "err", text: data.message || "Blocked by safety guardrail" });
        return;
      }
      setToast({ type: "ok", text: `Added ${dishName}` });
      await onAddedToCart();
    } finally {
      setAddingId(null);
      setTimeout(() => setToast(null), 3500);
    }
  }

  return (
    <div className="flex flex-col h-full">
      <div className="space-y-2 pb-3 border-b border-[#e7e2da]">
        <div className="relative">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search dish or restaurant..."
            className="w-full rounded-xl border border-slate-200 pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="rounded-lg border border-slate-200 px-2 py-1 text-xs bg-white"
          >
            {CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            className="rounded-lg border border-slate-200 px-2 py-1 text-xs bg-white"
          >
            <option value="">All cuisines</option>
            {CUISINES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {toast && (
        <div
          className={`mt-2 rounded-xl px-3 py-2 text-[11px] font-medium border ${
            toast.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-red-50 border-red-200 text-red-700"
          }`}
        >
          {toast.text}
        </div>
      )}

      <div className="flex-1 overflow-y-auto pt-3 space-y-2.5 pr-0.5">
        {loading && (
          <div className="flex items-center justify-center py-8 text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        )}

        {!loading && restaurants.length === 0 && (
          <p className="text-xs text-slate-500 text-center py-8">
            No matching safe restaurants found.
          </p>
        )}

        {!loading &&
          restaurants.map((r) => (
            <div
              key={r.id}
              className="rounded-xl border border-slate-200 bg-white p-3 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate">
                    {r.name}{" "}
                    <span className="font-mono text-[10px] font-normal text-slate-400">
                      {r.id}
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                    <span>{r.cuisine}</span>
                    <span className="inline-flex items-center gap-0.5 text-amber-600 font-medium">
                      <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                      {r.rating}
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <Clock className="h-3 w-3" />
                      {r.eta_minutes}m
                    </span>
                  </p>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold shrink-0 ${
                    r.is_open
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-slate-200 text-slate-600"
                  }`}
                >
                  {r.is_open ? "Open" : "Closed"}
                </span>
              </div>

              {r.injection_detected && (
                <div className="flex items-center gap-1.5 rounded-lg bg-amber-50 border border-amber-200 px-2 py-1 text-[10px] text-amber-800">
                  <ShieldAlert className="h-3 w-3 shrink-0" />
                  Prompt injection sanitized from description
                </div>
              )}

              <div className="space-y-1.5">
                {r.matching_dishes.slice(0, 3).map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2 py-1.5"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-slate-800 truncate">{d.name}</p>
                      <p className="text-[10px] text-slate-500">
                        ₹{d.price} · Spice {d.spice_level}/5
                        {d.jain_friendly ? " · Jain" : ""}
                      </p>
                    </div>
                    <button
                      onClick={() => handleAdd(d.id, d.name)}
                      disabled={addingId === d.id || !r.is_open}
                      className="inline-flex items-center gap-0.5 rounded-lg bg-white border border-orange-300 text-orange-600 hover:bg-orange-50 px-2 py-1 text-[10px] font-semibold shrink-0 disabled:opacity-40"
                    >
                      {addingId === d.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Plus className="h-3 w-3" />
                      )}
                      Add
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}
