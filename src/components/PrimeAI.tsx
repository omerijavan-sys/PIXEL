import { useState, useRef, useEffect, lazy, Suspense } from "react";
import { useLocation } from "react-router-dom";
import { Loader2, Mic, Send, X } from "lucide-react";
import { AuroraOrb } from "@/components/AuroraOrb";
import { useMusicPlayer } from "@/contexts/MusicPlayerContext";
import { askAurora, type ChatMsg } from "@/lib/aurora/speech";
import { openAuroraVoice } from "@/lib/aurora/wake";
import { tr } from "@/lib/i18n";

// The Markdown renderer is large; fetch it only once a reply is actually shown.
const ReactMarkdown = lazy(() => import("react-markdown"));

const SUGGESTIONS = () => [tr("Write a caption for my photo"), tr("Tell me a short story"), tr("Explain how PIXEL Premium works")];

/** Aurora, PIXEL's AI, in the same look as Aurora in Primegram X: the glowing orb, glass bubbles and a mic for voice mode. */
export const PrimeAI = ({ showLauncher = true }: { showLauncher?: boolean }) => {
  const location = useLocation();
  const { currentTrack } = useMusicPlayer();
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, isLoading]);

  useEffect(() => {
    const handleOpen = (event: Event) => {
      const { prompt } = (event as CustomEvent<{ prompt?: string }>).detail ?? {};
      if (prompt) setInput(prompt);
      setIsOpen(true);
    };
    window.addEventListener("pixel:open-ai", handleOpen);
    return () => window.removeEventListener("pixel:open-ai", handleOpen);
  }, []);

  const handleSend = async (text = input) => {
    if (!text.trim() || isLoading) return;
    const next = [...messages, { role: "user" as const, content: text.trim() }];
    setMessages(next);
    setInput("");
    setIsLoading(true);
    try {
      const playing = currentTrack ? `${currentTrack.title} by ${currentTrack.artist}` : undefined;
      const reply = await askAurora(next, "text", { page: location.pathname.replace(/^\//, "") || "home", playing });
      setMessages((prev) => [...prev, { role: "assistant", content: reply }]);
    } catch (e) {
      const signedOut = (e as Error)?.message === "signed_out";
      setMessages((prev) => [...prev, { role: "assistant", content: signedOut ? tr("Please log in to talk to Aurora") : tr("Sorry, I'm having trouble connecting. Please try again! 😅") }]);
    } finally {
      setIsLoading(false);
    }
  };

  const voice = () => { setIsOpen(false); openAuroraVoice(); };

  return (
    <>
      {isOpen && (
        <div className="fixed bottom-20 right-3 z-[60] flex h-[min(32rem,calc(100dvh-6rem))] w-[min(23rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-3xl border border-white/15 bg-[#07061a] text-white shadow-elevated sm:bottom-24 sm:right-4">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(124,58,237,0.35),transparent_60%),radial-gradient(ellipse_at_bottom_right,rgba(6,182,212,0.22),transparent_55%)]" />
          <div className="relative z-10 flex items-center justify-between px-3 pt-3">
            <AuroraOrb size={30} state={isLoading ? "thinking" : "idle"} />
            <h2 className="bg-gradient-to-r from-cyan-300 via-violet-300 to-fuchsia-300 bg-clip-text text-base font-black tracking-[0.35em] text-transparent">{tr("AURORA")}</h2>
            <button onClick={() => setIsOpen(false)} aria-label={tr("Close")} className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 backdrop-blur"><X className="h-4 w-4" /></button>
          </div>

          <div ref={scrollRef} className="relative z-10 flex-1 space-y-3 overflow-y-auto px-3 py-3">
            {messages.length === 0 && (
              <div className="flex flex-col items-center gap-3 py-4 text-center">
                <AuroraOrb size={110} />
                <p className="text-xs text-white/70">{tr("Hi, I'm Aurora. Ask me anything, or tap the mic and just talk.")}</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {SUGGESTIONS().map((s) => (
                    <button key={s} onClick={() => void handleSend(s)} className="rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs backdrop-blur active:scale-95">{s}</button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((msg, i) => (
              <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className={`aurora-glass max-w-[88%] rounded-2xl px-3.5 py-2 text-sm ${msg.role === "user" ? "aurora-glass-user" : ""}`}>
                  {msg.role === "assistant" ? (
                    <div className="prose prose-sm prose-invert max-w-none [&>p]:m-0">
                      <Suspense fallback={<p className="whitespace-pre-wrap">{msg.content}</p>}>
                        <ReactMarkdown>{msg.content}</ReactMarkdown>
                      </Suspense>
                    </div>
                  ) : msg.content}
                </div>
              </div>
            ))}
            {isLoading && (
              <div className="flex justify-start">
                <div className="aurora-glass flex items-center gap-2 rounded-2xl px-3.5 py-2 text-sm text-white/80"><Loader2 className="h-4 w-4 animate-spin" />{tr("Thinking…")}</div>
              </div>
            )}
          </div>

          <div className="relative z-10 p-2.5">
            <div className="aurora-glass flex items-center gap-1.5 rounded-[1.75rem] p-1.5">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void handleSend()}
                placeholder={tr("Ask Aurora...")}
                className="min-w-0 flex-1 bg-transparent px-3 text-sm text-white placeholder:text-white/50 focus:outline-none"
                disabled={isLoading}
              />
              <button onClick={voice} aria-label={tr("Talk to Aurora")} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-300 to-cyan-400 text-black"><Mic className="h-4 w-4" /></button>
              <button onClick={() => void handleSend()} disabled={isLoading || !input.trim()} aria-label={tr("Send")} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-fuchsia-500 disabled:opacity-50"><Send className="h-4 w-4" /></button>
            </div>
          </div>
        </div>
      )}

      {showLauncher && (
        <button
          onClick={() => setIsOpen(!isOpen)}
          aria-label={tr("Open Aurora")}
          className="fixed bottom-24 right-4 z-[60] rounded-full transition-transform hover:scale-105 active:scale-95"
          style={{ filter: "drop-shadow(0 6px 14px rgba(80,60,220,.55))" }}
        >
          <AuroraOrb size={56} />
        </button>
      )}
    </>
  );
};
