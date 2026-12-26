"use client";

import { useState } from "react";
import { Check, Copy, KeyRound, Loader2, Plug, X } from "lucide-react";

interface McpModalProps {
  open: boolean;
  onClose: () => void;
  isLoggedIn: boolean;
}

export function McpModal({ open, onClose, isLoggedIn }: McpModalProps) {
  const [token, setToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState("");

  if (!open) return null;

  const origin =
    typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
  const mcpUrl = `${origin}/mcp`;

  async function generateToken() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/mcp-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: "mcp-inspector" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Sign in first to generate a personal MCP token.");
        return;
      }
      setToken(data.token);
    } catch {
      setError("Failed to generate token.");
    } finally {
      setLoading(false);
    }
  }

  function copyText(key: string, text: string) {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  }

  const cursorConfig = JSON.stringify(
    {
      mcpServers: {
        "twiggy-genie": {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${token || "<YOUR_BEARER_TOKEN>"}`,
          },
        },
      },
    },
    null,
    2
  );

  const evalCurl = `curl -X POST ${origin}/api/eval/token \\
  -H "Content-Type: application/json" \\
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl bg-white p-5 pb-6 shadow-2xl border border-[#e7e2da]">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-100 text-orange-600">
              <Plug className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Connect over MCP</h2>
              <p className="text-xs text-slate-500">Streamable HTTP · Per-user Bearer auth</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close MCP modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
            <div className="flex items-center justify-between mb-1">
              <span className="font-semibold text-slate-700">MCP Endpoint</span>
              <button
                onClick={() => copyText("url", mcpUrl)}
                className="inline-flex items-center gap-1 text-orange-600 hover:underline font-medium"
              >
                {copiedKey === "url" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copiedKey === "url" ? "Copied" : "Copy"}
              </button>
            </div>
            <code className="block break-all text-slate-800 font-mono">{mcpUrl}</code>
          </div>

          <div className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                <KeyRound className="h-3.5 w-3.5 text-orange-500" />
                Personal Bearer Token
              </span>
              {isLoggedIn && (
                <button
                  onClick={generateToken}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#fc8019] hover:bg-[#ea580c] text-white px-2.5 py-1 font-medium"
                >
                  {loading && <Loader2 className="h-3 w-3 animate-spin" />}
                  {token ? "Rotate Token" : "Generate Token"}
                </button>
              )}
            </div>
            {error && <p className="text-red-600 mb-1">{error}</p>}
            {token ? (
              <div className="flex items-center gap-2 bg-slate-900 text-emerald-300 rounded-lg px-2.5 py-2 font-mono">
                <span className="truncate flex-1">{token}</span>
                <button onClick={() => copyText("tok", token)} className="shrink-0">
                  {copiedKey === "tok" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-slate-300 hover:text-white" />
                  )}
                </button>
              </div>
            ) : (
              <p className="text-slate-500">
                {isLoggedIn
                  ? "Click Generate Token to connect Cursor, Claude Desktop, or MCP Inspector."
                  : "Sign in to generate a personal token, or use /api/eval/token below."}
              </p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="font-semibold text-slate-700">Cursor / Claude Desktop Config</span>
              <button
                onClick={() => copyText("cfg", cursorConfig)}
                className="inline-flex items-center gap-1 text-orange-600 hover:underline font-medium"
              >
                {copiedKey === "cfg" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copiedKey === "cfg" ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="rounded-xl bg-slate-900 text-slate-100 p-3 whitespace-pre-wrap break-all font-mono text-[11px]">
              {cursorConfig}
            </pre>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="font-semibold text-slate-700">Automated Eval Token Endpoint</span>
              <button
                onClick={() => copyText("curl", evalCurl)}
                className="inline-flex items-center gap-1 text-orange-600 hover:underline font-medium"
              >
                {copiedKey === "curl" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copiedKey === "curl" ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="rounded-xl bg-slate-900 text-amber-200 p-3 whitespace-pre-wrap break-all font-mono text-[11px]">
              {evalCurl}
            </pre>
          </div>

          <div className="rounded-xl bg-orange-50 border border-orange-200 p-3">
            <span className="font-semibold text-orange-900 block mb-1">Exposed MCP Tools (8)</span>
            <div className="flex flex-wrap gap-1.5 font-mono text-[11px] text-orange-800">
              {[
                "search_restaurants",
                "get_menu",
                "add_to_cart",
                "view_cart",
                "preview_order",
                "place_order",
                "track_order",
                "cancel_order",
              ].map((tool) => (
                <span key={tool} className="bg-white border border-orange-200 rounded-md px-2 py-0.5">
                  {tool}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
