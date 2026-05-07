import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Mic2, Play, Download, Volume2, SquareSquare, RefreshCw, AudioLines, Sparkles, CheckCircle2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { format } from "date-fns";

const queryClient = new QueryClient();

// Main Voices — curated for history channel narration
const MAIN_VOICES = [
  { id: "en-GB-RyanNeural", name: "Ryan", desc: "British English — The quintessential documentary narrator. Authoritative, cinematic, and precise." },
  { id: "en-US-ChristopherNeural", name: "Christopher", desc: "US English — Deep, commanding presence. Built for serious historical storytelling." },
  { id: "en-IE-ConnorNeural", name: "Connor", desc: "Irish English — Warm epic gravitas. Exceptional for ancient and medieval history content." },
];

// Lab Voices — additional history-channel-grade voices to explore
const LAB_VOICES = [
  { id: "en-GB-ThomasNeural", name: "Thomas", desc: "British English — Refined and measured. Strong for political and military history." },
  { id: "en-US-GuyNeural", name: "Guy", desc: "US English — Classic American documentary narrator. Clean and authoritative." },
  { id: "en-AU-WilliamNeural", name: "William", desc: "Australian English — Bold and unhurried. Works well for epic and world history." },
  { id: "en-US-EricNeural", name: "Eric", desc: "US English — Confident and engaging. Great for modern and contemporary history." },
];

type Mode = "main" | "lab";

/** Format word count and estimated read time with proper units */
function formatReadTime(wordCount: number): string {
  if (wordCount === 0) return "";
  const seconds = Math.round(wordCount / 2.5); // 150 WPM = 2.5 words/sec
  if (seconds < 60) return `~${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return secs > 0 ? `~${mins}m ${secs}s` : `~${mins}m`;
}

/** Animated waveform bars shown during generation */
function WaveformBars() {
  return (
    <div className="flex items-end gap-[3px] h-6" aria-hidden="true">
      {[0.6, 1, 0.7, 0.9, 0.5, 1, 0.65, 0.85, 0.55, 0.95, 0.7, 1].map((scale, i) => (
        <div
          key={i}
          className="w-[3px] bg-white rounded-full animate-[waveBar_1.2s_ease-in-out_infinite]"
          style={{
            height: `${scale * 100}%`,
            animationDelay: `${i * 0.08}s`,
          }}
        />
      ))}
    </div>
  );
}

/** Elapsed timer hook — counts up from 0 while active */
function useElapsedTimer(active: boolean) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!active) { setElapsed(0); return; }
    setElapsed(0);
    const interval = setInterval(() => setElapsed(s => s + 1), 1000);
    return () => clearInterval(interval);
  }, [active]);
  return elapsed;
}

function LogiqStudio() {
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem("logiq.lastMode") as Mode) || "main");
  const [mainVoice, setMainVoice] = useState<string | null>(() => localStorage.getItem("logiq.mainVoice"));
  const [labVoice, setLabVoice] = useState<string>("en-GB-ThomasNeural");
  const [script, setScript] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [showSetup, setShowSetup] = useState(!localStorage.getItem("logiq.mainVoice"));
  const [previewingVoice, setPreviewingVoice] = useState<string | null>(null);

  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const generateAbortController = useRef<AbortController | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const elapsed = useElapsedTimer(isGenerating);

  useEffect(() => { localStorage.setItem("logiq.lastMode", mode); }, [mode]);
  useEffect(() => { document.documentElement.classList.add("dark"); }, []);

  const wordCount = useMemo(() => {
    const trimmed = script.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).filter(w => w.length > 0).length;
  }, [script]);

  const charCount = script.length;
  const readTime = formatReadTime(wordCount);

  const handleMainVoiceSelect = useCallback((voiceId: string) => {
    setMainVoice(voiceId);
    localStorage.setItem("logiq.mainVoice", voiceId);
    setShowSetup(false);
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      setPreviewingVoice(null);
    }
  }, []);

  const handlePreview = useCallback(async (voiceId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (previewingVoice === voiceId) {
      previewAudioRef.current?.pause();
      setPreviewingVoice(null);
      return;
    }
    try {
      setPreviewingVoice(voiceId);
      const res = await fetch("/api/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voice: voiceId }),
      });
      if (!res.ok) throw new Error("Preview failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      previewAudioRef.current?.pause();
      const audio = new Audio(url);
      previewAudioRef.current = audio;
      audio.onended = () => setPreviewingVoice(null);
      audio.onerror = () => setPreviewingVoice(null);
      await audio.play();
    } catch {
      setPreviewingVoice(null);
    }
  }, [previewingVoice]);

  const handleGenerate = useCallback(async () => {
    const trimmed = script.trim();
    if (!trimmed) return;
    const activeVoice = mode === "main" ? mainVoice : labVoice;
    if (!activeVoice) return;

    generateAbortController.current?.abort();
    generateAbortController.current = new AbortController();

    setIsGenerating(true);
    setAudioUrl(null);
    setGenerationError(null);

    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: trimmed, voice: activeVoice }),
        signal: generateAbortController.current.signal,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Generation failed" }));
        throw new Error(err.error || "Generation failed");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      setAudioUrl(url);
      // auto-play
      setTimeout(() => audioRef.current?.play().catch(() => {}), 100);
    } catch (err: any) {
      if (err.name !== "AbortError") {
        setGenerationError(err.message || "Generation failed. Please try again.");
      }
    } finally {
      setIsGenerating(false);
      generateAbortController.current = null;
    }
  }, [script, mode, mainVoice, labVoice]);

  const activeVoiceName = mode === "main"
    ? MAIN_VOICES.find(v => v.id === mainVoice)?.name
    : LAB_VOICES.find(v => v.id === labVoice)?.name;

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col items-center pt-16 pb-24 px-4 sm:px-6 relative overflow-hidden selection:bg-primary/30">
      
      {/* Subtle background glow */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[300px] bg-primary/5 blur-[120px] rounded-full pointer-events-none" />

      <div className="w-full max-w-4xl flex flex-col gap-10 relative z-10">

        {/* ── Header ── */}
        <header className="flex flex-col items-center justify-center text-center gap-3 mb-2">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-card border border-white/5 flex items-center justify-center shadow-2xl relative overflow-hidden">
              <div className="absolute inset-0 bg-gradient-to-br from-primary/20 to-transparent" />
              <Mic2 className="w-5 h-5 text-white/90 relative z-10" />
            </div>
            <h1 className="text-2xl font-medium tracking-tight text-white/90">LogiQ Voice Lab</h1>
          </div>
          <p className="text-muted-foreground text-sm font-medium tracking-wide uppercase">History Channel Narration Studio</p>
        </header>

        {/* ── Main Work Area ── */}
        <div className="bg-[#0f0f13]/80 backdrop-blur-3xl border border-white/[0.04] rounded-3xl p-6 sm:p-8 shadow-2xl flex flex-col gap-8">
          
          {/* Mode Tabs */}
          <div className="flex bg-black/40 p-1 rounded-xl w-fit border border-white/[0.04] gap-1 mx-auto sm:mx-0">
            {(["main", "lab"] as Mode[]).map(m => (
              <button
                key={m}
                data-testid={`tab-${m}`}
                onClick={() => setMode(m)}
                className={`px-6 py-2 text-sm font-medium rounded-lg transition-all duration-300 ${
                  mode === m
                    ? "bg-[#18181c] text-white shadow-md border border-white/10"
                    : "text-muted-foreground hover:text-white hover:bg-white/5 border border-transparent"
                }`}
              >
                {m === "main" ? "Main Voice" : "Voice Lab"}
              </button>
            ))}
          </div>

          {/* Voice Panel */}
          <div className="flex flex-col gap-4 animate-in fade-in slide-in-from-bottom-2 duration-500">
            {mode === "main" && mainVoice && (
              <div className="bg-black/20 border border-primary/20 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-6 shadow-[0_0_30px_rgba(139,92,246,0.05)] relative overflow-hidden group transition-colors hover:border-primary/30">
                <div className="absolute top-0 left-0 w-1 h-full bg-primary" />
                <div className="flex flex-col gap-2 z-10">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold text-primary uppercase tracking-widest flex items-center gap-1.5">
                      <Sparkles className="w-3 h-3" /> Locked Narrator
                    </span>
                  </div>
                  <h3 className="text-xl font-medium text-white/90 tracking-tight">{MAIN_VOICES.find(v => v.id === mainVoice)?.name}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed max-w-lg">{MAIN_VOICES.find(v => v.id === mainVoice)?.desc}</p>
                </div>
                <button
                  data-testid="change-voice-btn"
                  onClick={() => setShowSetup(true)}
                  className="shrink-0 text-sm font-medium text-muted-foreground hover:text-white transition-all flex items-center justify-center gap-2 bg-white/5 hover:bg-white/10 px-5 py-2.5 rounded-xl border border-white/5 group-hover:border-white/10 w-full sm:w-auto z-10"
                >
                  <RefreshCw className="w-4 h-4" />
                  Change Voice
                </button>
              </div>
            )}

            {mode === "lab" && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {LAB_VOICES.map(v => (
                  <div
                    key={v.id}
                    data-testid={`voice-card-${v.id}`}
                    onClick={() => setLabVoice(v.id)}
                    className={`relative p-5 rounded-2xl border transition-all duration-300 cursor-pointer overflow-hidden group ${
                      labVoice === v.id
                        ? "bg-primary/[0.08] border-primary/50 shadow-[0_4px_30px_rgba(139,92,246,0.15)]"
                        : "bg-black/20 border-white/[0.06] hover:border-white/20 hover:bg-white/[0.02]"
                    }`}
                  >
                    {labVoice === v.id && (
                      <div className="absolute inset-0 bg-gradient-to-br from-primary/10 to-transparent pointer-events-none" />
                    )}
                    <div className="relative z-10 flex justify-between items-start mb-3">
                      <div className="flex items-center gap-2.5">
                        <h3 className={`font-medium text-lg tracking-tight ${labVoice === v.id ? "text-white" : "text-white/80"}`}>{v.name}</h3>
                        {labVoice === v.id && <CheckCircle2 className="w-4 h-4 text-primary" />}
                      </div>
                      <button
                        data-testid={`preview-lab-${v.id}`}
                        onClick={e => handlePreview(v.id, e)}
                        className={`w-9 h-9 rounded-full flex items-center justify-center transition-all ${
                          previewingVoice === v.id
                            ? "bg-primary text-white shadow-[0_0_15px_rgba(139,92,246,0.5)]"
                            : "bg-white/5 text-muted-foreground hover:bg-white/10 hover:text-white"
                        }`}
                      >
                        {previewingVoice === v.id ? <SquareSquare className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                      </button>
                    </div>
                    <p className="text-sm text-muted-foreground/80 leading-relaxed relative z-10">{v.desc}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Script Textarea */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between px-1">
              <label className="text-sm font-medium text-white/70">Script</label>
              
              {/* Stats Row */}
              <div className="flex items-center gap-3 text-xs text-muted-foreground font-mono">
                <span className="flex items-center gap-1.5" data-testid="word-count">
                  <AudioLines className="w-3.5 h-3.5 opacity-60" />
                  {wordCount.toLocaleString()} {wordCount === 1 ? "word" : "words"}
                </span>
                {wordCount > 0 && (
                  <>
                    <span className="w-1 h-1 rounded-full bg-white/10" />
                    <span data-testid="char-count">{charCount.toLocaleString()} ch</span>
                    <span className="w-1 h-1 rounded-full bg-white/10" />
                    <span data-testid="read-time" className="text-primary/80">{readTime}</span>
                  </>
                )}
              </div>
            </div>

            <div className="relative group">
              <textarea
                data-testid="script-input"
                value={script}
                onChange={e => setScript(e.target.value)}
                placeholder="Paste your historical narrative here..."
                className="w-full min-h-[320px] bg-black/40 border border-white/[0.06] rounded-2xl p-6 text-[1.05rem] leading-relaxed resize-y focus:outline-none focus:ring-1 focus:ring-primary/50 focus:border-primary/50 transition-all placeholder:text-muted-foreground/30 font-serif text-white/90 shadow-inner"
                style={{ fieldSizing: "content" } as React.CSSProperties}
              />
            </div>
          </div>

          {/* Generate Action */}
          <div className="flex flex-col gap-4 mt-2">
            <button
              data-testid="generate-btn"
              onClick={handleGenerate}
              disabled={isGenerating || !script.trim() || (mode === "main" && !mainVoice)}
              className="relative w-full h-16 rounded-2xl flex items-center justify-center gap-3 transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed overflow-hidden group shadow-[0_0_30px_rgba(139,92,246,0.15)] hover:shadow-[0_0_40px_rgba(139,92,246,0.3)] disabled:shadow-none"
            >
              {/* Background gradient */}
              <div className="absolute inset-0 bg-gradient-to-r from-primary to-primary/80 group-hover:from-primary group-hover:to-primary transition-all duration-300" />
              
              <div className="relative z-10 flex items-center justify-center gap-3 w-full px-8 text-white font-medium text-lg">
                {isGenerating ? (
                  <>
                    <WaveformBars />
                    <span className="tracking-wide">Synthesizing Voiceover...</span>
                    <span className="ml-auto font-mono bg-black/20 px-3 py-1 rounded-lg text-sm border border-white/10">{elapsed}s</span>
                  </>
                ) : (
                  <>
                    <Play className="w-5 h-5 fill-current" />
                    <span className="tracking-wide">Generate Audio</span>
                    {activeVoiceName && (
                      <span className="ml-auto text-sm font-normal bg-black/20 px-3 py-1 rounded-lg border border-white/10 opacity-90">
                        {activeVoiceName}
                      </span>
                    )}
                  </>
                )}
              </div>
            </button>

            {generationError && (
              <p className="text-sm text-destructive text-center px-4 bg-destructive/10 py-2 rounded-lg border border-destructive/20" data-testid="generation-error">{generationError}</p>
            )}
          </div>
        </div>

        {/* ── Audio Player Result Panel ── */}
        {audioUrl && (
          <div
            data-testid="audio-player"
            className="bg-[#0f0f13] border border-primary/30 p-6 rounded-3xl flex flex-col sm:flex-row sm:items-center gap-6 shadow-[0_8px_40px_rgba(139,92,246,0.12)] animate-in slide-in-from-bottom-8 fade-in duration-700 ease-out"
          >
            <div className="flex-1 flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                <span className="text-sm font-medium text-white/80">Generation Complete</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-muted-foreground ml-2">
                  {activeVoiceName}
                </span>
              </div>
              <audio
                ref={audioRef}
                src={audioUrl}
                controls
                className="w-full h-12 rounded-xl"
              />
            </div>
            
            <a
              href={audioUrl}
              download={`logiq-voice-${format(new Date(), "yyyyMMdd-HHmm")}.mp3`}
              data-testid="download-btn"
              className="shrink-0 flex items-center justify-center gap-2.5 bg-white text-black hover:bg-white/90 px-6 py-3.5 rounded-xl text-sm font-semibold transition-colors shadow-lg sm:h-12"
            >
              <Download className="w-4 h-4" />
              Download MP3
            </a>
          </div>
        )}

      </div>

      {/* ── Voice Setup Modal ── */}
      <Dialog open={showSetup} onOpenChange={setShowSetup}>
        <DialogContent className="sm:max-w-2xl bg-[#0a0a0f] border-white/10 shadow-2xl p-0 overflow-hidden gap-0">
          <DialogHeader className="p-6 pb-4 border-b border-white/5 bg-white/[0.02]">
            <DialogTitle className="text-2xl font-medium tracking-tight text-white/90">Select Main Narrator</DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground mt-2">
              Choose the foundational voice for your documentary channel. You can preview each style.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col p-4 gap-2 bg-black/20">
            {MAIN_VOICES.map(v => (
              <div
                key={v.id}
                className="flex items-center justify-between p-5 rounded-2xl border border-white/[0.04] hover:border-primary/40 hover:bg-primary/5 transition-all duration-300 group"
              >
                <div className="flex flex-col gap-1.5 flex-1 min-w-0 pr-6">
                  <span className="font-medium text-base text-white/90">{v.name}</span>
                  <span className="text-sm text-muted-foreground/80 leading-relaxed">{v.desc}</span>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    data-testid={`preview-main-${v.id}`}
                    onClick={e => handlePreview(v.id, e)}
                    title="Preview voice"
                    className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
                      previewingVoice === v.id
                        ? "bg-primary text-white shadow-[0_0_15px_rgba(139,92,246,0.5)]"
                        : "bg-white/5 text-muted-foreground hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    {previewingVoice === v.id ? <SquareSquare className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                  <button
                    data-testid={`select-main-${v.id}`}
                    onClick={() => handleMainVoiceSelect(v.id)}
                    className="px-6 py-2.5 rounded-xl bg-primary text-white text-sm font-medium hover:bg-primary/90 transition-all shadow-[0_0_15px_rgba(139,92,246,0.2)] hover:shadow-[0_0_20px_rgba(139,92,246,0.4)]"
                  >
                    Select
                  </button>
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <LogiqStudio />
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
