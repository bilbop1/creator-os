import * as React from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Hash,
  Lock,
  Mic,
  Plus,
  Save,
  Trash2,
  Type,
  Video,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Slider } from "@/components/ui/slider";
import { apiRequest, enqueueOfflineDraft } from "@/lib/api";
import type { ScriptBeat, ShootItem } from "@/lib/types";
import {
  cn,
  estimateSpokenSeconds,
  formatElapsedSince,
  formatSubmittedStampLocal,
} from "@/lib/utils";

interface BriefDrawerProps {
  item: ShootItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated: () => Promise<void>;
  onLaunchPrompter: (item: ShootItem) => void;
  onApproveItem: (itemId: string) => Promise<void>;
  onCompleteSetup: (itemId: string) => Promise<void>;
}

export function BriefDrawer({
  item,
  open,
  onOpenChange,
  onUpdated,
  onLaunchPrompter,
  onApproveItem,
  onCompleteSetup,
}: BriefDrawerProps) {
  const [hookText, setHookText] = React.useState("");
  const [captionText, setCaptionText] = React.useState("");
  const [beats, setBeats] = React.useState<ScriptBeat[]>([]);
  const [wpm, setWpm] = React.useState(145);
  const [saving, setSaving] = React.useState(false);
  const [offlineQueued, setOfflineQueued] = React.useState(false);
  const [copiedField, setCopiedField] = React.useState<"overlay" | "caption" | null>(null);

  React.useEffect(() => {
    if (!item) return;
    setHookText(item.hook || "");
    setCaptionText(item.caption_and_tags || "");
    setBeats(
      item.beats?.length
        ? item.beats.map((b) => ({ ...b }))
        : [{ beat: 1, window_sec: "0-8s", cue: "Direct to lens", spoken: item.script_text || "" }]
    );
    setWpm(item.wpm || 145);
    setOfflineQueued(Boolean(item._offlineQueued));
  }, [item]);

  if (!item) return null;

  const isApplied = item.truth_bucket === "APPLIED_WAITING";
  const isSetup = item.truth_bucket === "SETUP_NEEDED";
  const isLocked = isApplied || isSetup;
  const spokenSec = estimateSpokenSeconds(beats, wpm);
  const underMin = spokenSec < 5.5;
  const hookRows = hookText.length > 44 ? 2 : 1;

  const copyText = (field: "overlay" | "caption", text: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedField(field);
    toast.success(field === "overlay" ? "Copied on-screen text" : "Copied post caption + tags", {
      description: text,
    });
    window.setTimeout(() => setCopiedField(null), 1600);
  };

  const handleSave = async (silent = false): Promise<ShootItem | null> => {
    setSaving(true);
    const cleanBeats = beats.map((b, idx) => ({ ...b, beat: idx + 1 }));
    const payload = {
      hook: hookText.trim(),
      caption_and_tags: captionText.trim(),
      beats: cleanBeats,
      script_text: cleanBeats.map((b) => b.spoken).join("\n\n"),
      wpm,
    };

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      enqueueOfflineDraft(item.id, item.creator_id, payload);
      setOfflineQueued(true);
      setSaving(false);
      if (!silent) toast.info("Offline — draft queued locally and will sync on reconnect");
      return { ...item, ...payload, _offlineQueued: true };
    }

    try {
      const res = await apiRequest<{ item: ShootItem }>(`/api/items/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        body: payload,
      });
      setOfflineQueued(false);
      await onUpdated();
      if (!silent) toast.success("Draft saved");
      return res.item;
    } catch (err) {
      enqueueOfflineDraft(item.id, item.creator_id, payload);
      setOfflineQueued(true);
      if (!silent) {
        toast.warning("Connection issue — draft queued locally", {
          description: err instanceof Error ? err.message : undefined,
        });
      }
      return { ...item, ...payload, _offlineQueued: true };
    } finally {
      setSaving(false);
    }
  };

  const handleLaunch = async () => {
    if (isLocked) return;
    toast.dismiss();
    const saved = await handleSave(true);
    onLaunchPrompter(saved || item);
  };

  return (
    <>
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent data-testid="editor-drawer">
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-border px-5 pb-3 pt-2">
            <div className="min-w-0">
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <Badge
                  variant={
                    isApplied
                      ? "amber"
                      : isSetup
                        ? "indigo"
                        : item.shoot_location === "ON_LOCATION"
                          ? "cyan"
                          : "emerald"
                  }
                >
                  {isApplied
                    ? `Application · ${formatSubmittedStampLocal(item.submitted_at) || "Pending"}`
                    : isSetup
                      ? `Setup needed`
                      : `${item.shoot_location === "ON_LOCATION" ? "Location" : "At desk"}`}
                </Badge>
                {!isLocked && (
                  <span
                    data-testid="spoken-duration-badge"
                    data-under-min={underMin ? "true" : "false"}
                    className={cn(
                      "text-xs font-semibold",
                      underMin ? "text-red-500" : "text-muted-foreground"
                    )}
                  >
                    <span className="font-mono-tabular">{spokenSec.toFixed(1)}s</span> read
                  </span>
                )}
              </div>
              <DrawerTitle className="text-base font-bold tracking-tight text-foreground sm:text-lg">
                {item.title}
              </DrawerTitle>
              <DrawerDescription className="sr-only">
                Edit on-screen text, post caption, and spoken teleprompter cues
              </DrawerDescription>
            </div>
            <Button
              variant="ghost"
              size="icon"
              data-testid="editor-close-btn"
              onClick={() => onOpenChange(false)}
              aria-label="Close drawer"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>

          {/* Scrollable body with subtle bottom fade */}
          <div className="relative flex-1 overflow-hidden">
            <div className="h-full max-h-[70dvh] space-y-5 overflow-y-auto px-5 py-4 pb-8">
              {offlineQueued && (
                <div
                  data-testid="offline-queue-banner"
                  className="rounded-xl border border-amber-500/40 bg-amber-500/12 px-3.5 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300"
                >
                  Offline draft queued locally — will sync automatically when reconnected.
                </div>
              )}


              {isApplied && <Button onClick={()=>onApproveItem(item.id)}>Mark approved</Button>}
              {isSetup && <Button onClick={()=>onCompleteSetup(item.id)}>Mark ready</Button>}
              {/* SECTION 1: TWO SEPARATE WRAPPING FIELDS WITH OWN COPY BUTTONS */}
              <section className="space-y-3 rounded-2xl bg-muted/50 p-3.5 dark:bg-zinc-900/70">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="ed-native-hook-input"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground"
                    >
                      <Type className="h-3.5 w-3.5 text-emerald-500" />
                      On-screen text
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => copyText("overlay", hookText.trim())}
                      className="min-h-9 h-9 px-2.5 text-xs"
                    >
                      {copiedField === "overlay" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedField === "overlay" ? "Copied" : "Copy"}
                    </Button>
                  </div>
                  <textarea
                    id="ed-native-hook-input"
                    rows={hookRows}
                    value={hookText}
                    onChange={(e) => setHookText(e.target.value)}
                    data-testid="ed-native-hook-input"
                    className="w-full resize-none rounded-xl border border-input bg-card px-3 py-2 text-sm font-semibold leading-snug text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="ed-caption-input"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground"
                    >
                      <Hash className="h-3.5 w-3.5 text-sky-500" />
                      Post caption + tags
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => copyText("caption", captionText.trim())}
                      className="min-h-9 h-9 px-2.5 text-xs"
                    >
                      {copiedField === "caption" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedField === "caption" ? "Copied" : "Copy"}
                    </Button>
                  </div>
                  <textarea
                    id="ed-caption-input"
                    rows={2}
                    value={captionText}
                    onChange={(e) => setCaptionText(e.target.value)}
                    data-testid="ed-caption-input"
                    className="w-full resize-none rounded-xl border border-input bg-card px-3 py-2 text-xs leading-relaxed text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
              </section>

              {/* SECTION 2: SPOKEN BEATS (TELEPROMPTER) */}
              <section className="space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-foreground">
                  <Mic className="h-3.5 w-3.5 text-amber-500" />
                  Spoken beats (teleprompter)
                </div>

                {!isLocked && item.modular_hooks?.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-xs font-medium text-muted-foreground">Spoken opener options</span>
                    <div className="grid grid-cols-1 gap-1.5">
                      {item.modular_hooks.slice(0, 3).map((mh, i) => {
                        const active = beats[0]?.spoken?.trim().toLowerCase() === mh.trim().toLowerCase();
                        return (
                          <button
                            key={i}
                            type="button"
                            onClick={() => {
                              setBeats((prev) => prev.map((b, idx) => (idx === 0 ? { ...b, spoken: mh } : b)));
                            }}
                            className={cn(
                              "flex min-h-10 items-start gap-2.5 rounded-xl border px-3 py-1.5 text-left text-xs transition-colors",
                              active
                                ? "border-emerald-500/55 bg-emerald-500/10 text-foreground"
                                : "border-border bg-card text-muted-foreground hover:bg-accent/50"
                            )}
                          >
                            <span className="font-mono-tabular shrink-0 font-bold text-emerald-600 dark:text-emerald-400">
                              0{i + 1}
                            </span>
                            <span className="leading-snug">{mh}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {!isLocked && (
                  <div className="flex items-center gap-3 rounded-xl border border-border bg-card px-3.5 py-2">
                    <span className="text-xs font-semibold text-muted-foreground shrink-0">Pace</span>
                    <Slider
                      min={90}
                      max={220}
                      step={5}
                      value={[wpm]}
                      onValueChange={([v]) => setWpm(v)}
                      className="flex-1"
                      aria-label="Teleprompter WPM pace"
                    />
                    <span className="w-16 text-right text-xs font-semibold text-foreground">
                      <span className="font-mono-tabular font-bold">{wpm}</span> WPM
                    </span>
                  </div>
                )}

                <div className="space-y-2.5">
                  {beats.map((b, idx) => (
                    <div key={idx} className="space-y-2 rounded-xl border border-border bg-card p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                          Beat <span className="font-mono-tabular">{String(idx + 1).padStart(2, "0")}</span>
                          {b.window_sec ? (
                            <span className="text-muted-foreground">
                              {" · "}
                              <span className="font-mono-tabular">{b.window_sec}</span>
                            </span>
                          ) : null}
                        </span>
                        {!isLocked && beats.length > 1 && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-9 w-9 min-h-9 text-muted-foreground hover:text-destructive"
                            onClick={() => setBeats((prev) => prev.filter((_, i) => i !== idx))}
                            aria-label={`Delete beat ${idx + 1}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                      <input
                        type="text"
                        disabled={isLocked}
                        value={b.cue}
                        onChange={(e) =>
                          setBeats((prev) => prev.map((x, i) => (i === idx ? { ...x, cue: e.target.value } : x)))
                        }
                        placeholder="Camera / visual direction"
                        className="min-h-10 w-full rounded-lg border border-input bg-muted/40 px-3 text-xs font-semibold text-foreground disabled:opacity-70"
                      />
                      <textarea
                        rows={2}
                        disabled={isLocked}
                        data-testid={`beat-spoken-${idx}`}
                        value={b.spoken}
                        onChange={(e) =>
                          setBeats((prev) => prev.map((x, i) => (i === idx ? { ...x, spoken: e.target.value } : x)))
                        }
                        placeholder="Natural spoken cue..."
                        className="w-full resize-none rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground disabled:opacity-75"
                      />
                    </div>
                  ))}
                  {!isLocked && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setBeats((prev) => [
                          ...prev,
                          { beat: prev.length + 1, window_sec: "", cue: "Camera direction", spoken: "" },
                        ])
                      }
                      className="w-full"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add spoken beat
                    </Button>
                  )}
                </div>
              </section>

            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-card via-card/80 to-transparent"
            />
          </div>

          {/* Sticky Footer */}
          <div className="flex items-center gap-2.5 border-t border-border bg-card px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
            <Button
              variant="outline"
              onClick={() => handleSave(false)}
              disabled={saving}
              data-testid="save-draft-btn"
              className="flex-1"
            >
              <Save className="h-4 w-4" />
              {saving ? "Saving…" : "Save Draft"}
            </Button>
            <Button
              variant={isLocked ? "secondary" : "emerald"}
              disabled={isLocked}
              onClick={handleLaunch}
              data-testid="launch-prompter-btn"
              className="flex-[1.35]"
            >
              {isLocked ? (
                <>
                  <Lock className="h-4 w-4" />
                  {isApplied ? "Awaiting Approval" : "Finish Setup First"}
                </>
              ) : (
                <>
                  <Video className="h-4 w-4" />
                  Launch Prompter
                </>
              )}
            </Button>
          </div>
        </DrawerContent>
      </Drawer>

    </>
  );
}
