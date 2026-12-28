import * as React from "react";
import { motion } from "framer-motion";
import { ArrowRight, Check, ChevronRight, Copy, Lock, Mic, Type } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { ShootItem } from "@/lib/types";
import { cleanCardTitle, cn } from "@/lib/utils";

interface ShootCardProps {
  item: ShootItem;
  clipIdx: number;
  isDesk: boolean;
  isHero?: boolean;
  onOpenBrief: (item: ShootItem) => void;
  onQuickFilm: (item: ShootItem) => void;
}

export function ShootCard({ item, clipIdx, isDesk, isHero, onOpenBrief, onQuickFilm }: ShootCardProps) {
  const [copied, setCopied] = React.useState(false);
  const title = cleanCardTitle(item.title);
  const spokenPreview = item.beats?.[0]?.spoken || "";
  const onScreenText = item.hook;


  const handleCopyOverlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(onScreenText).catch(() => {});
    }
    setCopied(true);
    toast.success("Copied on-screen text", { description: onScreenText });
    window.setTimeout(() => setCopied(false), 1600);
  };

  const stripeColor = isDesk ? "bg-emerald-500" : "bg-sky-500";

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 420, damping: 32 }}
      className="h-full"
    >
      <Card
        data-testid={`item-card-${item.id}`}
        data-item-id={item.id}
        data-truth-bucket={item.truth_bucket}
        data-location={item.shoot_location}
        data-urgency={item.urgency}
        data-state={item.state}
        onClick={() => onOpenBrief(item)}
        className={cn(
          "group relative flex h-full cursor-pointer flex-col overflow-hidden border-border bg-card p-3.5 pl-4.5 transition-colors hover:border-foreground/20",
          isHero && "ring-1 ring-emerald-500/30"
        )}
      >
        <span aria-hidden="true" className={cn("absolute inset-y-3 left-0 w-[3px] rounded-r-full", stripeColor)} />

        {/* Top row: Clip ordinal + read duration */}
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Badge variant={item.urgency === "red" ? "red" : item.urgency === "amber" ? "amber" : "emerald"} data-testid={`item-countdown-${item.id}`}>
              Clip {clipIdx + 1} · {item.countdown_label}
            </Badge>
            {isHero && (
              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                Next up
              </span>
            )}
          </div>
          <span className="text-xs font-medium text-muted-foreground">
            <span className="font-mono-tabular">{item.estimated_spoken_sec}s</span>
          </span>
        </div>

        {/* Title */}
        <h3 className="mb-2 text-[15px] font-bold tracking-tight text-foreground text-balance">
          {title}
        </h3>

        {/* Native On-Screen Text */}
        <div className="mb-2 rounded-xl bg-muted/65 px-3 py-2 dark:bg-zinc-900/90">
          <div className="mb-0.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
              <Type className="h-3 w-3" />
              On-screen text
            </span>
            <button
              type="button"
              onClick={handleCopyOverlay}
              aria-label="Copy on-screen text"
              data-testid={`copy-caption-${item.id}`}
              className="inline-flex min-h-9 h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="text-[13.5px] font-semibold leading-snug text-foreground" data-testid={`native-hook-${item.id}`}>
            {onScreenText}
          </p>
        </div>

        {/* Spoken teleprompter cue preview */}
        {spokenPreview && (
          <div className="mb-2.5 flex items-start gap-1.5 text-xs leading-relaxed text-foreground/75 dark:text-muted-foreground">
            <Mic className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-70" />
            <p className="line-clamp-2">
              <span className="font-semibold text-foreground/85">Spoken:</span> {spokenPreview}
            </p>
          </div>
        )}

        {/* Footer */}
        <div className="mt-auto flex items-center justify-between gap-2 border-t border-border/55 pt-2">
          <span
            className={cn(
              "truncate text-xs font-semibold",
              isDesk ? "text-emerald-700 dark:text-emerald-400" : "text-sky-700 dark:text-sky-400"
            )}
          >
            {item.category}
          </span>
          <Button
            size="sm"
            variant={isDesk ? "emerald-soft" : "cyan-soft"}
            data-quick-film={item.id}
            data-testid={isHero ? "hero-film-now-btn" : `quick-film-${item.id}`}
            onClick={(e) => {
              e.stopPropagation();
              onQuickFilm(item);
            }}
            className="min-h-10 h-10 shrink-0 px-3.5 font-semibold"
          >
            Film
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </Card>
    </motion.div>
  );
}

interface CompactPendingCardProps {
  item: ShootItem;
  tone: "amber" | "indigo";
  onOpenBrief: (item: ShootItem) => void;
}

export function CompactPendingCard({ item, tone, onOpenBrief }: CompactPendingCardProps) {
  const title = cleanCardTitle(item.title);
  const stripe = tone === "amber" ? "bg-amber-500" : "bg-indigo-500";
  return (
    <Card
      data-testid={`item-card-${item.id}`}
      data-item-id={item.id}
      data-truth-bucket={item.truth_bucket}
      onClick={() => onOpenBrief(item)}
      className="relative flex cursor-pointer items-center justify-between gap-3 overflow-hidden border-border bg-card p-3.5 pl-4.5 transition-colors hover:bg-accent/45"
    >
      <span aria-hidden="true" className={cn("absolute inset-y-3 left-0 w-[3px] rounded-r-full", stripe)} />
      <div className="min-w-0 flex-1 space-y-1">
        <h4 className="text-[14.5px] font-bold leading-snug text-foreground text-balance">{title}</h4>
        <p className="text-xs leading-relaxed text-muted-foreground line-clamp-2">
          <span className="font-medium text-foreground/75">On-screen text:</span> {item.hook}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
        <Lock
          className={cn("h-3.5 w-3.5", tone === "amber" ? "text-amber-500/80" : "text-indigo-500/80")}
          aria-label={tone === "amber" ? "Locked until approved" : "Locked until setup complete"}
        />
        <ChevronRight className="h-4.5 w-4.5" />
      </div>
    </Card>
  );
}

export function PipelineStrip({
  totalOwned,
  filmed,
  takes,
  staged,
  posted,
  className,
}: {
  totalOwned: number;
  filmed: number;
  takes: number;
  staged: number;
  posted: number;
  className?: string;
}) {
  const steps = [
    { n: "Film", count: filmed },
    { n: "Takes", count: takes },
    { n: "Edit", count: staged },
    { n: "Posted", count: posted },
  ];
  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs sm:flex sm:flex-wrap sm:items-center sm:gap-x-4",
        className
      )}
    >
      {steps.map((s) => (
        <span key={s.n} className="inline-flex items-center gap-1.5 font-medium text-muted-foreground">
          <span
            className={cn(
              "h-2 w-2 shrink-0 rounded-full",
              s.count > 0 ? "bg-emerald-500" : "border border-muted-foreground/50 bg-transparent"
            )}
          />
          <span>{s.n}</span>
          <span className="font-mono-tabular font-semibold text-foreground">
            {s.count}{s.n === "Takes" ? "" : "/" + totalOwned}
          </span>
        </span>
      ))}
    </div>
  );
}
