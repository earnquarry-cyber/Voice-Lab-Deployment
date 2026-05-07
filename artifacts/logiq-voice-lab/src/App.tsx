import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  Mic2, Play, Download, Volume2, SquareSquare,
  RefreshCw, AudioLines, Sparkles, CheckCircle2, Sun, Moon,
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { format } from "date-fns";

const queryClient = new QueryClient();

const MAIN_VOICES = [
  { id: "en-GB-RyanNeural",       name: "Ryan",        desc: "British English — The quintessential documentary narrator. Authoritative, cinematic, and precise." },
  { id: "en-US-ChristopherNeural", name: "Christopher", desc: "US English — Deep, commanding presence. Built for serious historical storytelling." },
  { id: "en-IE-ConnorNeural",     name: "Connor",      desc: "Irish English — Warm epic gravitas. Exceptional for ancient and medieval history content." },
];

const LAB_VOICES = [
  { id: "en-GB-ThomasNeural", name: "Thomas",  desc: "British English — Refined and measured. Strong for political and military history." },
  { id: "en-US-GuyNeural",    name: "Guy",     desc: "US English — Classic American documentary narrator. Clean and authoritative." },
  { id: "en-AU-WilliamNeural", name: "William", desc: "Australian English — Bold and unhurried. Works well for epic and world history." },
  { id: "en-US-EricNeural",   name: "Eric",    desc: "US English — Confident and engaging. Great for modern and contemporary history." },
];

type Mode = "main" | "lab";

function formatReadTime(wordCount: number): string {
  if (wordCount === 0) return "";
  const seconds = Math.round(wordCount / 2.5);
  if (seconds < 60) return `~${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return secs > 0 ? `~${mins}m ${secs}s` : `~${mins}m`;
}

function WaveformBars() {
  return (
    <div className="flex items-end gap-[3px] h-6" aria-hidden="true">
      {[0.6, 1, 0.7, 0.9, 0.5, 1, 0.65, 0.85, 0.55, 0.95, 0.7, 1].map((scale, i) => (
        <div
          key={i}
          className="w-[3px] bg-primary-foreground rounded-full animate-[waveBar_1.2s_ease-in-out_infinite]"
          style={{ height: `${scale * 100}%`, animationDelay: `${i * 0.08}s` }}
        />
      ))}
    </div>
  );
}

function useElapsedTimer(active: boolean) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!active) { setElapsed(0); return; }
    setElapsed(0);
    const id = setInterval(() => setElapsed(s => s + 1), 1000);
    return () => clearInterval(id);
  }, [active]);
  return elapsed;
}

/* ── Theme toggle hook ── */
function useTheme() {
  const [dark, setDark] = useState<boolean>(() => {
    const stored = localStorage.getItem("logiq.theme");
    if (stored) return stored === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  useEffect(() => {
    const html = document.documentElement;
    if (dark) {
      html.classList.add("dark");
    } else {
      html.classList.remove("dark");
    }
    localStorage.setItem("logiq.theme", dark ? "dark" : "light");
  }, [dark]);

  return { dark, toggle: () => setDark(d => !d) };
}

function LogiqStudio() {
  const { dark, toggle: toggleTheme } = useTheme();

  const [mode, setMode]     = useState<Mode>(() => (localStorage.getItem("logiq.lastMode") as Mode) || "main");
  const [mainVoice, setMainVoice] = useState<string | null>(() => localStorage.getItem("logiq.mainVoice"));
  const [labVoice, setLabVoice]   = useState<string>("en-GB-ThomasNeural");
  const [script, setScript]       = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [audioUrl, setAudioUrl]   = useState<string | null>(null);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [showSetup, setShowSetup] = useState(!localStorage.getItem("logiq.mainVoice"));
  const [previewingVoice, setPreviewingVoice] = useState<string | null>(null);

  const previewAudioRef        = useRef<HTMLAudioElement | null>(null);
  const generateAbortController = useRef<AbortController | null>(null);
  const audioRef               = useRef<HTMLAudioElement | null>(null);

  const elapsed = useElapsedTimer(isGenerating);

  useEffect(() => { localStorage.setItem("logiq.lastMode", mode); }, [mode]);

  const wordCount = useMemo(() => {
    const t = script.trim();
    return t ? t.split(/\s+/).filter(w => w.length > 0).length : 0;
  }, [script]);

  const charCount = script.length;
  const readTime  = formatReadTime(wordCount);

  const handleMainVoiceSelect = useCallback((voiceId: string) => {
    setMainVoice(voiceId);
    localStorage.setItem("logiq.mainVoice", voiceId);
    setShowSetup(false);
    previewAudioRef.current?.pause();
    setPreviewingVoice(null);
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
      const url = URL.createObjectURL(await res.blob());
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
      const url = URL.createObjectURL(await res.blob());
      setAudioUrl(url);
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
    <div className="min-h-screen bg-background text-foreground flex flex-col items-center pt-14 pb-24 px-4 sm:px-6 relative overflow-hidden selection:bg-primary/20">

      {/* Background glow — visible in dark mode only */}
      <div className="dark:block hidden absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[300px] bg-primary/5 blur-[120px] rounded-full pointer-events-none" />

      <div className="w-full max-w-3xl flex flex-col gap-8 relative z-10">

        {/* ── Header ── */}
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-card border border-border flex items-center justify-center shadow-sm relative overflow-hidden">
              <div className="absolute inset-0 bg-gradient-to-br from-primary/20 to-transparent" />
              <Mic2 className="w-4 h-4 text-primary relative z-10" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight leading-none">LogiQ Voice Lab</h1>
              <p className="text-[11px] text-muted-foreground mt-0.5 uppercase tracking-widest">History Channel Studio</p>
            </div>
          </div>

          {/* Theme toggle */}
          <button
            onClick={toggleTheme}
            aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
            className="w-9 h-9 rounded-xl flex items-center justify-center border border-border bg-card hover:bg-secondary transition-colors text-muted-foreground hover:text-foreground shadow-sm"
          >
            {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </header>

        {/* ── Main Work Area ── */}
        <div className="bg-card border border-border rounded-3xl p-6 sm:p-8 shadow-sm flex flex-col gap-7">

          {/* Mode Tabs */}
          <div className="flex bg-surface p-1 rounded-xl w-fit border border-[hsl(var(--surface-border))] gap-1">
            {(["main", "lab"] as Mode[]).map(m => (
              <button
                key={m}
                data-testid={`tab-${m}`}
                onClick={() => setMode(m)}
                className={`px-5 py-2 text-sm font-medium rounded-lg transition-all duration-200 ${
                  mode === m
                    ? "bg-card text-foreground shadow-sm border border-border"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {m === "main" ? "Main Voice" : "Voice Lab"}
              </button>
            ))}
          </div>

          {/* Voice Panel */}
          <div className="flex flex-col gap-3 animate-in fade-in slide-in-from-bottom-2 duration-400">

            {mode === "main" && mainVoice && (
              <div className="border border-border rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative overflow-hidden group hover:border-primary/30 transition-colors">
                <div className="absolute top-0 left-0 w-[3px] h-full bg-primary rounded-l-2xl" />
                <div className="pl-4 flex flex-col gap-1.5 z-10">
                  <span className="text-[10px] font-bold text-primary uppercase tracking-widest flex items-center gap-1.5">
                    <Sparkles className="w-3 h-3" /> Locked Narrator
                  </span>
                  <h3 className="text-lg font-semibold tracking-tight">{MAIN_VOICES.find(v => v.id === mainVoice)?.name}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed max-w-md">{MAIN_VOICES.find(v => v.id === mainVoice)?.desc}</p>
                </div>
                <button
                  data-testid="change-voice-btn"
                  onClick={() => setShowSetup(true)}
                  className="shrink-0 text-sm font-medium text-muted-foreground hover:text-foreground transition-all flex items-center justify-center gap-2 bg-secondary hover:bg-secondary/80 px-4 py-2.5 rounded-xl border border-border w-full sm:w-auto z-10"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Change Voice
                </button>
              </div>
            )}

            {mode === "main" && !mainVoice && (
              <button
                onClick={() => setShowSetup(true)}
                className="border border-dashed border-border rounded-2xl p-8 text-muted-foreground hover:text-foreground hover:border-primary/40 transition-all text-sm font-medium"
              >
                Click to choose your main narrator voice
              </button>
            )}

            {mode === "lab" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {LAB_VOICES.map(v => (
                  <div
                    key={v.id}
                    data-testid={`voice-card-${v.id}`}
                    onClick={() => setLabVoice(v.id)}
                    className={`relative p-4 rounded-2xl border transition-all duration-200 cursor-pointer overflow-hidden group ${
                      labVoice === v.id
                        ? "bg-primary/5 border-primary/40 shadow-[0_0_0_3px_hsl(var(--primary)/0.08)]"
                        : "bg-background border-border hover:border-border/60 hover:bg-secondary/30"
                    }`}
                  >
                    <div className="flex justify-between items-start mb-2">
                      <div className="flex items-center gap-2">
                        <h3 className={`font-semibold text-sm ${labVoice === v.id ? "text-primary" : "text-foreground"}`}>{v.name}</h3>
                        {labVoice === v.id && <CheckCircle2 className="w-3.5 h-3.5 text-primary" />}
                      </div>
                      <button
                        data-testid={`preview-lab-${v.id}`}
                        onClick={e => handlePreview(v.id, e)}
                        className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${
                          previewingVoice === v.id
                            ? "bg-primary text-primary-foreground shadow-[0_0_12px_hsl(var(--primary)/0.4)]"
                            : "bg-secondary text-muted-foreground hover:bg-primary/10 hover:text-primary border border-border"
                        }`}
                      >
                        {previewingVoice === v.id ? <SquareSquare className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">{v.desc}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Script Area */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between px-0.5">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Script</label>
              <div className="flex items-center gap-2.5 text-xs text-muted-foreground font-mono">
                <span className="flex items-center gap-1" data-testid="word-count">
                  <AudioLines className="w-3 h-3 opacity-50" />
                  {wordCount.toLocaleString()} {wordCount === 1 ? "word" : "words"}
                </span>
                {wordCount > 0 && (
                  <>
                    <span className="opacity-30">·</span>
                    <span data-testid="char-count">{charCount.toLocaleString()} ch</span>
                    <span className="opacity-30">·</span>
                    <span data-testid="read-time" className="text-primary font-semibold">{readTime}</span>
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
                className="w-full min-h-[280px] bg-background border border-border rounded-2xl p-5 text-base leading-relaxed resize-y focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/50 transition-all placeholder:text-muted-foreground/40 font-serif shadow-sm"
                style={{ fieldSizing: "content" } as React.CSSProperties}
              />
              <div className="absolute inset-0 -z-10 rounded-2xl bg-primary/5 opacity-0 group-focus-within:opacity-100 blur-2xl transition-opacity duration-700 pointer-events-none" />
            </div>
          </div>

          {/* Generate Button */}
          <div className="flex flex-col gap-3">
            <button
              data-testid="generate-btn"
              onClick={handleGenerate}
              disabled={isGenerating || !script.trim() || (mode === "main" && !mainVoice)}
              className="relative w-full h-14 rounded-2xl flex items-center justify-center gap-3 transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed overflow-hidden group shadow-[0_4px_24px_hsl(var(--primary)/0.25)] hover:shadow-[0_4px_32px_hsl(var(--primary)/0.4)] disabled:shadow-none active:scale-[0.99]"
            >
              <div className="absolute inset-0 bg-gradient-to-r from-primary to-primary/85 transition-opacity duration-200" />
              <div className="relative z-10 flex items-center gap-3 w-full px-6 text-primary-foreground font-semibold">
                {isGenerating ? (
                  <>
                    <WaveformBars />
                    <span>Synthesizing Voiceover...</span>
                    <span className="ml-auto font-mono bg-black/20 px-2.5 py-1 rounded-lg text-sm border border-white/10">{elapsed}s</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current" />
                    <span>Generate Audio</span>
                    {activeVoiceName && (
                      <span className="ml-auto text-sm font-normal bg-black/15 px-3 py-1 rounded-lg border border-white/10 opacity-90">
                        {activeVoiceName}
                      </span>
                    )}
                  </>
                )}
              </div>
            </button>

            {generationError && (
              <p className="text-sm text-destructive text-center px-4 bg-destructive/10 py-2 rounded-lg border border-destructive/20" data-testid="generation-error">
                {generationError}
              </p>
            )}
          </div>
        </div>

        {/* ── Audio Result Panel ── */}
        {audioUrl && (
          <div
            data-testid="audio-player"
            className="bg-card border border-primary/20 p-5 rounded-3xl flex flex-col sm:flex-row sm:items-center gap-5 shadow-[0_4px_24px_hsl(var(--primary)/0.08)] animate-in slide-in-from-bottom-4 fade-in duration-500"
          >
            <div className="flex-1 flex flex-col gap-2.5">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse shrink-0" />
                <span className="text-sm font-medium">Ready</span>
                {activeVoiceName && (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 font-medium ml-1">
                    {activeVoiceName}
                  </span>
                )}
              </div>
              <audio ref={audioRef} src={audioUrl} controls className="w-full h-10 rounded-xl" />
            </div>
            <a
              href={audioUrl}
              download={`logiq-voice-${format(new Date(), "yyyyMMdd-HHmm")}.mp3`}
              data-testid="download-btn"
              className="shrink-0 flex items-center justify-center gap-2 bg-foreground text-background hover:opacity-90 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all w-full sm:w-auto"
            >
              <Download className="w-4 h-4" />
              Download MP3
            </a>
          </div>
        )}

      </div>

      {/* ── Voice Setup Modal ── */}
      <Dialog open={showSetup} onOpenChange={setShowSetup}>
        <DialogContent className="sm:max-w-xl bg-card border-border shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-semibold">Select Main Narrator</DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              Choose the foundational voice for your documentary channel. Preview each style first.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2 mt-1">
            {MAIN_VOICES.map(v => (
              <div
                key={v.id}
                className="flex items-center justify-between p-4 rounded-2xl border border-border hover:border-primary/30 hover:bg-primary/5 transition-all duration-200 group"
              >
                <div className="flex flex-col gap-1 flex-1 min-w-0 pr-4">
                  <span className="font-semibold text-sm">{v.name}</span>
                  <span className="text-xs text-muted-foreground leading-relaxed">{v.desc}</span>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    data-testid={`preview-main-${v.id}`}
                    onClick={e => handlePreview(v.id, e)}
                    title="Preview voice"
                    className={`w-9 h-9 rounded-full flex items-center justify-center transition-all ${
                      previewingVoice === v.id
                        ? "bg-primary text-primary-foreground shadow-[0_0_12px_hsl(var(--primary)/0.4)]"
                        : "bg-secondary text-muted-foreground hover:bg-primary/10 hover:text-primary border border-border"
                    }`}
                  >
                    {previewingVoice === v.id ? <SquareSquare className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    data-testid={`select-main-${v.id}`}
                    onClick={() => handleMainVoiceSelect(v.id)}
                    className="px-5 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-all shadow-[0_2px_12px_hsl(var(--primary)/0.25)]"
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
