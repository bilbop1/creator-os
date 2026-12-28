import * as React from "react";
import {
  Camera,
  CameraOff,
  FlipHorizontal2,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  SwitchCamera,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { apiRequest } from "@/lib/api";
import type { ShootItem } from "@/lib/types";
import { cn, inferPropCue } from "@/lib/utils";

const MAX_BYTES = 512 * 1024 * 1024;
const STOP_BYTES = MAX_BYTES - 8 * 1024 * 1024;
const STOP_MS = 3_598_000;
type PendingTake = { blob: Blob; url: string; seconds: number; itemId: string };

interface TeleprompterOverlayProps {
  item: ShootItem | null;
  batchQueue: ShootItem[];
  batchIdx: number;
  open: boolean;
  onClose: () => void;
  onNextBatch: () => void;
  onTakeUploaded: () => Promise<void>;
}

export function TeleprompterOverlay({
  item,
  batchQueue,
  batchIdx,
  open,
  onClose,
  onNextBatch,
  onTakeUploaded,
}: TeleprompterOverlayProps) {
  const [camLive, setCamLive] = React.useState(false);
  const [facingMode, setFacingMode] = React.useState<"user" | "environment">("user");
  const [recording, setRecording] = React.useState(false);
  const [scrolling, setScrolling] = React.useState(false);
  const [tuneOpen, setTuneOpen] = React.useState(false);
  const [mirrored, setMirrored] = React.useState(false);
  const [wpm, setWpm] = React.useState(145);
  const [fontSize, setFontSize] = React.useState(36);
  const [hookMode, setHookMode] = React.useState<"0" | "1" | "2" | "all">("0");
  const [elapsedSec, setElapsedSec] = React.useState(0);
  const [vuLevel, setVuLevel] = React.useState(0);
  const [reviewUrl, setReviewUrl] = React.useState<string | null>(null);
  const [reviewMeta, setReviewMeta] = React.useState("");

  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const scrollPaneRef = React.useRef<HTMLDivElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const recorderRef = React.useRef<MediaRecorder | null>(null);
  const [pending, setPending] = React.useState<PendingTake | null>(null);
  const [saving, setSaving] = React.useState(false);
  const uploading = React.useRef(false);
  const stopTimer = React.useRef<number | undefined>(undefined);
  React.useEffect(() => {
    if (!pending) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      URL.revokeObjectURL(pending.url);
    };
  }, [pending]);
  const audioCtxRef = React.useRef<AudioContext | null>(null);
  const rafScrollRef = React.useRef<number | null>(null);
  const rafVuRef = React.useRef<number | null>(null);
  const recStartRef = React.useRef<number>(0);

  const stopStream = React.useCallback(() => {
    if (rafVuRef.current) cancelAnimationFrame(rafVuRef.current);
    rafVuRef.current = null;
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCamLive(false);
    setVuLevel(0);
  }, []);

  const initCamera = React.useCallback(
    async (mode: "user" | "environment" = facingMode) => {
      stopStream();
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamLive(false);
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: mode, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: true,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCamLive(true);

        try {
          const AC =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          if (AC) {
            const ctx = new AC();
            const src = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 64;
            src.connect(analyser);
            audioCtxRef.current = ctx;
            const buf = new Uint8Array(analyser.frequencyBinCount);
            const tickVu = () => {
              analyser.getByteFrequencyData(buf);
              let peak = 0;
              for (let i = 0; i < buf.length; i++) if (buf[i] > peak) peak = buf[i];
              const norm = peak / 255;
              setVuLevel(norm < 0.05 ? 0 : Math.max(1, Math.min(10, Math.round(norm * 10))));
              rafVuRef.current = requestAnimationFrame(tickVu);
            };
            rafVuRef.current = requestAnimationFrame(tickVu);
          }
        } catch {
          setVuLevel(0);
        }
      } catch {
        setCamLive(false);
      }
    },
    [facingMode, stopStream]
  );

  React.useEffect(() => {
    if (!open || !item) return;
    setWpm(item.wpm || 145);
    setFontSize(window.innerWidth <= 820 ? 34 : 48);
    setHookMode("0");
    setRecording(false);
    setScrolling(false);
    setTuneOpen(false);
    setReviewUrl(null);
    if (scrollPaneRef.current) scrollPaneRef.current.scrollTop = 0;
    return () => {
      window.clearTimeout(stopTimer.current);
      if (rafScrollRef.current) cancelAnimationFrame(rafScrollRef.current);
      stopStream();
    };
  }, [open, item?.id]);

  // Deliberate 1.0s eye-lock settle before smooth scroll advances -> ZERO clipped cue at REC start!
  React.useEffect(() => {
    if (!scrolling || !open) {
      if (rafScrollRef.current) cancelAnimationFrame(rafScrollRef.current);
      rafScrollRef.current = null;
      return;
    }
    let last = performance.now();
    const startTs = last;
    const step = (ts: number) => {
      const dt = (ts - last) / 1000;
      last = ts;
      if (scrollPaneRef.current && ts - startTs > 1050) {
        const pxPerSec = (wpm / 145) * 30 * (fontSize / 36);
        scrollPaneRef.current.scrollTop += pxPerSec * dt;
      }
      rafScrollRef.current = requestAnimationFrame(step);
    };
    rafScrollRef.current = requestAnimationFrame(step);
    return () => {
      if (rafScrollRef.current) cancelAnimationFrame(rafScrollRef.current);
    };
  }, [scrolling, open, wpm, fontSize]);

  React.useEffect(() => {
    if (!recording) return;
    let id = 0;
    const tick = () => {
      setElapsedSec((performance.now() - recStartRef.current) / 1000);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [recording]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        if (pending || uploading.current) return;
        if (recorderRef.current) {
          if (recorderRef.current.state === "recording") recorderRef.current.stop();
          return;
        }
        setRecording(false);
        setScrolling(false);
        stopStream();
        onClose();
      } else if (ev.code === "Space") {
        ev.preventDefault();
        setScrolling((s) => !s);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, stopStream, pending]);

  if (!open || !item) return null;

  const spokenHooks = item.modular_hooks?.length ? item.modular_hooks.slice(0, 3) : [];
  const baseBeats = item.beats?.length
    ? item.beats
    : [{ beat: 1, window_sec: "0-8s", cue: "Direct to lens", spoken: item.script_text || "" }];

  const beatsToRender: { cue?: string; spoken: string; isSlate?: boolean }[] = [];
  if (hookMode === "all" && spokenHooks.length > 1) {
    spokenHooks.forEach((h, idx) => {
      beatsToRender.push({ isSlate: true, spoken: `Opener 0${idx + 1} — Speak clean` });
      beatsToRender.push({ cue: baseBeats[0]?.cue || "To lens", spoken: h });
    });
    if (baseBeats.length > 1) {
      beatsToRender.push({ isSlate: true, spoken: "Main body & close" });
      baseBeats.slice(1).forEach((b) => beatsToRender.push({ cue: b.cue, spoken: b.spoken }));
    }
  } else {
    const chosenIdx = Number(hookMode) || 0;
    baseBeats.forEach((b, i) => {
      beatsToRender.push({
        cue: b.cue,
        spoken: i === 0 && spokenHooks[chosenIdx] ? spokenHooks[chosenIdx] : b.spoken,
      });
    });
  }

  const uploadTake = async (take: PendingTake) => {
    if (uploading.current) return;
    uploading.current = true;
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append("file", take.blob, "take.webm");
      fd.append("duration_sec", take.seconds.toFixed(3));
      const result = await apiRequest<{ take: { media_url: string } }>(
        `/api/items/${encodeURIComponent(take.itemId)}/takes`, { method: "POST", body: fd }
      );
      setReviewUrl(result.take.media_url);
      setReviewMeta(`${take.seconds.toFixed(1)}s take saved locally`);
      setPending(null);
    } catch {
      toast.error("Save failed. Retry or download the take before closing this tab.");
      return;
    } finally {
      uploading.current = false;
      setSaving(false);
    }
    onTakeUploaded().catch(() => toast.info("Take saved. Refresh the planner to see it."));
  };

  const stopRec = () => {
    const recorder = recorderRef.current;
    if (recorder?.state === "recording") recorder.stop();
    window.clearTimeout(stopTimer.current);
  };

  const startRec = () => {
    if (pending || recorderRef.current || uploading.current) return;
    if (!camLive || !streamRef.current) {
      initCamera(facingMode);
      return;
    }
    const chunks: Blob[] = [];
    let size = 0;
    let duration = 0;
    let limited = false;
    try {
      const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus")
        ? "video/webm;codecs=vp8,opus" : "video/webm";
      const mr = new MediaRecorder(streamRef.current, { mimeType });
      mr.ondataavailable = ({ data }) => {
        const elapsed = performance.now() - recStartRef.current;
        if (data.size && size + data.size <= MAX_BYTES && elapsed <= 3_600_000) {
          chunks.push(data);
          size += data.size;
          duration = Math.max(0.001, elapsed / 1000);
        } else if (data.size) {
          limited = true;
        }
        if (limited || size >= STOP_BYTES || elapsed >= STOP_MS) {
          limited = true;
          stopRec();
        }
      };
      mr.onstop = () => {
        window.clearTimeout(stopTimer.current);
        recorderRef.current = null;
        setRecording(false);
        setScrolling(false);
        if (!chunks.length) return void toast.error("No usable recording");
        if (limited) toast.info("Recording limit reached. Saving the captured portion.");
        const blob = new Blob(chunks, { type: "video/webm" });
        const take = { blob, seconds: duration, url: URL.createObjectURL(blob), itemId: item.id };
        setPending(take);
        void uploadTake(take);
      };
      recStartRef.current = performance.now();
      mr.start(250);
      recorderRef.current = mr;
      stopTimer.current = window.setTimeout(() => {
        limited = true;
        stopRec();
      }, STOP_MS);
    } catch {
      recorderRef.current = null;
      toast.error("This browser cannot record WebM");
      return;
    }
    setElapsedSec(0);
    setTuneOpen(false);
    setRecording(true);
    setScrolling(true);
  };

  const discardRec = () => {
    const mr = recorderRef.current;
    if (!mr || mr.state === "inactive") return;
    mr.onstop = null;
    mr.ondataavailable = null;
    stopRec();
    recorderRef.current = null;
    setRecording(false);
    setScrolling(false);
    if (scrollPaneRef.current) scrollPaneRef.current.scrollTop = 0;
    toast.info("Take discarded");
  };

  const targetDur = Number(item.estimated_spoken_sec || 30);
  const phase = elapsedSec > targetDur ? "Over" : elapsedSec >= targetDur * 0.8 ? "Wrap" : "On time";

  return (
    <div
      data-testid="prompter-overlay"
      className={cn(
        "fixed inset-0 z-[100] flex flex-col justify-between bg-black text-white select-none",
        !camLive && "no-cam-mode",
        recording && "is-recording"
      )}
    >
      {/* Live Camera Feed */}
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className={cn("absolute inset-0 h-full w-full object-cover", !camLive && "hidden")}
      />

      {/* Viewfinder corner reticles ONLY when camera is genuinely live */}
      {camLive && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-3.5 z-[1]">
          <span className="absolute left-0 top-0 h-5 w-5 border-l-2 border-t-2 border-white/35" />
          <span className="absolute right-0 top-0 h-5 w-5 border-r-2 border-t-2 border-white/35" />
          <span className="absolute bottom-0 left-0 h-5 w-5 border-b-2 border-l-2 border-white/35" />
          <span className="absolute bottom-0 right-0 h-5 w-5 border-b-2 border-r-2 border-white/35" />
        </div>
      )}

      {/* TOP HUD + READING GLASS (Top-30% Glass Leaves Clear Live Framing Window!) */}
      <div className="relative z-10 flex flex-col bg-gradient-to-b from-black/95 via-black/75 to-transparent px-3.5 pb-2 pt-[max(0.65rem,env(safe-area-inset-top))]">
        <div
          className={cn(
            "mb-1.5 text-center text-[11px] font-bold uppercase tracking-[0.14em]",
            camLive ? "text-emerald-400" : "text-zinc-400"
          )}
        >
          ▲ Lens eye-line
        </div>

        <div className="mx-auto mb-2 flex min-h-11 w-full max-w-4xl items-center justify-between gap-2">
          <div className="inline-flex h-10 items-center gap-2 rounded-full border border-white/20 bg-zinc-950/95 px-3 text-xs font-bold whitespace-nowrap">
            <span
              className={cn(
                "h-2.5 w-2.5 rounded-full",
                recording ? "bg-red-500 shadow-[0_0_8px_#ef4444]" : camLive ? "bg-emerald-400" : "bg-zinc-400"
              )}
            />
            {recording ? (
              <span className="inline-flex items-center gap-2">
                <span className="tracking-wider">REC</span>
                <span className={cn("font-mono-tabular", phase==="Over"?"text-red-400":phase==="Wrap"?"text-amber-400":"text-green-400")}>
                  {phase} {elapsedSec.toFixed(1)}s{targetDur > 0 ? ` / ${targetDur.toFixed(1)}s` : ""}
                </span>
              </span>
            ) : camLive ? (
              <span>{facingMode === "user" ? "Live Front Cam" : "Live Rear Cam"}</span>
            ) : (
              <span>No Cam</span>
            )}
          </div>

          {recording ? (
            <div
              data-testid="prompter-vu-meter"
              aria-label="Peak audio meter"
              className="inline-flex h-10 items-center gap-2.5 rounded-full border border-white/25 bg-zinc-950/95 px-3.5"
            >
              <span className="text-xs font-bold text-white/85">dB</span>
              <div className="flex h-6 items-end gap-1">
                {Array.from({ length: 10 }).map((_, idx) => {
                  const lit = idx < vuLevel;
                  const barH = 8 + Math.round((idx / 9) * 16);
                  const barColor = !lit
                    ? "bg-white/22"
                    : idx >= 8
                      ? "bg-red-500"
                      : idx >= 6
                        ? "bg-amber-400"
                        : "bg-emerald-400";
                  return (
                    <span
                      key={idx}
                      style={{ height: `${barH}px` }}
                      className={cn("w-1.5 rounded-xs transition-colors duration-75", barColor)}
                    />
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              {!camLive && (
                <Button
                  size="sm"
                  variant="amber"
                  data-testid="prompter-enable-cam-btn"
                  onClick={() => initCamera(facingMode)}
                  className="px-2.5 text-xs font-bold"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Enable Cam
                </Button>
              )}
              {batchQueue.length > 1 && (
                <span className="hidden rounded-full border border-sky-400/40 bg-sky-400/15 px-2.5 py-1 font-mono-tabular text-[11px] font-bold text-sky-300 sm:inline">
                  {batchIdx + 1}/{batchQueue.length}
                </span>
              )}
              <Button
                size="sm"
                variant="outline"
                data-testid="prompter-tune-btn"
                onClick={() => setTuneOpen((t) => !t)}
                aria-label="Tune pace and text size"
                className="border-white/25 bg-zinc-950/90 px-2.5 text-xs text-white hover:bg-zinc-900"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Tune
              </Button>
              <Button
                size="sm"
                variant="outline"
                data-testid="prompter-exit-btn"
                disabled={Boolean(pending) || saving}
                onClick={() => {
                  stopStream();
                  onClose();
                }}
                className="border-white/25 bg-zinc-950/90 px-2.5 text-xs text-white hover:bg-zinc-900"
              >
                <X className="h-3.5 w-3.5" />
                Exit
              </Button>
            </div>
          )}
        </div>

        {/* Camera-denied honest guidance banner */}
        {!camLive && (
          <div className="mx-auto mb-2 w-full max-w-4xl rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-center text-xs font-medium text-amber-200">
            Use Scroll to rehearse, or enable camera and microphone to record.
          </div>
        )}

        {/* Opaque dark scrim glass with generous padding & readable Beat 2 look-ahead */}
        <div className="relative mx-auto w-full max-w-4xl overflow-hidden rounded-2xl border border-white/15 bg-zinc-950/95 shadow-2xl">
          <div
            ref={scrollPaneRef}
            data-testid="prompter-scroll-pane"
            className={cn(
              "overflow-y-auto px-4 pb-36 pt-5",
              camLive ? "max-h-[30vh]" : "max-h-[60vh]"
            )}
          >
            <div
              className={cn("flex flex-col gap-4 font-bold tracking-tight", mirrored && "-scale-x-100")}
              style={{ fontSize: `${fontSize}px`, lineHeight: 1.22 }}
            >
              {beatsToRender.map((b, idx) =>
                b.isSlate ? (
                  <div
                    key={idx}
                    className="rounded-lg border border-dashed border-sky-400/45 bg-sky-400/10 py-1.5 text-center text-xs font-bold uppercase tracking-widest text-sky-300"
                  >
                    {b.spoken}
                  </div>
                ) : (() => {
                  const spokenClean = b.spoken
                    .replace(/\[[^\]]*\]/g, "")
                    .replace(/^[\s.,;:!?•-]+$/, "")
                    .trim();
                  return (
                    <div
                      key={idx}
                      className={cn(
                        "relative flex flex-col gap-1 rounded-xl px-6 py-2",
                        idx === 0 && "bg-emerald-500/10",
                        idx > 0 && "opacity-90"
                      )}
                    >
                      {idx === 0 && (
                        <>
                          <span aria-hidden="true" className="absolute left-1.5 top-1/2 -translate-y-1/2 text-sm text-emerald-400">▶</span>
                          <span aria-hidden="true" className="absolute right-1.5 top-1/2 -translate-y-1/2 text-sm text-emerald-400">◀</span>
                        </>
                      )}
                      {b.cue && (
                        <div className="text-[13.5px] font-semibold uppercase tracking-wider text-amber-300">
                          {b.cue.replace(/\s+ON\s+FRAME\s+0\.0S\b/i, " ON FRAME 1")}
                        </div>
                      )}
                      {spokenClean && (
                        <div className={idx === 0 ? "text-white" : "text-zinc-200"}>
                          {spokenClean}
                        </div>
                      )}
                    </div>
                  );
                })()
              )}
            </div>
          </div>
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-5 bg-gradient-to-b from-zinc-950 to-transparent" />
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-7 bg-gradient-to-t from-zinc-950 to-transparent" />
        </div>
      </div>

      {/* BOTTOM THUMB CLUSTER */}
      <div className="relative z-10 flex flex-col items-center gap-2.5 bg-gradient-to-t from-black via-black/92 to-transparent px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-5">
        {!recording && (
          <>
            <div className="rounded-full border border-white/15 bg-zinc-950/90 px-3.5 py-1 text-center text-xs font-medium text-zinc-200">
              {inferPropCue(item)}
            </div>

            {spokenHooks.length > 0 && (
              <div
                className="flex w-full max-w-3xl flex-wrap items-center justify-center gap-1.5"
                data-testid="prompter-hook-rail"
              >
                <span className="mr-1 text-[11px] font-semibold text-zinc-400">Spoken opener:</span>
                {spokenHooks.map((_, i) => {
                  const key = String(i) as "0" | "1" | "2";
                  const active = hookMode === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setHookMode(key);
                        if (scrollPaneRef.current) scrollPaneRef.current.scrollTop = 0;
                      }}
                      className={cn(
                        "inline-flex h-11 min-w-11 items-center justify-center rounded-full border font-mono-tabular text-xs font-bold transition-all active:scale-95",
                        active
                          ? "border-emerald-400 bg-emerald-400 text-zinc-950"
                          : "border-white/25 bg-zinc-950/90 text-white hover:bg-zinc-900"
                      )}
                    >
                      0{i + 1}
                    </button>
                  );
                })}
                {spokenHooks.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setHookMode("all");
                      if (scrollPaneRef.current) scrollPaneRef.current.scrollTop = 0;
                    }}
                    className={cn(
                      "inline-flex h-11 items-center gap-1 rounded-full border px-3.5 text-xs font-bold transition-all active:scale-95",
                      hookMode === "all"
                        ? "border-amber-400 bg-amber-400 text-zinc-950"
                        : "border-amber-400/55 bg-zinc-950/90 text-amber-300 hover:bg-amber-400/15"
                    )}
                  >
                    <Zap className="h-3.5 w-3.5" />
                    All <span className="font-mono-tabular">3</span>
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {tuneOpen && !recording && (
          <div className="grid w-full max-w-xl grid-cols-2 gap-2 rounded-2xl border border-white/20 bg-zinc-950/95 p-3">
            <div className="col-span-2 flex items-center gap-3 px-1">
              <span className="w-10 text-xs font-semibold text-zinc-300">Pace</span>
              <Slider min={90} max={220} step={5} value={[wpm]} onValueChange={([v]) => setWpm(v)} className="flex-1" />
              <span className="w-16 text-right text-xs font-semibold text-white" data-testid="prompter-wpm-readout">
                <span className="font-mono-tabular font-bold">{wpm}</span> WPM
              </span>
            </div>
            <div className="col-span-2 flex items-center gap-3 px-1">
              <span className="w-10 text-xs font-semibold text-zinc-300">Size</span>
              <Slider min={28} max={72} step={2} value={[fontSize]} onValueChange={([v]) => setFontSize(v)} className="flex-1" />
              <span className="w-16 text-right text-xs font-semibold text-white">
                <span className="font-mono-tabular font-bold">{fontSize}</span>px
              </span>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setMirrored((m) => !m)}
              className="border-white/20 bg-zinc-900 text-white"
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" />
              {mirrored ? "Unmirror" : "Mirror"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                const next = facingMode === "user" ? "environment" : "user";
                setFacingMode(next);
                initCamera(next);
              }}
              className="border-white/20 bg-zinc-900 text-white"
            >
              <SwitchCamera className="h-3.5 w-3.5" />
              Flip Cam
            </Button>
          </div>
        )}

        <div className="flex items-center gap-5">
          {recording ? (
            <Button
              size="sm"
              variant="outline"
              data-testid="prompter-discard-btn"
              onClick={discardRec}
              className="border-white/25 bg-zinc-950/90 text-zinc-200 hover:bg-zinc-900"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Discard
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              data-testid="prompter-rewind-btn"
              onClick={() => {
                if (scrollPaneRef.current) scrollPaneRef.current.scrollTop = 0;
              }}
              className="border-white/20 bg-zinc-950/90 text-white hover:bg-zinc-900"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Top
            </Button>
          )}

          <button
            type="button"
            data-testid="prompter-record-btn"
            aria-label={recording ? "Stop recording" : camLive ? "Start recording" : "Camera off — tap to enable"}
            onClick={() => (recording ? stopRec() : startRec())}
            className={cn(
              "flex h-[72px] w-[72px] items-center justify-center rounded-full border-[3.5px] p-1.5 transition-transform active:scale-95",
              camLive ? "border-white bg-black/40" : "border-white/35 bg-black/40"
            )}
          >
            {recording ? (
              <span className="h-6 w-6 rounded-md bg-red-500" />
            ) : camLive ? (
              <span className="h-full w-full rounded-full bg-red-500" />
            ) : (
              <span className="flex h-full w-full flex-col items-center justify-center gap-0.5 rounded-full border border-white/30 bg-zinc-800/70 text-zinc-300">
                <CameraOff className="h-4 w-4" />
                <span className="text-[9px] font-bold tracking-wider">Cam Off</span>
              </span>
            )}
          </button>

          <Button
            size="sm"
            variant="outline"
            data-testid="prompter-play-btn"
            onClick={() => setScrolling((s) => !s)}
            className="border-white/20 bg-zinc-950/90 text-white hover:bg-zinc-900"
          >
            {scrolling ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {scrolling ? "Pause" : "Scroll"}
          </Button>
        </div>
      </div>

      {pending && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4">
          <section role="dialog" aria-label="Unsaved take" className="max-w-md space-y-4 rounded-xl bg-zinc-950 p-4 text-white">
            <h3>{saving ? "Saving take..." : "Take still in this tab"}</h3>
            <video controls playsInline src={pending.url} className="max-h-[45vh] w-full" />
            <div className="flex flex-wrap items-center gap-3">
              <a href={pending.url} download="take.webm" className="underline">Download WebM</a>
              <Button disabled={saving} onClick={() => void uploadTake(pending)}>Retry save</Button>
              <Button disabled={saving} variant="outline" onClick={() => {
                if (window.confirm("Discard this unsaved recording?")) setPending(null);
              }}>Discard</Button>
            </div>
          </section>
        </div>
      )}

      {reviewUrl && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md space-y-3 rounded-2xl border border-zinc-800 bg-zinc-950 p-4">
            <h3 className="text-base font-bold text-white">Review Take</h3>
            <video src={reviewUrl} controls playsInline className="max-h-[45vh] w-full rounded-xl bg-black" />
            <p className="text-xs text-zinc-400">{reviewMeta}</p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setReviewUrl(null)} className="border-zinc-700 text-white">
                Retake
              </Button>
              <Button
                variant="emerald"
                onClick={() => {
                  setReviewUrl(null);
                  if (batchQueue.length > 0 && batchIdx + 1 < batchQueue.length) {
                    onNextBatch();
                  } else {
                    stopStream();
                    onClose();
                    toast.success("Take kept & ready for edit");
                  }
                }}
              >
                {batchQueue.length > 0 && batchIdx + 1 < batchQueue.length
                  ? `Keep & Clip ${batchIdx + 2}/${batchQueue.length} →`
                  : "Keep Take"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
