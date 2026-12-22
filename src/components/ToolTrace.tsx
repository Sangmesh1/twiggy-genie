"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, ShieldAlert, Wrench } from "lucide-react";
import type { ToolTraceEntry } from "@/lib/types";

export function ToolTrace({ trace }: { trace: ToolTraceEntry[] }) {
  const [open, setOpen] = useState(false);

  if (!trace || trace.length === 0) return null;

  const hasGuardrail = trace.some((t) => t.guardrail_triggered);
  const hasInjection = trace.some((t) => t.injection_detected);

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition"
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        <Wrench className="h-3 w-3 text-orange-500" />
        <span>
          {trace.length} tool call{trace.length > 1 ? "s" : ""}
        </span>
        {hasGuardrail && (
          <span className="rounded-full bg-red-100 text-red-700 px-1.5 py-0.5 text-[10px] font-semibold">
            Guardrail
          </span>
        )}
        {hasInjection && (
          <span className="rounded-full bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[10px] font-semibold inline-flex items-center gap-0.5">
            <ShieldAlert className="h-2.5 w-2.5" />
            Injection blocked
          </span>
        )}
      </button>

      {open && (
        <div className="mt-2 space-y-1.5 rounded-xl border border-slate-200 bg-slate-950 p-2.5 text-[11px] font-mono text-slate-200">
          {trace.map((t, i) => (
            <div key={i} className="rounded-lg bg-slate-900/90 border border-slate-800 p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-orange-400 font-semibold">{t.tool}</span>
                <span className="text-[10px] text-slate-400">
                  {t.duration_ms}ms ·{" "}
                  <span className={t.ok ? "text-emerald-400" : "text-red-400"}>
                    {t.ok ? "OK" : "BLOCKED"}
                  </span>
                </span>
              </div>
              <p className="text-slate-300 mt-1 text-[10px]">{t.result_summary}</p>
              {Object.keys(t.args ?? {}).length > 0 && (
                <pre className="text-[10px] text-slate-500 mt-1 overflow-x-auto">
                  {JSON.stringify(t.args)}
                </pre>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
