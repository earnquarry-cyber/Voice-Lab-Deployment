import React, { useState, useEffect, useRef, useMemo } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Mic2, Play, Download, Settings2, Loader2, Volume2, SquareSquare, StopCircle, RefreshCw, AudioLines } from "lucide-react";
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

function LogiqStudio() {
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem("logiq.lastMode") as Mode) || "main");
  const [mainVoice, setMainVoice] = useState<string | null>(() => localStorage.getItem("logiq.mainVoice"));
  const [labVoice, setLabVoice] = useState<string>("en-US-BrianNeural");
  const [script, setScript] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  
  const [showSetup, setShowSetup] = useState(!localStorage.getItem("logiq.mainVoice"));
  
  const [previewingVoice, setPreviewingVoice] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  
  const generateAbortController = useRef<AbortController | null>(null);
  
  useEffect(() => {
    localStorage.setItem("logiq.lastMode", mode);
  }, [mode]);

  useEffect(() => {
    document.documentElement.classList.add('dark');
  }, []);

  const wordCount = useMemo(() => {
    return script.trim().split(/\s+/).filter(w => w.length > 0).length;
  }, [script]);

  const readTimeMinutes = Math.ceil(wordCount / 150);

  const handleMainVoiceSelect = (voiceId: string) => {
    setMainVoice(voiceId);
    localStorage.setItem("logiq.mainVoice", voiceId);
    setShowSetup(false);
    // stop any playing preview
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      setPreviewingVoice(null);
    }
  };

  const handlePreview = async (voiceId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    
    if (previewingVoice === voiceId) {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        setPreviewingVoice(null);
      }
      return;
    }
    
    try {
      setPreviewingVoice(voiceId);
      const res = await fetch("/api/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voice: voiceId })
      });
      
      if (!res.ok) throw new Error("Failed to load preview");
      
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
      
      const audio = new Audio(url);
      previewAudioRef.current = audio;
      
      audio.onended = () => setPreviewingVoice(null);
      audio.onerror = () => setPreviewingVoice(null);
      
      await audio.play();
    } catch (err) {
      console.error(err);
      setPreviewingVoice(null);
    }
  };

  const handleGenerate = async () => {
    if (!script.trim()) return;
    
    const activeVoice = mode === "main" ? mainVoice : labVoice;
    if (!activeVoice) return;
    
    if (generateAbortController.current) {
      generateAbortController.current.abort();
    }
    
    generateAbortController.current = new AbortController();
    
    try {
      setIsGenerating(true);
      setAudioUrl(null);
      
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: script, voice: activeVoice }),
        signal: generateAbortController.current.signal
      });
      
      if (!res.ok) throw new Error("Generation failed");
      
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      
      setAudioUrl(url);
    } catch (err: any) {
      if (err.name === 'AbortError') {
        console.log('Generation aborted');
      } else {
        console.error(err);
        // Show toast? Not strictly required by prompt but good practice if it fails
      }
    } finally {
      setIsGenerating(false);
      generateAbortController.current = null;
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col items-center py-12 px-6">
      <div className="w-full max-w-4xl flex flex-col gap-8">
        
        {/* Header */}
        <header className="flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center border border-primary/20">
              <Mic2 className="w-5 h-5 text-primary" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight">LogiQ Voice Lab</h1>
          </div>
          <p className="text-muted-foreground text-sm">Cinematic personal narration studio</p>
        </header>

        {/* Mode Selector */}
        <div className="flex bg-secondary/50 p-1 rounded-lg w-fit border border-border">
          <button 
            onClick={() => setMode("main")}
            className={`px-6 py-2 text-sm font-medium rounded-md transition-all duration-200 ${mode === "main" ? "bg-background text-primary shadow-sm border border-border" : "text-muted-foreground hover:text-foreground"}`}
          >
            Main Voice
          </button>
          <button 
            onClick={() => setMode("lab")}
            className={`px-6 py-2 text-sm font-medium rounded-md transition-all duration-200 ${mode === "lab" ? "bg-background text-primary shadow-sm border border-border" : "text-muted-foreground hover:text-foreground"}`}
          >
            Voice Lab
          </button>
        </div>

        {/* Voice Panel */}
        <div className="flex flex-col gap-4 animate-in fade-in slide-in-from-bottom-4 duration-500">
          {mode === "main" && mainVoice && (
            <div className="bg-card border border-border rounded-xl p-6 flex items-center justify-between shadow-sm">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-primary uppercase tracking-wider">Locked Voice</span>
                <h3 className="text-lg font-medium">{MAIN_VOICES.find(v => v.id === mainVoice)?.name}</h3>
                <p className="text-sm text-muted-foreground">{MAIN_VOICES.find(v => v.id === mainVoice)?.desc}</p>
              </div>
              <button 
                onClick={() => setShowSetup(true)}
                className="text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-1 bg-secondary/50 px-3 py-1.5 rounded-full border border-transparent hover:border-primary/20"
              >
                <RefreshCw className="w-3 h-3" />
                Change Main Voice
              </button>
            </div>
          )}

          {mode === "lab" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {LAB_VOICES.map((v) => (
                <div 
                  key={v.id}
                  onClick={() => setLabVoice(v.id)}
                  className={`relative p-5 rounded-xl border transition-all cursor-pointer group ${labVoice === v.id ? "bg-primary/5 border-primary shadow-[0_0_15px_rgba(6,182,212,0.1)]" : "bg-card border-border hover:border-primary/30"}`}
                >
                  <div className="flex justify-between items-start mb-2">
                    <h3 className={`font-medium ${labVoice === v.id ? "text-primary" : "text-foreground"}`}>{v.name}</h3>
                    <button 
                      onClick={(e) => handlePreview(v.id, e)}
                      className="w-8 h-8 rounded-full bg-secondary flex items-center justify-center hover:bg-primary/20 text-muted-foreground hover:text-primary transition-colors"
                    >
                      {previewingVoice === v.id ? <SquareSquare className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="text-sm text-muted-foreground leading-relaxed">{v.desc}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Script Area */}
        <div className="flex flex-col gap-2">
          <div className="relative group">
            <textarea
              value={script}
              onChange={(e) => setScript(e.target.value)}
              placeholder="Paste your narration script here..."
              className="w-full min-h-[300px] bg-card border border-border rounded-xl p-6 text-base md:text-lg leading-relaxed resize-y focus:outline-none focus:ring-1 focus:ring-primary/50 focus:border-primary/50 transition-all placeholder:text-muted-foreground/50 shadow-sm"
              style={{ fieldSizing: "content" } as any}
            />
            {/* Ambient subtle glow when focused */}
            <div className="absolute inset-0 -z-10 rounded-xl bg-primary/5 opacity-0 group-focus-within:opacity-100 blur-xl transition-opacity duration-700 pointer-events-none"></div>
          </div>
          
          {/* Stats Row */}
          <div className="flex items-center gap-4 text-xs text-muted-foreground px-2">
            <span className="flex items-center gap-1.5"><AudioLines className="w-3.5 h-3.5 opacity-70" /> {wordCount} words</span>
            <span className="w-1 h-1 rounded-full bg-border"></span>
            <span>~{readTimeMinutes} min read</span>
          </div>
        </div>

        {/* Generate Action */}
        <div className="flex flex-col sm:flex-row items-center gap-4 mt-4">
          <button
            onClick={handleGenerate}
            disabled={isGenerating || !script.trim()}
            className="w-full sm:w-auto flex-1 bg-primary text-primary-foreground font-medium px-8 py-4 rounded-xl flex items-center justify-center gap-3 hover:bg-primary/90 transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_0_20px_rgba(6,182,212,0.15)] hover:shadow-[0_0_30px_rgba(6,182,212,0.3)] disabled:shadow-none"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                Generating Audio...
              </>
            ) : (
              <>
                <Play className="w-5 h-5 fill-current" />
                Generate Voiceover
              </>
            )}
          </button>

          {isGenerating && (
            <div className="flex items-center gap-1 h-8 px-4 opacity-70">
              <div className="w-1 bg-primary rounded-full animate-[pulse_1s_ease-in-out_infinite] h-full" style={{ animationDelay: '0ms' }} />
              <div className="w-1 bg-primary rounded-full animate-[pulse_1s_ease-in-out_infinite] h-2/3" style={{ animationDelay: '150ms' }} />
              <div className="w-1 bg-primary rounded-full animate-[pulse_1s_ease-in-out_infinite] h-4/5" style={{ animationDelay: '300ms' }} />
              <div className="w-1 bg-primary rounded-full animate-[pulse_1s_ease-in-out_infinite] h-1/2" style={{ animationDelay: '450ms' }} />
            </div>
          )}
        </div>

        {/* Audio Player */}
        {audioUrl && (
          <div className="bg-card border border-border p-4 rounded-xl flex flex-col sm:flex-row items-center gap-4 animate-in slide-in-from-bottom-4 fade-in duration-500 shadow-lg">
            <audio src={audioUrl} controls autoPlay className="w-full flex-1 [&::-webkit-media-controls-panel]:bg-secondary [&::-webkit-media-controls-panel]:rounded-lg" />
            <a 
              href={audioUrl}
              download={`logiq-voice-${format(new Date(), "yyyyMMdd-HHmm")}.mp3`}
              className="flex items-center gap-2 bg-secondary hover:bg-secondary/80 text-foreground px-4 py-2 rounded-lg text-sm font-medium transition-colors border border-border shrink-0 w-full sm:w-auto justify-center"
            >
              <Download className="w-4 h-4" />
              Download MP3
            </a>
          </div>
        )}

      </div>

      {/* Setup Modal */}
      <Dialog open={showSetup} onOpenChange={setShowSetup}>
        <DialogContent className="sm:max-w-2xl bg-card border-border">
          <DialogHeader>
            <DialogTitle className="text-xl">Set your Main Voice</DialogTitle>
            <DialogDescription>
              Choose the primary voice for your documentary projects. You can change this later.
            </DialogDescription>
          </DialogHeader>
          
          <div className="grid grid-cols-1 gap-3 mt-4">
            {MAIN_VOICES.map((v) => (
              <div
                key={v.id}
                className="flex items-center justify-between p-4 rounded-xl border border-border hover:border-primary/30 hover:bg-primary/5 transition-all group"
              >
                <div className="flex flex-col gap-1 flex-1 min-w-0">
                  <span className="font-medium">{v.name}</span>
                  <span className="text-sm text-muted-foreground">{v.desc}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0 ml-4">
                  <button
                    onClick={(e) => handlePreview(v.id, e)}
                    data-testid={`preview-voice-${v.id}`}
                    title="Preview voice"
                    className="w-8 h-8 rounded-full bg-secondary flex items-center justify-center hover:bg-primary/20 text-muted-foreground hover:text-primary transition-colors"
                  >
                    {previewingVoice === v.id
                      ? <SquareSquare className="w-4 h-4" />
                      : <Volume2 className="w-4 h-4" />}
                  </button>
                  <button
                    onClick={() => handleMainVoiceSelect(v.id)}
                    data-testid={`select-voice-${v.id}`}
                    className="px-4 py-1.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary text-sm font-medium border border-primary/20 hover:border-primary/40 transition-all"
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
