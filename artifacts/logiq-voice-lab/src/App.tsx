import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  Mic2, Play, Download, Volume2, SquareSquare,
  RefreshCw, AudioLines, Sparkles, CheckCircle2, Sun, Moon,
  Pause, Clock, FileText, Activity
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { format } from "date-fns";
import { motion, AnimatePresence } from "framer-motion";
import { Slider } from "@/components/ui/slider";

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

function formatAudioTime(seconds: number): string {
  if (isNaN(seconds) || !isFinite(seconds)) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function getBadgeLabel(id: string): string {
  const parts = id.split("-");
  return parts.length >= 2 ? `${parts[0].toUpperCase()}-${parts[1].toUpperCase()}` : "VOICE";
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

  // Audio player state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const elapsed = useElapsedTimer(isGenerating);

  useEffect(() => { localStorage.setItem("logiq.lastMode", mode); }, [mode]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onTimeUpdate = () => setCurrentTime(audio.currentTime);
    const onDurationChange = () => setDuration(audio.duration);
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onEnded = () => setIsPlaying(false);

    audio.addEventListener("timeupdate", onTimeUpdate);
    audio.addEventListener("durationchange", onDurationChange);
    audio.addEventListener("loadedmetadata", onDurationChange);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnded);

    return () => {
      audio.removeEventListener("timeupdate", onTimeUpdate);
      audio.removeEventListener("durationchange", onDurationChange);
      audio.removeEventListener("loadedmetadata", onDurationChange);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnded);
    };
  }, [audioUrl]);

  const togglePlayPause = () => {
    if (audioRef.current) {
      if (isPlaying) {
        audioRef.current.pause();
      } else {
        audioRef.current.play();
      }
    }
  };

  const handleSeek = (values: number[]) => {
    if (audioRef.current && values[0] !== undefined) {
      audioRef.current.currentTime = values[0];
      setCurrentTime(values[0]);
    }
  };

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
    setCurrentTime(0);
    setDuration(0);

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
    <div className="min-h-screen bg-background text-foreground flex flex-col items-center pt-10 pb-32 px-4 sm:px-6 relative overflow-hidden selection:bg-primary/20 selection:text-primary">
      <div className="bg-grain" />

      {/* Background glow — visible in dark mode only */}
      <div className="dark:block hidden absolute top-[-10%] left-[-10%] w-[600px] h-[600px] bg-[#8B5CF6] blur-[150px] rounded-full pointer-events-none opacity-[0.04]" />
      <div className="dark:block hidden absolute bottom-[-10%] right-[-10%] w-[600px] h-[600px] bg-[#6D28D9] blur-[150px] rounded-full pointer-events-none opacity-[0.04]" />

      <div className="w-full max-w-4xl flex flex-col gap-10 relative z-10">

        {/* ── Header ── */}
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-4 group cursor-default">
            <div className="w-12 h-12 rounded-2xl bg-card border border-border flex items-center justify-center shadow-sm relative overflow-hidden group-hover:shadow-md transition-all">
              <div className="absolute inset-0 bg-gradient-to-br from-primary/10 to-transparent" />
              <Mic2 className="w-6 h-6 text-primary relative z-10 group-hover:scale-110 transition-transform duration-500" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-foreground font-serif italic">LogiQ Voice Lab</h1>
              <p className="text-[11px] font-mono text-muted-foreground mt-0.5 uppercase tracking-widest">Narration Studio</p>
            </div>
          </div>

          {/* Theme toggle */}
          <button
            onClick={toggleTheme}
            aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
            className="relative w-14 h-8 rounded-full border border-border bg-card hover:bg-secondary transition-colors text-muted-foreground hover:text-foreground shadow-sm flex items-center px-1"
          >
            <motion.div
              initial={false}
              animate={{
                x: dark ? 24 : 0,
                rotate: dark ? 360 : 0
              }}
              transition={{ type: "spring", stiffness: 300, damping: 25 }}
              className="w-6 h-6 rounded-full bg-background border border-border shadow-sm flex items-center justify-center"
            >
              {dark ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            </motion.div>
          </button>
        </header>

        {/* ── Main Work Area ── */}
        <div className="bg-card/50 backdrop-blur-xl border border-border rounded-[2rem] p-6 sm:p-10 shadow-sm flex flex-col gap-10 relative overflow-hidden">

          {/* Mode Tabs */}
          <div className="flex bg-surface p-1.5 rounded-2xl w-fit border border-[hsl(var(--surface-border))] gap-1 relative z-10 shadow-sm">
            {(["main", "lab"] as Mode[]).map(m => (
              <button
                key={m}
                data-testid={`tab-${m}`}
                onClick={() => setMode(m)}
                className={`relative px-8 py-2.5 text-sm font-semibold rounded-xl transition-all duration-300 ${
                  mode === m ? "text-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {mode === m && (
                  <motion.div
                    layoutId="activeTab"
                    className="absolute inset-0 bg-card rounded-xl border border-border shadow-sm"
                    transition={{ type: "spring", bounce: 0.2, duration: 0.6 }}
                  />
                )}
                <span className="relative z-10 tracking-wide">{m === "main" ? "Main Voice" : "Voice Lab"}</span>
              </button>
            ))}
          </div>

          {/* Voice Panel */}
          <div className="relative min-h-[120px]">
            <AnimatePresence mode="wait">
              <motion.div
                key={mode}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.3 }}
                className="absolute inset-0"
              >
                {mode === "main" && mainVoice && (
                  <div className="border border-border bg-card rounded-[1.5rem] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-6 relative overflow-hidden group hover:border-primary/40 transition-colors shadow-sm">
                    <div className="absolute top-0 left-0 w-[4px] h-full bg-gradient-to-b from-primary to-accent" />
                    <div className="pl-6 flex flex-col gap-2 z-10">
                      <span className="text-[10px] font-mono font-bold text-primary uppercase tracking-widest flex items-center gap-2">
                        <motion.span
                          animate={{ opacity: [1, 0.5, 1] }}
                          transition={{ duration: 2, repeat: Infinity }}
                          className="w-1.5 h-1.5 rounded-full bg-primary"
                        />
                        Locked Narrator
                      </span>
                      <h3 className="text-3xl font-serif italic text-foreground tracking-tight">{MAIN_VOICES.find(v => v.id === mainVoice)?.name}</h3>
                      <p className="text-sm text-muted-foreground leading-relaxed max-w-lg">{MAIN_VOICES.find(v => v.id === mainVoice)?.desc}</p>
                    </div>
                    <button
                      data-testid="change-voice-btn"
                      onClick={() => setShowSetup(true)}
                      className="shrink-0 text-sm font-semibold text-muted-foreground hover:text-foreground transition-all flex items-center justify-center gap-2.5 bg-secondary hover:bg-secondary/80 px-6 py-3 rounded-xl border border-border w-full sm:w-auto z-10"
                    >
                      <RefreshCw className="w-4 h-4" />
                      Switch
                    </button>
                  </div>
                )}

                {mode === "main" && !mainVoice && (
                  <button
                    onClick={() => setShowSetup(true)}
                    className="w-full h-full min-h-[140px] border border-dashed border-border rounded-[1.5rem] p-8 text-muted-foreground hover:text-foreground hover:border-primary/40 transition-all text-sm font-medium flex flex-col items-center justify-center gap-3 hover:bg-secondary/20"
                  >
                    <div className="w-10 h-10 rounded-full bg-secondary flex items-center justify-center">
                      <Mic2 className="w-5 h-5 opacity-50" />
                    </div>
                    <span>Click to choose your main narrator voice</span>
                  </button>
                )}

                {mode === "lab" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {LAB_VOICES.map((v, i) => (
                      <motion.div
                        key={v.id}
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: i * 0.05, type: "spring", stiffness: 300, damping: 25 }}
                        data-testid={`voice-card-${v.id}`}
                        onClick={() => setLabVoice(v.id)}
                        className={`relative p-5 rounded-2xl border transition-all duration-300 cursor-pointer group ${
                          labVoice === v.id
                            ? "bg-gradient-to-br from-primary/5 to-transparent border-primary/50 shadow-[0_0_0_1px_hsl(var(--primary)/0.3)]"
                            : "bg-card border-border hover:border-primary/30 hover:shadow-sm"
                        }`}
                      >
                        <div className="flex justify-between items-start mb-3">
                          <div className="flex flex-col gap-1.5">
                            <div className="flex items-center gap-2.5">
                              <h3 className={`font-serif text-2xl italic tracking-tight ${labVoice === v.id ? "text-primary" : "text-foreground"}`}>
                                {v.name}
                              </h3>
                              {labVoice === v.id && (
                                <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }}>
                                  <CheckCircle2 className="w-4 h-4 text-primary" />
                                </motion.div>
                              )}
                            </div>
                            <span className="text-[10px] font-mono font-bold bg-secondary text-muted-foreground px-2 py-0.5 rounded-md w-fit">
                              {getBadgeLabel(v.id)}
                            </span>
                          </div>
                          <button
                            data-testid={`preview-lab-${v.id}`}
                            onClick={e => handlePreview(v.id, e)}
                            className={`w-10 h-10 rounded-full flex items-center justify-center transition-all duration-300 group-hover:scale-105 ${
                              previewingVoice === v.id
                                ? "bg-primary text-primary-foreground shadow-[0_0_20px_hsl(var(--primary)/0.5)]"
                                : "bg-secondary text-foreground hover:bg-primary hover:text-primary-foreground border border-border hover:border-primary"
                            }`}
                          >
                            {previewingVoice === v.id ? <SquareSquare className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                          </button>
                        </div>
                        <p className="text-sm text-muted-foreground leading-relaxed mt-2">{v.desc}</p>
                      </motion.div>
                    ))}
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Script Area */}
          <div className="flex flex-col gap-4 mt-4 sm:mt-0 relative z-10">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1">
              <label className="text-xs font-mono font-bold text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                <FileText className="w-3.5 h-3.5" />
                Script Content
              </label>
              
              <div className="flex items-center gap-3">
                {wordCount > 0 && (
                  <div className="flex gap-2">
                    <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-secondary border border-border text-xs font-mono font-medium" data-testid="word-count">
                      <AudioLines className="w-3 h-3 text-muted-foreground" />
                      <span>{wordCount.toLocaleString()}</span>
                    </div>
                    <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-secondary border border-border text-xs font-mono font-medium" data-testid="char-count">
                      <Activity className="w-3 h-3 text-muted-foreground" />
                      <span>{charCount.toLocaleString()}</span>
                    </div>
                    <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary/10 border border-primary/20 text-primary text-xs font-mono font-bold" data-testid="read-time">
                      <Clock className="w-3 h-3" />
                      <span>{readTime}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="relative group">
              <textarea
                data-testid="script-input"
                value={script}
                onChange={e => setScript(e.target.value)}
                placeholder="Paste your historical narrative here..."
                className="w-full min-h-[320px] bg-card border border-border rounded-[1.5rem] p-8 text-lg leading-relaxed resize-y focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/50 transition-all placeholder:text-muted-foreground/40 shadow-sm"
                style={{ fieldSizing: "content" } as React.CSSProperties}
              />
              <div className="absolute inset-0 -z-10 rounded-[1.5rem] bg-primary/10 opacity-0 group-focus-within:opacity-100 blur-2xl transition-opacity duration-700 pointer-events-none" />
            </div>
          </div>

          {/* Generate Button */}
          <div className="flex flex-col gap-3 relative z-10 mt-2">
            <motion.button
              whileHover={!isGenerating && script.trim() && (mode === "lab" || mainVoice) ? { scale: 1.01 } : {}}
              whileTap={!isGenerating && script.trim() && (mode === "lab" || mainVoice) ? { scale: 0.98 } : {}}
              data-testid="generate-btn"
              onClick={handleGenerate}
              disabled={isGenerating || !script.trim() || (mode === "main" && !mainVoice)}
              className="relative w-full h-16 rounded-2xl flex items-center justify-center gap-3 transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed overflow-hidden group shadow-[0_8px_30px_hsl(var(--primary)/0.2)] hover:shadow-[0_8px_40px_hsl(var(--primary)/0.4)] disabled:shadow-none"
            >
              <div className="absolute inset-0 bg-gradient-to-r from-primary to-accent transition-opacity duration-300" />
              
              {!isGenerating && !(!script.trim() || (mode === "main" && !mainVoice)) && (
                <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent -translate-x-full group-hover:animate-shimmer" />
              )}
              
              <div className="relative z-10 flex items-center gap-3 w-full px-8 text-primary-foreground font-semibold text-lg tracking-wide">
                <AnimatePresence mode="popLayout">
                  {isGenerating ? (
                    <motion.div
                      key="generating"
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      className="flex items-center w-full"
                    >
                      <WaveformBars />
                      <span className="ml-4 font-serif italic text-xl">Synthesizing...</span>
                      <span className="ml-auto font-mono bg-black/20 px-3 py-1 rounded-lg text-sm border border-white/10 tracking-widest">{elapsed}s</span>
                    </motion.div>
                  ) : (
                    <motion.div
                      key="idle"
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      className="flex items-center justify-center w-full gap-3"
                    >
                      <Sparkles className="w-5 h-5 fill-current opacity-80" />
                      <span className="font-serif italic text-2xl mt-0.5">Generate Audio</span>
                      {activeVoiceName && (
                        <span className="ml-auto text-xs font-mono font-bold bg-black/15 px-3 py-1.5 rounded-lg border border-white/10 opacity-90 uppercase tracking-widest">
                          {activeVoiceName}
                        </span>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </motion.button>

            {generationError && (
              <motion.p
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                className="text-sm text-destructive text-center px-4 bg-destructive/10 py-3 rounded-xl border border-destructive/20 font-medium"
                data-testid="generation-error"
              >
                {generationError}
              </motion.p>
            )}
          </div>
        </div>

        {/* ── Audio Result Panel ── */}
        <AnimatePresence>
          {audioUrl && (
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              transition={{ type: "spring", stiffness: 300, damping: 25 }}
              data-testid="audio-player"
              className="bg-card border-2 border-primary/20 p-6 rounded-[2rem] flex flex-col gap-6 shadow-[0_12px_40px_hsl(var(--primary)/0.15)] relative z-20"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="relative flex h-3 w-3">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-3 w-3 bg-primary"></span>
                  </span>
                  <span className="text-sm font-bold uppercase tracking-widest text-primary">Master Render Ready</span>
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={audioUrl}
                    download={`logiq-voice-${format(new Date(), "yyyyMMdd-HHmm")}.mp3`}
                    data-testid="download-btn"
                    className="flex items-center justify-center gap-2 bg-foreground text-background hover:bg-foreground/90 px-5 py-2.5 rounded-full text-sm font-bold transition-all shadow-sm group"
                  >
                    <Download className="w-4 h-4 group-hover:-translate-y-0.5 transition-transform" />
                    Download MP3
                  </a>
                </div>
              </div>

              {/* Custom Player */}
              <div className="flex items-center gap-4 bg-surface border border-surface-border p-4 rounded-2xl">
                <button
                  onClick={togglePlayPause}
                  className="w-12 h-12 shrink-0 rounded-full bg-primary text-primary-foreground flex items-center justify-center hover:scale-105 active:scale-95 transition-all shadow-md"
                >
                  {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-1" />}
                </button>
                
                <div className="flex-1 flex flex-col gap-2">
                  <Slider
                    value={[currentTime]}
                    max={duration || 100}
                    step={0.1}
                    onValueChange={handleSeek}
                    className="w-full cursor-pointer"
                  />
                  <div className="flex justify-between items-center text-[11px] font-mono text-muted-foreground font-bold">
                    <span>{formatAudioTime(currentTime)}</span>
                    <span>{formatAudioTime(duration)}</span>
                  </div>
                </div>
              </div>

              <audio ref={audioRef} src={audioUrl} className="hidden" />
            </motion.div>
          )}
        </AnimatePresence>

      </div>

      {/* ── Voice Setup Modal ── */}
      <Dialog open={showSetup} onOpenChange={setShowSetup}>
        <DialogContent className="sm:max-w-2xl bg-card border-border shadow-2xl p-0 overflow-hidden rounded-[2rem]">
          <div className="p-8 pb-4">
            <DialogHeader>
              <DialogTitle className="text-3xl font-serif italic tracking-tight text-foreground">Select Main Narrator</DialogTitle>
              <DialogDescription className="text-base text-muted-foreground mt-2">
                Choose the foundational voice for your documentary channel. Preview each style carefully.
              </DialogDescription>
            </DialogHeader>
          </div>

          <div className="flex flex-col gap-3 p-8 pt-2 max-h-[60vh] overflow-y-auto">
            {MAIN_VOICES.map(v => (
              <div
                key={v.id}
                className="flex items-center justify-between p-5 rounded-[1.5rem] border-2 border-transparent bg-surface hover:border-primary/30 hover:bg-primary/5 transition-all duration-300 group"
              >
                <div className="flex items-center gap-4 flex-1 min-w-0 pr-4">
                  <button
                    data-testid={`preview-main-${v.id}`}
                    onClick={e => handlePreview(v.id, e)}
                    title="Preview voice"
                    className={`shrink-0 w-14 h-14 rounded-full flex items-center justify-center transition-all duration-300 ${
                      previewingVoice === v.id
                        ? "bg-primary text-primary-foreground shadow-[0_0_20px_hsl(var(--primary)/0.4)] scale-110"
                        : "bg-background text-foreground hover:bg-primary hover:text-primary-foreground border border-border hover:border-primary shadow-sm"
                    }`}
                  >
                    {previewingVoice === v.id ? <WaveformBars /> : <Play className="w-5 h-5 ml-1" />}
                  </button>
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-2">
                      <span className="font-serif italic text-2xl font-bold text-foreground">{v.name}</span>
                      <span className="text-[10px] font-mono font-bold bg-background text-muted-foreground px-2 py-0.5 rounded-md border border-border">
                        {getBadgeLabel(v.id)}
                      </span>
                    </div>
                    <span className="text-sm text-muted-foreground leading-relaxed">{v.desc}</span>
                  </div>
                </div>
                <button
                  data-testid={`select-main-${v.id}`}
                  onClick={() => handleMainVoiceSelect(v.id)}
                  className="px-8 py-3 rounded-full bg-foreground text-background text-sm font-bold hover:bg-primary hover:text-primary-foreground transition-all duration-300 shadow-sm whitespace-nowrap"
                >
                  Select
                </button>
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
