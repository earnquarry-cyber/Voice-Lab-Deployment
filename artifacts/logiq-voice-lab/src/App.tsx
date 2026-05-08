import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  Mic2, Play, Download, SquareSquare, ChevronRight,
  Sparkles, CheckCircle2, Sun, Moon,
  Pause, Clock, AudioLines, Activity, Settings, X,
  Trash2, RotateCcw, History
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { format, formatDistanceToNow } from "date-fns";
import { motion, AnimatePresence } from "framer-motion";
import { Slider } from "@/components/ui/slider";

const queryClient = new QueryClient();

const MAIN_VOICES = [
  { id: "en-GB-RyanNeural",        name: "Ryan",        desc: "British English — Authoritative, cinematic, and precise." },
  { id: "en-US-ChristopherNeural", name: "Christopher", desc: "US English — Deep, commanding presence." },
  { id: "en-IE-ConnorNeural",      name: "Connor",      desc: "Irish English — Warm epic gravitas." },
];

const LAB_VOICES = [
  { id: "en-GB-ThomasNeural",  name: "Thomas",  desc: "British English — Refined and measured." },
  { id: "en-US-GuyNeural",     name: "Guy",     desc: "US English — Classic documentary narrator." },
  { id: "en-AU-WilliamNeural", name: "William", desc: "Australian English — Bold and unhurried." },
  { id: "en-US-EricNeural",    name: "Eric",    desc: "US English — Confident and engaging." },
];

const ALL_VOICES = [...MAIN_VOICES, ...LAB_VOICES];

type Mode = "main" | "lab";
type SettingsTab = "voice" | "history";

interface HistoryEntry {
  id: string;
  script: string;
  voice: string;
  voiceName: string;
  mode: Mode;
  wordCount: number;
  charCount: number;
  createdAt: string;
}

const MAX_HISTORY = 20;

function loadHistory(): HistoryEntry[] {
  try { return JSON.parse(localStorage.getItem("logiq.history") || "[]"); }
  catch { return []; }
}
function saveHistory(entries: HistoryEntry[]) {
  localStorage.setItem("logiq.history", JSON.stringify(entries.slice(0, MAX_HISTORY)));
}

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

function WaveformBars({ color = "bg-primary-foreground" }: { color?: string }) {
  return (
    <div className="flex items-end gap-[3px] h-5" aria-hidden="true">
      {[0.6, 1, 0.7, 0.9, 0.5, 1, 0.65, 0.85, 0.55, 0.95].map((scale, i) => (
        <div
          key={i}
          className={`w-[3px] ${color} rounded-full animate-[waveBar_1.2s_ease-in-out_infinite]`}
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

function useTheme() {
  const [dark, setDark] = useState<boolean>(() => {
    const stored = localStorage.getItem("logiq.theme");
    if (stored) return stored === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  useEffect(() => {
    const html = document.documentElement;
    dark ? html.classList.add("dark") : html.classList.remove("dark");
    localStorage.setItem("logiq.theme", dark ? "dark" : "light");
  }, [dark]);
  return { dark, toggle: () => setDark(d => !d) };
}

/* ── Relative timestamp helper ── */
function relativeTime(iso: string): string {
  try { return formatDistanceToNow(new Date(iso), { addSuffix: true }); }
  catch { return ""; }
}

function LogiqStudio() {
  const { dark, toggle: toggleTheme } = useTheme();

  const [mode, setMode]               = useState<Mode>(() => (localStorage.getItem("logiq.lastMode") as Mode) || "main");
  const [mainVoice, setMainVoice]     = useState<string | null>(() => localStorage.getItem("logiq.mainVoice"));
  const [labVoice, setLabVoice]       = useState<string>("en-GB-ThomasNeural");
  const [script, setScript]           = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [audioUrl, setAudioUrl]       = useState<string | null>(null);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [showSetup, setShowSetup]     = useState(!localStorage.getItem("logiq.mainVoice"));
  const [previewingVoice, setPreviewingVoice] = useState<string | null>(null);
  const [showMobilePanel, setShowMobilePanel] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("voice");
  const [genHistory, setGenHistory]   = useState<HistoryEntry[]>(loadHistory);

  const previewAudioRef         = useRef<HTMLAudioElement | null>(null);
  const generateAbortController = useRef<AbortController | null>(null);
  const audioRef                = useRef<HTMLAudioElement | null>(null);

  const [isPlaying, setIsPlaying]     = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration]       = useState(0);

  const elapsed = useElapsedTimer(isGenerating);

  useEffect(() => { localStorage.setItem("logiq.lastMode", mode); }, [mode]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onTime  = () => setCurrentTime(audio.currentTime);
    const onDur   = () => setDuration(audio.duration);
    const onPlay  = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onEnd   = () => setIsPlaying(false);
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("durationchange", onDur);
    audio.addEventListener("loadedmetadata", onDur);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnd);
    return () => {
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("durationchange", onDur);
      audio.removeEventListener("loadedmetadata", onDur);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnd);
    };
  }, [audioUrl]);

  const togglePlayPause = () => {
    if (!audioRef.current) return;
    isPlaying ? audioRef.current.pause() : audioRef.current.play();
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
      const arrayBuffer = await res.arrayBuffer();
      const url = URL.createObjectURL(new Blob([arrayBuffer], { type: "audio/mpeg" }));
      previewAudioRef.current?.pause();
      const audio = new Audio(url);
      previewAudioRef.current = audio;
      audio.onended = () => setPreviewingVoice(null);
      audio.onerror = () => setPreviewingVoice(null);
      await audio.play();
    } catch { setPreviewingVoice(null); }
  }, [previewingVoice]);

  /* ── Core TTS generation (shared by both normal generate and history re-generate) ── */
  const runGenerate = useCallback(async (text: string, voice: string) => {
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
        body: JSON.stringify({ text, voice }),
        signal: generateAbortController.current.signal,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Generation failed" }));
        throw new Error(err.error || "Generation failed");
      }
      const arrayBuffer = await res.arrayBuffer();
      const mp3Blob = new Blob([arrayBuffer], { type: "audio/mpeg" });
      const url = URL.createObjectURL(mp3Blob);
      setAudioUrl(url);
      setTimeout(() => audioRef.current?.play().catch(() => {}), 100);
      return true;
    } catch (err: any) {
      if (err.name !== "AbortError")
        setGenerationError(err.message || "Generation failed. Please try again.");
      return false;
    } finally {
      setIsGenerating(false);
      generateAbortController.current = null;
    }
  }, []);

  const handleGenerate = useCallback(async () => {
    const trimmed = script.trim();
    if (!trimmed) return;
    const activeVoice = mode === "main" ? mainVoice : labVoice;
    if (!activeVoice) return;

    const ok = await runGenerate(trimmed, activeVoice);
    if (ok) {
      const wc = trimmed.split(/\s+/).filter(w => w.length > 0).length;
      const entry: HistoryEntry = {
        id: Date.now().toString(),
        script: trimmed,
        voice: activeVoice,
        voiceName: ALL_VOICES.find(v => v.id === activeVoice)?.name ?? activeVoice,
        mode,
        wordCount: wc,
        charCount: trimmed.length,
        createdAt: new Date().toISOString(),
      };
      setGenHistory(prev => {
        const next = [entry, ...prev].slice(0, MAX_HISTORY);
        saveHistory(next);
        return next;
      });
    }
  }, [script, mode, mainVoice, labVoice, runGenerate]);

  /* ── History actions ── */
  const handleRestoreAndGenerate = useCallback(async (entry: HistoryEntry) => {
    setScript(entry.script);
    if (entry.mode === "main") {
      setMode("main");
      setMainVoice(entry.voice);
      localStorage.setItem("logiq.mainVoice", entry.voice);
    } else {
      setMode("lab");
      setLabVoice(entry.voice);
    }
    setSettingsTab("voice");
    setShowMobilePanel(false);
    await runGenerate(entry.script, entry.voice);
  }, [runGenerate]);

  const handleLoadScript = useCallback((entry: HistoryEntry) => {
    setScript(entry.script);
    if (entry.mode === "main") {
      setMode("main");
      setMainVoice(entry.voice);
      localStorage.setItem("logiq.mainVoice", entry.voice);
    } else {
      setMode("lab");
      setLabVoice(entry.voice);
    }
    setSettingsTab("voice");
    setShowMobilePanel(false);
  }, []);

  const handleDeleteHistory = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setGenHistory(prev => {
      const next = prev.filter(h => h.id !== id);
      saveHistory(next);
      return next;
    });
  }, []);

  const handleClearHistory = useCallback(() => {
    setGenHistory([]);
    saveHistory([]);
  }, []);

  const activeVoiceObj = mode === "main"
    ? MAIN_VOICES.find(v => v.id === mainVoice)
    : LAB_VOICES.find(v => v.id === labVoice);

  const canGenerate = !isGenerating && script.trim().length > 0 && (mode === "lab" || !!mainVoice);

  /* ── Settings Panel (shared: desktop sidebar + mobile sheet) ── */
  const SettingsPanel = ({ onClose }: { onClose?: () => void }) => (
    <div className="flex flex-col h-full">

      {/* Top-level tabs: Voice | History */}
      <div className="flex items-center justify-between px-4 shrink-0 border-b border-border">
        <div className="flex">
          {(["voice", "history"] as SettingsTab[]).map(tab => (
            <button
              key={tab}
              data-testid={`settings-tab-${tab}`}
              onClick={() => setSettingsTab(tab)}
              className={`relative py-3 px-1 mr-5 text-sm font-medium transition-colors ${
                settingsTab === tab
                  ? "text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab === "voice" ? "Voice" : (
                <span className="flex items-center gap-1.5">
                  History
                  {genHistory.length > 0 && (
                    <span className="text-[10px] font-mono bg-secondary text-muted-foreground px-1.5 py-0.5 rounded-full min-w-[18px] text-center">
                      {genHistory.length}
                    </span>
                  )}
                </span>
              )}
              {settingsTab === tab && (
                <motion.div
                  layoutId="settingsTabLine"
                  className="absolute bottom-0 left-0 right-0 h-[2px] bg-foreground rounded-full"
                  transition={{ type: "spring", stiffness: 400, damping: 30 }}
                />
              )}
            </button>
          ))}
        </div>
        {onClose && (
          <button onClick={onClose} className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Panel content */}
      <AnimatePresence mode="wait" initial={false}>
        {settingsTab === "voice" ? (
          <motion.div
            key="voice-panel"
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -8 }}
            transition={{ duration: 0.15 }}
            className="flex-1 overflow-y-auto flex flex-col"
          >
            {/* Mode tabs inside voice panel */}
            <div className="flex gap-1 px-4 pt-3 pb-2 shrink-0">
              <button
                data-testid="tab-main"
                onClick={() => setMode("main")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                  mode === "main"
                    ? "bg-secondary text-foreground"
                    : "text-muted-foreground hover:text-foreground hover:bg-secondary/50"
                }`}
              >
                Main Voice
              </button>
              <button
                data-testid="tab-lab"
                onClick={() => setMode("lab")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                  mode === "lab"
                    ? "bg-secondary text-foreground"
                    : "text-muted-foreground hover:text-foreground hover:bg-secondary/50"
                }`}
              >
                Voice Lab
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 pb-4 flex flex-col gap-4">
              <div>
                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest mb-2">
                  {mode === "main" ? "Narrator" : "Lab Voice"}
                </p>

                {mode === "main" && mainVoice && (
                  <button
                    data-testid="change-voice-btn"
                    onClick={() => setShowSetup(true)}
                    className="w-full flex items-center gap-3 px-3 py-3 rounded-xl border border-border hover:border-primary/40 bg-card hover:bg-secondary/40 transition-all text-left group"
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-primary shrink-0 shadow-[0_0_8px_hsl(var(--primary)/0.6)]" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-foreground truncate">{MAIN_VOICES.find(v => v.id === mainVoice)?.name}</p>
                      <p className="text-xs text-muted-foreground truncate">{MAIN_VOICES.find(v => v.id === mainVoice)?.desc}</p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-muted-foreground group-hover:text-foreground transition-colors shrink-0" />
                  </button>
                )}

                {mode === "main" && !mainVoice && (
                  <button
                    onClick={() => setShowSetup(true)}
                    className="w-full flex items-center gap-3 px-3 py-3 rounded-xl border border-dashed border-border hover:border-primary/40 text-muted-foreground hover:text-foreground transition-all text-sm"
                  >
                    <Mic2 className="w-4 h-4 shrink-0" />
                    <span>Choose your narrator voice</span>
                    <ChevronRight className="w-4 h-4 ml-auto shrink-0" />
                  </button>
                )}

                {mode === "lab" && (
                  <div className="flex flex-col gap-2">
                    {LAB_VOICES.map((v, i) => (
                      <motion.div
                        key={v.id}
                        initial={{ opacity: 0, x: 8 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: i * 0.04 }}
                        data-testid={`voice-card-${v.id}`}
                        onClick={() => setLabVoice(v.id)}
                        className={`relative flex items-center gap-3 px-3 py-3 rounded-xl border cursor-pointer transition-all ${
                          labVoice === v.id
                            ? "bg-primary/5 border-primary/40 shadow-sm"
                            : "border-border hover:border-border/80 hover:bg-secondary/40 bg-card"
                        }`}
                      >
                        <div className={`w-2 h-2 rounded-full shrink-0 transition-colors ${
                          labVoice === v.id ? "bg-primary" : "bg-muted-foreground/30"
                        }`} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className={`text-sm font-semibold ${labVoice === v.id ? "text-primary" : "text-foreground"}`}>{v.name}</span>
                            <span className="text-[9px] font-mono font-bold bg-secondary text-muted-foreground px-1.5 py-0.5 rounded">{getBadgeLabel(v.id)}</span>
                            {labVoice === v.id && <CheckCircle2 className="w-3.5 h-3.5 text-primary ml-auto" />}
                          </div>
                          <p className="text-xs text-muted-foreground truncate mt-0.5">{v.desc}</p>
                        </div>
                        <button
                          data-testid={`preview-lab-${v.id}`}
                          onClick={e => handlePreview(v.id, e)}
                          className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-all ${
                            previewingVoice === v.id
                              ? "bg-primary text-primary-foreground"
                              : "bg-secondary text-muted-foreground hover:bg-primary/10 hover:text-primary"
                          }`}
                        >
                          {previewingVoice === v.id
                            ? <SquareSquare className="w-3.5 h-3.5" />
                            : <Play className="w-3.5 h-3.5 ml-0.5" />
                          }
                        </button>
                      </motion.div>
                    ))}
                  </div>
                )}
              </div>

              {activeVoiceObj && (
                <div className="rounded-xl bg-secondary/60 border border-border px-4 py-3">
                  <p className="text-[10px] font-mono font-bold text-muted-foreground uppercase tracking-widest mb-1.5">Active Voice</p>
                  <p className="text-sm font-semibold text-foreground">{activeVoiceObj.name}</p>
                  <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{activeVoiceObj.desc}</p>
                  <div className="flex items-center gap-1.5 mt-2">
                    <span className="text-[10px] font-mono bg-background border border-border text-muted-foreground px-2 py-0.5 rounded">{getBadgeLabel(activeVoiceObj.id)}</span>
                    <span className="text-[10px] font-mono bg-background border border-border text-muted-foreground px-2 py-0.5 rounded">MP3</span>
                    <span className="text-[10px] font-mono bg-background border border-border text-muted-foreground px-2 py-0.5 rounded">Neural</span>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="history-panel"
            initial={{ opacity: 0, x: 8 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 8 }}
            transition={{ duration: 0.15 }}
            className="flex-1 overflow-y-auto flex flex-col"
          >
            {genHistory.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
                <div className="w-12 h-12 rounded-2xl bg-secondary flex items-center justify-center">
                  <History className="w-5 h-5 text-muted-foreground/50" />
                </div>
                <p className="text-sm font-medium text-muted-foreground">No generations yet</p>
                <p className="text-xs text-muted-foreground/60 leading-relaxed">
                  Generate your first narration and it will appear here.
                </p>
              </div>
            ) : (
              <div className="flex flex-col">
                {/* Header row */}
                <div className="flex items-center justify-between px-4 py-2.5 shrink-0">
                  <p className="text-[10px] font-mono font-semibold text-muted-foreground uppercase tracking-widest">
                    {genHistory.length} generation{genHistory.length !== 1 ? "s" : ""}
                  </p>
                  <button
                    data-testid="clear-history-btn"
                    onClick={handleClearHistory}
                    className="text-[10px] font-mono text-muted-foreground/60 hover:text-destructive transition-colors"
                  >
                    Clear all
                  </button>
                </div>

                {/* Entries */}
                <div className="flex flex-col gap-0 divide-y divide-border">
                  {genHistory.map((entry, i) => (
                    <motion.div
                      key={entry.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: i * 0.03 }}
                      data-testid={`history-entry-${entry.id}`}
                      className="group px-4 py-3 hover:bg-secondary/40 transition-colors"
                    >
                      {/* Top row: voice name + badge + time + delete */}
                      <div className="flex items-center gap-2 mb-1.5">
                        <span className="text-xs font-semibold text-foreground">{entry.voiceName}</span>
                        <span className="text-[9px] font-mono bg-secondary text-muted-foreground px-1.5 py-0.5 rounded shrink-0">
                          {getBadgeLabel(entry.voice)}
                        </span>
                        <span className="text-[10px] font-mono text-muted-foreground/50 ml-auto shrink-0">
                          {relativeTime(entry.createdAt)}
                        </span>
                        <button
                          data-testid={`delete-history-${entry.id}`}
                          onClick={e => handleDeleteHistory(entry.id, e)}
                          className="opacity-0 group-hover:opacity-100 transition-opacity p-0.5 rounded text-muted-foreground/50 hover:text-destructive shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>

                      {/* Script preview */}
                      <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2 mb-2">
                        {entry.script}
                      </p>

                      {/* Stats + actions row */}
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono text-muted-foreground/60 flex items-center gap-1">
                          <AudioLines className="w-2.5 h-2.5" />
                          {entry.wordCount.toLocaleString()} words
                        </span>
                        <span className="text-[10px] font-mono text-muted-foreground/60 flex items-center gap-1">
                          <Clock className="w-2.5 h-2.5" />
                          {formatReadTime(entry.wordCount)}
                        </span>
                        <div className="flex items-center gap-1 ml-auto">
                          <button
                            data-testid={`load-history-${entry.id}`}
                            onClick={() => handleLoadScript(entry)}
                            title="Load script"
                            className="text-[10px] font-semibold px-2 py-1 rounded-md bg-secondary hover:bg-secondary/80 text-muted-foreground hover:text-foreground transition-all"
                          >
                            Load
                          </button>
                          <button
                            data-testid={`regen-history-${entry.id}`}
                            onClick={() => handleRestoreAndGenerate(entry)}
                            title="Regenerate"
                            disabled={isGenerating}
                            className="flex items-center gap-1 text-[10px] font-semibold px-2 py-1 rounded-md bg-foreground text-background hover:opacity-85 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                            Regen
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );

  return (
    <div className="flex flex-col bg-background text-foreground" style={{ height: "100dvh" }}>

      {/* ── Header ── */}
      <header className="h-12 md:h-14 border-b border-border flex items-center justify-between px-4 shrink-0 bg-background/80 backdrop-blur-md z-20">
        <div className="flex items-center gap-3">
          <img src="/favicon.svg" alt="LogiQ Voice Lab" className="w-8 h-8 rounded-lg shadow-sm" />
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-bold text-foreground tracking-tight">LogiQ Voice Lab</span>
            <span className="hidden sm:inline text-[10px] font-mono font-semibold text-muted-foreground/60 uppercase tracking-widest border border-border rounded px-1.5 py-0.5">Narration Studio</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowMobilePanel(true)}
            className="md:hidden flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card text-sm font-medium text-muted-foreground hover:text-foreground hover:border-primary/40 transition-all"
          >
            <Settings className="w-3.5 h-3.5" />
            <span className="text-xs">{activeVoiceObj?.name ?? "Voice"}</span>
          </button>

          <button
            data-testid="theme-toggle"
            onClick={toggleTheme}
            aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
            className="relative w-12 h-7 rounded-full border border-border bg-card hover:bg-secondary transition-colors flex items-center px-0.5"
          >
            <motion.div
              initial={false}
              animate={{ x: dark ? 20 : 0 }}
              transition={{ type: "spring", stiffness: 400, damping: 28 }}
              className="w-6 h-6 rounded-full bg-background border border-border shadow-sm flex items-center justify-center"
            >
              {dark ? <Moon className="w-3 h-3 text-foreground" /> : <Sun className="w-3 h-3 text-foreground" />}
            </motion.div>
          </button>
        </div>
      </header>

      {/* ── Body ── */}
      <div className="flex flex-1 overflow-hidden">

        {/* ── Left: Editor ── */}
        <div className="flex-1 flex flex-col overflow-hidden min-w-0">

          <div className="flex-1 overflow-auto relative">
            <textarea
              data-testid="script-input"
              value={script}
              onChange={e => setScript(e.target.value)}
              placeholder="Start typing or paste your historical narrative here..."
              className="absolute inset-0 w-full h-full resize-none bg-transparent border-0 outline-none px-5 py-5 md:px-8 md:py-7 text-base md:text-lg leading-relaxed placeholder:text-muted-foreground/35 text-foreground font-sans"
            />
          </div>

          {/* Audio player */}
          <AnimatePresence>
            {audioUrl && (
              <motion.div
                key="audio-panel"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.25, ease: "easeOut" }}
                className="border-t border-border bg-card/60 backdrop-blur-sm overflow-hidden"
                data-testid="audio-player"
              >
                <div className="px-4 md:px-6 py-3 flex items-center gap-3">
                  <button
                    onClick={togglePlayPause}
                    className="w-9 h-9 shrink-0 rounded-full bg-foreground text-background flex items-center justify-center hover:opacity-80 active:scale-95 transition-all shadow-sm"
                  >
                    {isPlaying
                      ? <Pause className="w-3.5 h-3.5 fill-current" />
                      : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                    }
                  </button>
                  <div className="flex-1 flex flex-col gap-1 min-w-0">
                    <Slider
                      value={[currentTime]}
                      max={duration || 100}
                      step={0.1}
                      onValueChange={handleSeek}
                      className="w-full cursor-pointer"
                    />
                    <div className="flex justify-between text-[10px] font-mono text-muted-foreground">
                      <span>{formatAudioTime(currentTime)}</span>
                      <span>{formatAudioTime(duration)}</span>
                    </div>
                  </div>
                  <a
                    href={audioUrl}
                    download={`logiq-voice-${format(new Date(), "yyyyMMdd-HHmm")}.mp3`}
                    data-testid="download-btn"
                    className="shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-background hover:bg-secondary text-xs font-semibold text-foreground transition-all"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">MP3</span>
                  </a>
                  <audio ref={audioRef} src={audioUrl} className="hidden" />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Bottom Bar */}
          <div className="border-t border-border px-4 md:px-6 py-2.5 flex items-center gap-3 shrink-0 bg-background/80 backdrop-blur-sm">
            <div className="flex items-center gap-2 flex-1 min-w-0 overflow-hidden">
              {wordCount > 0 ? (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span data-testid="word-count" className="flex items-center gap-1 text-[11px] font-mono text-muted-foreground">
                    <AudioLines className="w-3 h-3" />
                    {wordCount.toLocaleString()} words
                  </span>
                  <span className="text-muted-foreground/40 text-xs">·</span>
                  <span data-testid="char-count" className="flex items-center gap-1 text-[11px] font-mono text-muted-foreground">
                    <Activity className="w-3 h-3" />
                    {charCount.toLocaleString()} chars
                  </span>
                  <span className="text-muted-foreground/40 text-xs hidden sm:inline">·</span>
                  <span data-testid="read-time" className="hidden sm:flex items-center gap-1 text-[11px] font-mono font-semibold text-primary">
                    <Clock className="w-3 h-3" />
                    {readTime}
                  </span>
                </div>
              ) : (
                <span className="text-[11px] font-mono text-muted-foreground/50">
                  {charCount} / 5,000 characters
                </span>
              )}
            </div>

            <motion.button
              data-testid="generate-btn"
              onClick={handleGenerate}
              disabled={!canGenerate}
              whileHover={canGenerate ? { scale: 1.02 } : {}}
              whileTap={canGenerate ? { scale: 0.97 } : {}}
              className={`shrink-0 flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-semibold transition-all shadow-sm ${
                canGenerate
                  ? "bg-foreground text-background hover:opacity-90"
                  : "bg-secondary text-muted-foreground cursor-not-allowed"
              } ${isGenerating ? "min-w-[160px] justify-center" : ""}`}
            >
              <AnimatePresence mode="popLayout" initial={false}>
                {isGenerating ? (
                  <motion.div key="gen" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-2">
                    <WaveformBars color={dark ? "bg-background" : "bg-foreground"} />
                    <span>{elapsed}s</span>
                  </motion.div>
                ) : (
                  <motion.div key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4" />
                    <span>Generate speech</span>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.button>
          </div>

          <AnimatePresence>
            {generationError && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="px-4 py-2.5 bg-destructive/10 border-t border-destructive/20"
              >
                <p data-testid="generation-error" className="text-xs text-destructive font-medium">{generationError}</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Right: Settings Panel (desktop) */}
        <div className="hidden md:flex w-72 lg:w-80 border-l border-border flex-col overflow-hidden bg-card/30 shrink-0">
          <SettingsPanel />
        </div>

      </div>

      {/* Mobile Settings Sheet */}
      <AnimatePresence>
        {showMobilePanel && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-background/60 backdrop-blur-sm z-30 md:hidden"
              onClick={() => setShowMobilePanel(false)}
            />
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 300, damping: 30 }}
              className="fixed bottom-0 left-0 right-0 z-40 md:hidden bg-card border-t border-border rounded-t-2xl"
              style={{ maxHeight: "75dvh" }}
            >
              <div className="w-10 h-1 bg-border rounded-full mx-auto mt-3 mb-1" />
              <div className="h-[calc(75dvh-2rem)] overflow-hidden">
                <SettingsPanel onClose={() => setShowMobilePanel(false)} />
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Voice Setup Modal */}
      <Dialog open={showSetup} onOpenChange={setShowSetup}>
        <DialogContent className="sm:max-w-lg bg-card border-border p-0 overflow-hidden rounded-2xl">
          <div className="px-6 pt-6 pb-3">
            <DialogHeader>
              <DialogTitle className="text-xl font-bold text-foreground">Select Main Narrator</DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground mt-1">
                Choose the foundational voice for your documentary channel.
              </DialogDescription>
            </DialogHeader>
          </div>
          <div className="flex flex-col gap-1.5 px-4 pb-5 max-h-[60vh] overflow-y-auto">
            {MAIN_VOICES.map(v => (
              <div key={v.id} className="flex items-center gap-3 p-3 rounded-xl hover:bg-secondary/60 transition-colors group">
                <button
                  data-testid={`preview-main-${v.id}`}
                  onClick={e => handlePreview(v.id, e)}
                  className={`shrink-0 w-10 h-10 rounded-full flex items-center justify-center transition-all border ${
                    previewingVoice === v.id
                      ? "bg-primary text-primary-foreground border-primary shadow-md"
                      : "bg-background border-border text-muted-foreground hover:border-primary/50 hover:text-foreground"
                  }`}
                >
                  {previewingVoice === v.id ? <SquareSquare className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                </button>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">{v.name}</span>
                    <span className="text-[9px] font-mono font-bold bg-secondary text-muted-foreground px-1.5 py-0.5 rounded border border-border">
                      {getBadgeLabel(v.id)}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5 truncate">{v.desc}</p>
                </div>
                <button
                  data-testid={`select-main-${v.id}`}
                  onClick={() => handleMainVoiceSelect(v.id)}
                  className="shrink-0 px-4 py-2 rounded-lg bg-foreground text-background text-xs font-bold hover:opacity-85 transition-all"
                >
                  Select
                </button>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Toaster />
    </div>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <LogiqStudio />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
