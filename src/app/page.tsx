"use client";

import { useEffect, useRef, useState } from "react";
import {
  Loader2,
  LogOut,
  Mic,
  MicOff,
  Package,
  Plug,
  Send,
  ShieldCheck,
  ShoppingBag,
  Store,
  Trash2,
  User,
  Volume2,
  VolumeX,
} from "lucide-react";
import { AuthModal } from "@/components/AuthModal";
import { BrowsePanel } from "@/components/BrowsePanel";
import { CartPanel } from "@/components/CartPanel";
import { ChatMarkdown } from "@/components/ChatMarkdown";
import { InChatOrderTracker } from "@/components/InChatOrderTracker";
import { McpModal } from "@/components/McpModal";
import { OrdersPanel } from "@/components/OrdersPanel";
import { ProfileModal } from "@/components/ProfileModal";
import { ToolTrace } from "@/components/ToolTrace";
import type { CartSummary, ToolTraceEntry, UserProfile } from "@/lib/types";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  tool_trace?: ToolTraceEntry[];
}

const EMPTY_CART: CartSummary = {
  restaurant_id: null,
  restaurant_name: null,
  items: [],
  subtotal: 0,
  delivery_fee: 0,
  total: 0,
  estimated_eta_minutes: null,
  item_count: 0,
};

export default function HomePage() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [cart, setCart] = useState<CartSummary>(EMPTY_CART);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [liveTrace, setLiveTrace] = useState<ToolTraceEntry[]>([]);
  const [rightTab, setRightTab] = useState<"cart" | "orders" | "browse">("cart");
  const [highlightOrderId, setHighlightOrderId] = useState<string | null>(null);

  const [authOpen, setAuthOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const [suggestionData, setSuggestionData] = useState<{
    slot: string;
    greeting: string;
    prompts: string[];
    weatherLabel: string | null;
  }>({
    slot: "Today",
    greeting: "Kya khaane ka mood hai?",
    prompts: [
      "Order something spicy under ₹300 arriving in 30 mins",
      "Light Jain lunch options",
      "Show top-rated restaurants near me",
    ],
    weatherLabel: null,
  });

  // Bonus: Voice Ordering (Web Speech API — speech in & speech out)
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, liveTrace]);

  async function refreshCart() {
    const res = await fetch("/api/cart");
    if (res.ok) {
      const data = await res.json();
      setCart(data.cart ?? EMPTY_CART);
    }
  }

  async function loadChat() {
    const res = await fetch("/api/chat?session_id=default");
    if (res.ok) {
      const data = await res.json();
      setMessages(
        (data.messages ?? []).map(
          (m: { id: number; role: "user" | "assistant"; content: string; tool_trace?: ToolTraceEntry[] }) => ({
            id: String(m.id),
            role: m.role,
            content: m.content,
            tool_trace: m.tool_trace ?? [],
          })
        )
      );
    }
  }

  async function loadSuggestions() {
    const res = await fetch("/api/suggestions");
    if (res.ok) {
      const data = await res.json();
      setSuggestionData({
        slot: data.slot,
        greeting: data.greeting,
        prompts: data.prompts ?? [],
        weatherLabel: data.weather?.label ?? null,
      });
    }
  }

  useEffect(() => {
    loadSuggestions();
    (async () => {
      try {
        const res = await fetch("/api/auth/me");
        if (res.ok) {
          const data = await res.json();
          if (data.user) {
            setUser(data.user);
            await Promise.all([refreshCart(), loadChat()]);
          }
        }
      } finally {
        setAuthLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function showVoiceNotice(msg: string) {
    setVoiceNotice(msg);
    setTimeout(() => setVoiceNotice(null), 4000);
  }

  function speak(text: string) {
    if (!speakReplies || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const clean = text.replace(/[*_`#₹]/g, (ch) => (ch === "₹" ? "rupees " : "")).slice(0, 420);
    const utt = new SpeechSynthesisUtterance(clean);
    const voices = window.speechSynthesis.getVoices();
    const indianVoice = voices.find(
      (v) => v.lang.toLowerCase() === "en-in" || v.lang.toLowerCase() === "hi-in"
    );
    if (indianVoice) utt.voice = indianVoice;
    utt.lang = indianVoice?.lang || "en-IN";
    utt.rate = 1.02;
    window.speechSynthesis.speak(utt);
  }

  function toggleVoiceInput() {
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
        onend: () => void;
        onerror: (e?: { error?: string }) => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
        onend: () => void;
        onerror: (e?: { error?: string }) => void;
        start: () => void;
        stop: () => void;
      };
    };

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      showVoiceNotice("Voice input is supported in Chrome and Edge browsers.");
      return;
    }

    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }

    const rec = new SpeechRec();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript ?? "";
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        setVoiceNotice(null);
      }
    };
    rec.onend = () => setListening(false);
    rec.onerror = (e) => {
      setListening(false);
      if (e?.error === "not-allowed") {
        showVoiceNotice("Microphone permission denied — allow mic access to use voice ordering.");
      } else if (e?.error === "network") {
        showVoiceNotice(
          "Voice input isn't supported in Brave (privacy shield blocks Google speech API). Please try Chrome or Edge, or type below!"
        );
      } else {
        showVoiceNotice("Couldn't hear that clearly — tap the mic and try again.");
      }
    };
    recognitionRef.current = rec;
    setVoiceNotice(null);
    setListening(true);
    rec.start();
  }

  async function sendMessage(textOverride?: string) {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;

    if (!user) {
      setAuthOpen(true);
      return;
    }

    setInput("");
    setSending(true);
    setLiveTrace([]);

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      content: text,
    };
    const assistantId = `a_${Date.now()}`;
    setMessages((prev) => [...prev, userMsg, { id: assistantId, role: "assistant", content: "" }]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, session_id: "default" }),
      });

      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({}));
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: err.error || "Unable to reach Genie right now." }
              : m
          )
        );
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulatedText = "";
      const traces: ToolTraceEntry[] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() ?? "";

        for (const block of blocks) {
          const lines = block.split("\n");
          const eventLine = lines.find((l) => l.startsWith("event:"));
          const dataLine = lines.find((l) => l.startsWith("data:"));
          if (!eventLine || !dataLine) continue;

          const event = eventLine.replace("event:", "").trim();
          const data = JSON.parse(dataLine.replace("data:", "").trim());

          if (event === "tool_trace") {
            traces.push(data);
            setLiveTrace([...traces]);
          } else if (event === "delta") {
            accumulatedText += data.text;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: accumulatedText } : m
              )
            );
          } else if (event === "done") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: data.reply, tool_trace: data.tool_trace ?? traces }
                  : m
              )
            );
            if (data.cart) setCart(data.cart);
            speak(data.reply);
          } else if (event === "error") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: data.message } : m
              )
            );
          }
        }
      }
    } catch {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, content: "Network issue while streaming reply. Please try again." }
            : m
        )
      );
    } finally {
      setSending(false);
      setLiveTrace([]);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setCart(EMPTY_CART);
    setMessages([]);
    loadSuggestions();
  }

  async function handleResetChat() {
    if (!user) return;
    await fetch("/api/chat?session_id=default", { method: "DELETE" });
    setMessages([]);
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#faf8f5]">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-[#e7e2da] bg-white/90 backdrop-blur-md">
        <div className="mx-auto max-w-7xl px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <img
              src="/logo.png"
              alt="Twiggy Genie"
              width={36}
              height={36}
              className="h-9 w-9 rounded-xl shadow-sm"
            />
            <div className="leading-tight">
              <h1 className="font-extrabold text-slate-900 tracking-tight text-base">
                Twiggy <span className="text-[#fc8019]">Genie</span>
              </h1>
              <p className="text-[11px] text-slate-500">Order food over MCP · Guardrailed in code</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {user && (
              <button
                onClick={() => setProfileOpen(true)}
                className="hidden md:flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 transition"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span className="uppercase">{user.diet}</span>
                {user.allergens.length > 0 && (
                  <span className="text-red-700">· No {user.allergens.join(", ")}</span>
                )}
                <span className="text-emerald-700">· ₹{user.budget}</span>
              </button>
            )}

            <button
              onClick={() => setMcpOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition"
            >
              <Plug className="h-3.5 w-3.5 text-[#fc8019]" />
              <span className="hidden sm:inline">MCP</span>
            </button>

            {authLoading ? (
              <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
            ) : user ? (
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setProfileOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-800 transition"
                >
                  <User className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline max-w-[220px] truncate">{user.name}</span>
                </button>
                <button
                  onClick={handleLogout}
                  title="Sign out"
                  aria-label="Sign out"
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 transition"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setAuthOpen(true)}
                className="rounded-xl bg-[#fc8019] hover:bg-[#ea580c] text-white px-4 py-1.5 text-xs font-semibold transition shadow-sm"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="flex-1 mx-auto w-full max-w-7xl px-4 py-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Genie Streaming Chat */}
        <section className="lg:col-span-8 flex flex-col rounded-2xl border border-[#e7e2da] bg-white shadow-xs h-[calc(100vh-112px)] min-h-[540px] overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-[#e7e2da] bg-[#fffaf5]">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
              <span className="text-xs font-bold text-slate-800">Genie Assistant</span>
              <span className="rounded-full bg-orange-100 text-orange-700 px-2 py-0.5 text-[10px] font-semibold">
                English · Hinglish · Voice
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setSpeakReplies((v) => !v)}
                title={speakReplies ? "Mute voice replies" : "Read replies aloud"}
                aria-label={speakReplies ? "Mute voice replies" : "Read replies aloud"}
                className={`rounded-lg p-1.5 text-xs transition ${
                  speakReplies
                    ? "bg-orange-100 text-orange-600"
                    : "text-slate-400 hover:bg-slate-100"
                }`}
              >
                {speakReplies ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>
              {messages.length > 0 && (
                <button
                  onClick={handleResetChat}
                  title="Clear chat"
                  aria-label="Clear chat"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 transition"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto py-6">
                <img
                  src="/logo.png"
                  alt="Twiggy Genie"
                  width={64}
                  height={64}
                  className="h-16 w-16 rounded-2xl shadow-md mb-4"
                />
                <span className="rounded-full bg-orange-50 border border-orange-200 text-orange-700 px-3 py-0.5 text-[11px] font-semibold mb-2">
                  {suggestionData.slot} · IST
                  {suggestionData.weatherLabel ? ` · ${suggestionData.weatherLabel}` : ""}
                </span>
                <h2 className="text-xl font-extrabold text-slate-900">
                  {suggestionData.greeting}
                </h2>
                <p className="text-xs text-slate-500 mt-1.5 mb-6 leading-relaxed">
                  Tell Genie what you&apos;re craving in English or Hinglish. It searches 120
                  restaurants across 6 cities, enforces your diet & allergen guardrails in code,
                  blocks prompt injections, and always previews before ordering.
                </p>

                <div className="mb-4 flex flex-wrap items-center justify-center gap-1.5 text-[10px] font-semibold text-slate-500">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5">120 Restaurants</span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5">3,000 Dishes</span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5">6 Cities</span>
                  <span className="rounded-full bg-orange-50 text-orange-700 border border-orange-200 px-2.5 py-0.5">
                    8 MCP Tools
                  </span>
                </div>

                <div className="w-full space-y-2">
                  {suggestionData.prompts.map((p) => (
                    <button
                      key={p}
                      onClick={() => sendMessage(p)}
                      className="w-full text-left rounded-xl border border-[#e7e2da] bg-[#faf8f5] hover:bg-orange-50 hover:border-orange-300 hover:shadow-xs px-4 py-2.5 text-xs font-medium text-slate-700 transition flex items-center justify-between gap-2 group"
                    >
                      <span>&ldquo;{p}&rdquo;</span>
                      <span className="text-orange-400 group-hover:translate-x-0.5 transition">→</span>
                    </button>
                  ))}
                </div>

                {!user && (
                  <button
                    onClick={() => setAuthOpen(true)}
                    className="mt-5 rounded-xl bg-[#fc8019] hover:bg-[#ea580c] text-white px-5 py-2.5 text-xs font-semibold shadow-sm"
                  >
                    Sign in or try Demo Login →
                  </button>
                )}
              </div>
            ) : (
              messages.map((m, idx) => {
                const isLastAssistant =
                  m.role === "assistant" && idx === messages.length - 1 && !sending;
                const alreadyPlaced =
                  Boolean(m.tool_trace?.some((t) => t.tool === "place_order" && t.ok)) ||
                  /order (has been |is )?(confirmed and )?placed|🎉\s*order confirmed/i.test(
                    m.content
                  );
                const asksConfirm =
                  isLastAssistant &&
                  !alreadyPlaced &&
                  (m.tool_trace?.some((t) => t.tool === "preview_order" && t.ok) ||
                    /would you like me to (go ahead|place)|shall i place this order|confirm (and )?place|order place kar/i.test(
                      m.content
                    ));
                const needsHighValueReconfirm =
                  asksConfirm &&
                  m.tool_trace?.some(
                    (t) => t.guardrail_triggered === "HIGH_VALUE_WARNING"
                  );

                return (
                  <div
                    key={m.id}
                    className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[85%] ${m.role === "user" ? "items-end" : "items-start"}`}
                    >
                      <div
                        className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                          m.role === "user"
                            ? "bg-gradient-to-br from-[#fc8019] to-[#ea580c] text-white rounded-br-sm shadow-xs whitespace-pre-wrap"
                            : "bg-slate-100/90 border border-slate-200/70 text-slate-900 rounded-bl-sm"
                        }`}
                      >
                        {m.content ? (
                          m.role === "assistant" ? (
                            <ChatMarkdown content={m.content} />
                          ) : (
                            m.content
                          )
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-slate-500 text-xs">
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#fc8019]" />
                            Thinking &amp; calling tools...
                          </span>
                        )}
                      </div>

                      {asksConfirm && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              sendMessage(
                                needsHighValueReconfirm
                                  ? "Yes, I explicitly re-confirm this high-value order. Please place it now."
                                  : "Yes, please confirm and place this order."
                              )
                            }
                            className="rounded-full bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1 text-[11px] font-semibold shadow-xs transition"
                          >
                            {needsHighValueReconfirm
                              ? "✅ Yes, confirm high-value order"
                              : "✅ Yes, place order"}
                          </button>
                          <button
                            type="button"
                            onClick={() => sendMessage("Make it two")}
                            className="rounded-full border border-slate-200 bg-white hover:bg-orange-50 hover:border-orange-300 text-slate-700 px-3 py-1 text-[11px] font-medium transition"
                          >
                            ➕ Make it two
                          </button>
                          <button
                            type="button"
                            onClick={() => sendMessage("Show me another safe option")}
                            className="rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 px-3 py-1 text-[11px] font-medium transition"
                          >
                            🔄 Change dish
                          </button>
                        </div>
                      )}

                      {m.role === "assistant" && m.tool_trace && (() => {
                        const orderTrace = [...m.tool_trace]
                          .reverse()
                          .find(
                            (t) =>
                              t.ok &&
                              (t.tool === "place_order" || t.tool === "track_order") &&
                              /ord_[A-Z0-9]+/i.test(t.result_summary)
                          );
                        const match = orderTrace?.result_summary.match(/ord_[A-Z0-9]+/i);
                        const normalizedOrderId = match
                          ? `ord_${match[0].slice(4).toUpperCase()}`
                          : null;
                        return normalizedOrderId ? (
                          <InChatOrderTracker orderId={normalizedOrderId} />
                        ) : null;
                      })()}

                      {m.role === "assistant" && m.tool_trace && m.tool_trace.length > 0 && (
                        <ToolTrace trace={m.tool_trace} />
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {sending && liveTrace.length > 0 && (
              <div className="rounded-xl border border-orange-200 bg-orange-50/70 px-3 py-2 text-[11px] text-slate-700 space-y-1 max-w-sm">
                {liveTrace.map((t, i) => (
                  <div key={i} className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold text-orange-700">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      {t.tool}
                    </span>
                    <span className="text-[10px] text-slate-500">{t.duration_ms}ms</span>
                  </div>
                ))}
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {(listening || voiceNotice) && (
            <div className="border-t border-[#e7e2da] bg-[#fffaf5] px-4 py-1.5 text-[11px] flex items-center justify-between gap-2">
              {listening ? (
                <span className="inline-flex items-center gap-2 font-medium text-red-600">
                  <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                  Listening in English / Hinglish (en-IN)... speak your order, then tap Send.
                </span>
              ) : (
                <span className="text-amber-800">{voiceNotice}</span>
              )}
              {listening && (
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  className="text-[10px] font-semibold text-slate-600 hover:text-slate-900 underline"
                >
                  Stop
                </button>
              )}
            </div>
          )}

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="border-t border-[#e7e2da] p-3 bg-white flex items-center gap-2"
          >
            <button
              type="button"
              onClick={toggleVoiceInput}
              title="Voice ordering (speech-to-text)"
              aria-label={listening ? "Stop voice input" : "Start voice input"}
              className={`h-10 w-10 rounded-xl flex items-center justify-center border shrink-0 transition ${
                listening
                  ? "bg-red-500 border-red-500 text-white animate-pulse"
                  : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
              }`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>

            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                listening
                  ? "Listening..."
                  : "Ask in English or Hinglish — e.g. 'spicy veg under 300 in 30 mins'"
              }
              className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />

            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="h-10 px-4 rounded-xl bg-[#fc8019] hover:bg-[#ea580c] text-white font-semibold text-xs inline-flex items-center gap-1.5 shrink-0 transition disabled:opacity-50"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </section>

        {/* Right: Sticky Cart / Orders / Browse */}
        <aside className="lg:col-span-4 flex flex-col rounded-2xl border border-[#e7e2da] bg-white shadow-xs h-[calc(100vh-112px)] min-h-[540px] overflow-hidden">
          <div className="grid grid-cols-3 border-b border-[#e7e2da] bg-[#fffaf5] p-1.5 gap-1">
            <button
              onClick={() => setRightTab("cart")}
              className={`rounded-xl py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition ${
                rightTab === "cart"
                  ? "bg-white text-[#fc8019] shadow-xs border border-[#e7e2da]"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              Cart
              {cart.item_count > 0 && (
                <span className="rounded-full bg-[#fc8019] text-white px-1.5 text-[10px]">
                  {cart.item_count}
                </span>
              )}
            </button>
            <button
              onClick={() => setRightTab("orders")}
              className={`rounded-xl py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition ${
                rightTab === "orders"
                  ? "bg-white text-[#fc8019] shadow-xs border border-[#e7e2da]"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <Package className="h-3.5 w-3.5" />
              Orders
            </button>
            <button
              onClick={() => setRightTab("browse")}
              className={`rounded-xl py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition ${
                rightTab === "browse"
                  ? "bg-white text-[#fc8019] shadow-xs border border-[#e7e2da]"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <Store className="h-3.5 w-3.5" />
              Browse
            </button>
          </div>

          <div className="flex-1 p-3.5 overflow-hidden">
            {rightTab === "cart" && (
              <CartPanel
                cart={cart}
                userBudget={user?.budget ?? 500}
                isLoggedIn={Boolean(user)}
                onRefreshCart={refreshCart}
                onOrderPlaced={(id) => {
                  setHighlightOrderId(id);
                  setRightTab("orders");
                }}
                onRequestAuth={() => setAuthOpen(true)}
              />
            )}
            {rightTab === "orders" && (
              <OrdersPanel
                isLoggedIn={Boolean(user)}
                highlightOrderId={highlightOrderId}
                onRequestAuth={() => setAuthOpen(true)}
              />
            )}
            {rightTab === "browse" && (
              <BrowsePanel
                defaultCity={user?.city ?? "Bengaluru"}
                isLoggedIn={Boolean(user)}
                onAddedToCart={refreshCart}
                onRequestAuth={() => setAuthOpen(true)}
              />
            )}
          </div>
        </aside>
      </main>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onSuccess={async (u) => {
          setUser(u);
          await Promise.all([refreshCart(), loadChat(), loadSuggestions()]);
        }}
      />
      <McpModal open={mcpOpen} onClose={() => setMcpOpen(false)} isLoggedIn={Boolean(user)} />
      <ProfileModal
        open={profileOpen}
        user={user}
        onClose={() => setProfileOpen(false)}
        onSaved={(u) => {
          setUser(u);
          refreshCart();
          loadSuggestions();
        }}
        onDeleted={() => {
          setUser(null);
          setCart(EMPTY_CART);
          setMessages([]);
          loadSuggestions();
        }}
      />
    </div>
  );
}
