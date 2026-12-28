import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  ExternalLink,
  Lock,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  Utensils,
  Video,
} from "lucide-react";
import { Toaster, toast } from "sonner";
import { BriefDrawer } from "@/components/BriefDrawer";
import { NewBriefDialog } from "@/components/NewBriefDialog";
import { CompactPendingCard, PipelineStrip, ShootCard } from "@/components/ShootCard";
import { TeleprompterOverlay } from "@/components/TeleprompterOverlay";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  apiRequest,
  applyQueuedDraftToItem,
  cacheDashboard,
  fetchSoloConfig,
  flushOfflineQueue,
  loadCachedDashboard,
} from "@/lib/api";
import type { DashboardPayload, ShootItem, SoloConfig } from "@/lib/types";
import {
  cn,
  formatElapsedSince,
  formatSubmittedStampLocal,
  formatSyncTimeLocal,
} from "@/lib/utils";

type LaneKey = "SHOOT_NOW" | "APPLIED_WAITING" | "SETUP_NEEDED";

export default function App() {
  const [config, setConfig] = React.useState<SoloConfig | null>(null);
  const [dashboard, setDashboard] = React.useState<DashboardPayload | null>(null);
  const [lane, setLane] = React.useState<LaneKey>("SHOOT_NOW");
  const [theme, setTheme] = React.useState<"dark" | "light">(() =>
    (localStorage.getItem("creatoros_theme") as "dark" | "light") || "dark"
  );
  const [syncing, setSyncing] = React.useState(false);
  const [nowMs, setNowMs] = React.useState(() => Date.now());
  const [activeItem, setActiveItem] = React.useState<ShootItem | null>(null);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [prompterItem, setPrompterItem] = React.useState<ShootItem | null>(null);
  const [batchQueue, setBatchQueue] = React.useState<ShootItem[]>([]);
  const [batchIdx, setBatchIdx] = React.useState(0);
  const [newBriefOpen, setNewBriefOpen] = React.useState(false);

  React.useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", theme);
    root.classList.toggle("dark", theme === "dark");
    localStorage.setItem("creatoros_theme", theme);
  }, [theme]);

  React.useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const creatorId = "solo";
  const [day, setDay] = React.useState("");
  const revision = React.useRef(0);

  const loadDashboard = React.useCallback(
    async (cid: string = creatorId) => {
      const current = ++revision.current;
      try {
        const data = await apiRequest<DashboardPayload>(
          `/api/dashboard?day=${day}`
        );
        if (current !== revision.current) return;
        const patched: DashboardPayload = {
          ...data,
          items: (data.items || []).map(applyQueuedDraftToItem),
        };
        setDashboard(patched);
        cacheDashboard(patched);
      } catch {
        const cached = loadCachedDashboard();
        if (current !== revision.current) return;
        if (cached && (!day || cached.selected_date === day)) {
          setDashboard({
            ...cached,
            items: (cached.items || []).map(applyQueuedDraftToItem),
          });
        }
      }
    },
    [day]
  );

  React.useEffect(() => {
    let mounted = true;
    (async () => {
      const cfg = await fetchSoloConfig();
      if (!mounted) return;
      setConfig(cfg);
      await flushOfflineQueue().catch(() => {});
      await loadDashboard(cfg.creator_id);
    })();
    const onOnline = async () => {
      const n = await flushOfflineQueue();
      if (n > 0) {
        toast.success(`Synced ${n} offline draft${n === 1 ? "" : "s"}`);
        loadDashboard();
      }
    };
    window.addEventListener("online", onOnline);
    return () => {
      mounted = false;
      window.removeEventListener("online", onOnline);
    };
  }, [loadDashboard]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await apiRequest<{ items_synced: number }>(
        `/api/sync`,
        { method: "POST" }
      );
      await loadDashboard(creatorId);
      setNowMs(Date.now());
      toast.success(`Synced ${res.items_synced} verified items`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  };

  const handleApproveItem = async (itemId: string) => {
    await apiRequest(`/api/items/${encodeURIComponent(itemId)}/approve`, { method: "POST" });
    await loadDashboard(creatorId);
    setDrawerOpen(false);
    toast.success("Marked approved — moved into Shoot Now", {
      action: {
        label: "Undo",
        onClick: async () => {
          await apiRequest(`/api/items/${encodeURIComponent(itemId)}`, {
            method: "PATCH",
            body: { state: "APPLIED_WAITING" },
          }).catch(() => {});
          await loadDashboard(creatorId);
        },
      },
    });
  };

  const handleCompleteSetup = async (ids: string[]) => {
    for (const id of ids) {
      await apiRequest(`/api/items/${encodeURIComponent(id)}/complete-setup`, { method: "POST" }).catch(() => {});
    }
    await loadDashboard(creatorId);
    setDrawerOpen(false);
    setLane("SHOOT_NOW");
    toast.success("Setup unlocked — moved into Shoot Now");
  };

  const startBatch = (items: ShootItem[]) => {
    if (!items.length) return;
    setBatchQueue(items);
    setBatchIdx(0);
    setPrompterItem(items[0]);
  };

  const items = dashboard?.items || [];
  const shootNow = items.filter((i) => i.truth_bucket === "SHOOT_NOW");
  const shootDesk = shootNow.filter((i) => i.shoot_location !== "ON_LOCATION");
  const shootLocation = shootNow.filter((i) => i.shoot_location === "ON_LOCATION");
  const appliedItems = items.filter((i) => i.truth_bucket === "APPLIED_WAITING");
  const setupItems = items.filter((i) => i.truth_bucket === "SETUP_NEEDED");


  const deskReadSec = Math.round(shootDesk.reduce((a, b) => a + (b.estimated_spoken_sec || 10), 0));
  const locationReadSec = Math.round(shootLocation.reduce((a, b) => a + (b.estimated_spoken_sec || 9), 0));
  const sprint = {
    clips_done: items.filter(i => i.takes.length).length,
    takes_total: items.reduce((sum, i) => sum + i.takes.length, 0),
    staged_total: items.filter(i => i.state === "STAGED" || i.state === "DONE").length,
    clips_posted: items.filter(i => i.state === "DONE").length
  };
  const syncShort = formatSyncTimeLocal(dashboard?.last_sync_at);

  const todayInfo = dashboard?.calendar_days?.find((d) => d.is_today);
  const todayLabel = todayInfo ? `${todayInfo.month_short} ${todayInfo.day_num}` : "Today";

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <Toaster
        position="top-center"
        theme={theme}
        richColors
        toastOptions={{ className: "z-[140]" }}
      />

      <div className="mx-auto flex w-full max-w-[1380px] flex-col gap-3 px-3.5 pb-12 pt-[max(0.65rem,env(safe-area-inset-top))] md:gap-3.5 md:px-6 md:pt-5">
        <header className="flex flex-col gap-0.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 ring-1 ring-emerald-500/35">
                <Video className="h-4.5 w-4.5 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <h1 className="text-[15px] font-extrabold tracking-tight text-foreground">
                  CreatorOS
                </h1>
                <span className="text-xs font-semibold text-muted-foreground whitespace-nowrap">
                  {config?.display_name || "Studio"}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setNewBriefOpen(true)}
                aria-label="New Clip"
                title="Add a new clip to your solo queue"
                data-testid="new-brief-btn"
                className="min-h-11 h-11 px-2 text-xs sm:px-3"
              >
                <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                <span className="sm:hidden">Clip</span>
                <span className="hidden sm:inline">New Clip</span>
              </Button>
              <Button
                variant="outline"
                size="icon"
                onClick={handleSync}
                disabled={syncing}
                aria-label="Sync feed"
                title="Sync production feed"
                data-testid="sync-feed-btn"
                className="h-11 w-10 sm:w-11"
              >
                <RefreshCw className={cn("h-4 w-4", syncing && "animate-spin")} />
              </Button>
              <Button
                variant="outline"
                size="icon"
                onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
                aria-label="Toggle color theme"
                title="Toggle dark/light mode"
                data-testid="theme-toggle"
                className="h-11 w-10 sm:w-11"
              >
                {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </Button>
            </div>
          </div>

          <p className="pl-[44px] -mt-1 text-[11px] text-muted-foreground">
            {todayLabel} · Synced <span className="font-mono-tabular">{syncShort}</span>
          </p>
        </header>
        <section className="mb-5 space-y-3" aria-label="Shoot planner">
          <label className="text-sm font-bold">Shoot date <input className="rounded-xl border bg-background p-2" type="date" value={day || dashboard?.today_date || ""} onChange={e=>setDay(e.target.value)} /></label>
          <div className="grid grid-cols-7 gap-1">{dashboard?.calendar_days.map(d =>
            <button key={d.date} onClick={()=>setDay(d.date)} aria-pressed={dashboard.selected_date===d.date}
              className={cn("rounded-xl border py-3 text-xs", dashboard.selected_date===d.date && "bg-emerald-400 text-black")}>
              {d.weekday}<br/><strong>{d.day_num}</strong><br/>{d.total_count} {d.total_count===1?"clip":"clips"}
            </button>)}</div>
        </section>

        {/* RADIX TABS: Compact Left-Aligned Segmented Control on Desktop, Full-Width on Mobile */}
        <TabsPrimitive.Root
          value={lane}
          onValueChange={(v) => setLane(v as LaneKey)}
          className="flex flex-col gap-3"
        >
          <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
            <TabsPrimitive.List
              aria-label="Production lanes"
              className="grid w-full grid-cols-3 gap-1.5 rounded-2xl border border-border bg-muted/55 p-1 md:inline-grid md:w-auto"
            >
              {(
                [
                  {
                    key: "SHOOT_NOW" as const,
                    count: shootNow.length,
                    label: "Shoot Now",
                    dot: "bg-emerald-500",
                    activeText: "text-emerald-700 dark:text-emerald-300",
                    activeRing: "ring-emerald-500/40",
                    testId: "truth-pill-shoot",
                  },
                  {
                    key: "APPLIED_WAITING" as const,
                    count: appliedItems.length,
                    label: "Applied",
                    dot: "bg-amber-500",
                    activeText: "text-amber-800 dark:text-amber-300",
                    activeRing: "ring-amber-500/40",
                    testId: "truth-pill-applied",
                  },
                  {
                    key: "SETUP_NEEDED" as const,
                    count: setupItems.length,
                    label: "Setup",
                    dot: "bg-indigo-500",
                    activeText: "text-indigo-700 dark:text-indigo-300",
                    activeRing: "ring-indigo-500/40",
                    testId: "truth-pill-setup",
                  },
                ]
              ).map((t) => {
                const isActive = lane === t.key;
                return (
                  <TabsPrimitive.Trigger
                    key={t.key}
                    value={t.key}
                    data-testid={t.testId}
                    className={cn(
                      "relative flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-center transition-colors outline-none cursor-pointer md:px-4",
                      isActive ? t.activeText : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="truth-lane-pill"
                        transition={{ type: "spring", stiffness: 460, damping: 34 }}
                        className={cn("absolute inset-0 rounded-xl bg-card shadow-xs ring-1", t.activeRing)}
                      />
                    )}
                    <span className={cn("relative z-10 h-2 w-2 rounded-full", t.dot)} />
                    <span className="relative z-10 font-mono-tabular text-sm font-extrabold leading-none">
                      {t.count}
                    </span>
                    <span className="relative z-10 text-xs font-bold whitespace-nowrap">{t.label}</span>
                  </TabsPrimitive.Trigger>
                );
              })}
            </TabsPrimitive.List>

            {/* Clean 4-stage pipeline strip (zero duplicate sync timestamp!) */}
            {lane === "SHOOT_NOW" && (
              <PipelineStrip
                totalOwned={shootNow.length}
                filmed={sprint?.clips_done || 0}
                takes={sprint?.takes_total || 0}
                staged={sprint?.staged_total || 0}
                posted={sprint?.clips_posted || 0}
                className="hidden md:flex"
              />
            )}
          </div>

          {/* LANE 1: SHOOT NOW */}
          <TabsPrimitive.Content value="SHOOT_NOW" data-testid="day-docket" className="space-y-3.5 outline-none">

            {/* Mobile 2x2 Pipeline Strip (zero 3+1 orphan wrap!) */}
            <PipelineStrip
              totalOwned={shootNow.length}
              filmed={sprint?.clips_done || 0}
              takes={sprint?.takes_total || 0}
              staged={sprint?.staged_total || 0}
              posted={sprint?.clips_posted || 0}
              className="md:hidden"
            />

            {!shootNow.length && <Button variant="emerald" onClick={()=>setNewBriefOpen(true)}>Plan a shoot</Button>}
            {shootNow.filter(i => i.takes.length).map(i =>
              <label key={i.id} className="flex items-center gap-3 text-sm">{i.title}
                <select className="rounded-lg border bg-background p-2" value={i.state}
                  onChange={async e => {
                    try {
                      await apiRequest("/api/items/"+encodeURIComponent(i.id),{method:"PATCH",body:{state:e.target.value}});
                      await loadDashboard();
                    } catch { toast.error("Could not save clip status"); }
                  }}>
                  <option value="SHOOT_NOW">Filmed</option><option value="STAGED">Edited</option>
                  <option value="DONE">Posted elsewhere</option>
                </select>
              </label>)}
            {items.flatMap(i=>i.takes.map((t,index)=><a className="block underline" key={t.id} href={t.media_url} download>{i.title} / Save take {index+1}</a>))}
            {/* BATCH 1: AT DESK — Full item title NEVER truncates! */}
            {shootDesk.length > 0 && (
              <section className="space-y-2.5" data-testid="lane-shoot-desk">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="emerald" className="shrink-0">
                      <Monitor className="h-3 w-3" />
                      Desk · {shootDesk.length}
                    </Badge>
                    <h2 className="text-sm font-bold tracking-tight text-foreground">
                      Desk setup
                    </h2>
                  </div>
                  <Button
                    variant="emerald"
                    size="sm"
                    data-testid="batch-desk-btn"
                    onClick={() => startBatch(shootDesk)}
                    className="min-h-10 h-10 w-full px-3.5 text-xs sm:w-auto"
                  >
                    <span>
                      Film all (<span className="font-mono-tabular">{deskReadSec}s</span>)
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  {shootDesk.map((it, idx) => (
                    <ShootCard
                      key={it.id}
                      item={it}
                      clipIdx={idx}
                      isDesk={true}
                      isHero={idx === 0}
                      onOpenBrief={(x) => {
                        setActiveItem(x);
                        setDrawerOpen(true);
                      }}
                      onQuickFilm={(x) => {
                        setBatchQueue([]);
                        setBatchIdx(0);
                        setPrompterItem(x);
                      }}
                    />
                  ))}
                </div>
              </section>
            )}

            {shootLocation.length > 0 && (
              <section className="space-y-2.5 pt-1" data-testid="lane-shoot-location">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="cyan" className="shrink-0">
                      <Utensils className="h-3 w-3" />
                      Location · {shootLocation.length}
                    </Badge>
                    <h2 className="text-sm font-bold tracking-tight text-foreground">
                      On location
                    </h2>
                  </div>
                  <Button
                    variant="cyan"
                    size="sm"
                    data-testid="batch-location-btn"
                    onClick={() => startBatch(shootLocation)}
                    className="min-h-10 h-10 w-full px-3.5 text-xs sm:w-auto"
                  >
                    <span>
                      Film all (<span className="font-mono-tabular">{locationReadSec}s</span>)
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  {shootLocation.map((it, idx) => (
                    <ShootCard
                      key={it.id}
                      item={it}
                      clipIdx={idx}
                      isDesk={false}
                      onOpenBrief={(x) => {
                        setActiveItem(x);
                        setDrawerOpen(true);
                      }}
                      onQuickFilm={(x) => {
                        setBatchQueue([]);
                        setBatchIdx(0);
                        setPrompterItem(x);
                      }}
                    />
                  ))}
                </div>
              </section>
            )}
          </TabsPrimitive.Content>

        {(["APPLIED_WAITING","SETUP_NEEDED"] as const).map(key =>
            <TabsPrimitive.Content key={key} value={key} className="space-y-3">
              {(key==="APPLIED_WAITING"?appliedItems:setupItems).map(it=>
                <CompactPendingCard key={it.id} item={it} tone="amber"
                 onOpenBrief={x=>{setActiveItem(x);setDrawerOpen(true)}}/>)}
              {!items.some(i=>i.truth_bucket===key) && <p>No pending briefs for this day.</p>}
            </TabsPrimitive.Content>)}
          </TabsPrimitive.Root>
      </div>


      <BriefDrawer
        item={activeItem}
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        onUpdated={() => loadDashboard(creatorId)}
        onLaunchPrompter={(it) => {
          setDrawerOpen(false);
          setBatchQueue([]);
          setBatchIdx(0);
          setPrompterItem(it);
        }}
        onApproveItem={handleApproveItem}
        onCompleteSetup={(id) => handleCompleteSetup([id])}
      />

      <TeleprompterOverlay
        item={prompterItem}
        batchQueue={batchQueue}
        batchIdx={batchIdx}
        open={Boolean(prompterItem)}
        onClose={() => {
          setPrompterItem(null);
          setBatchQueue([]);
          setBatchIdx(0);
        }}
        onNextBatch={() => {
          const next = batchIdx + 1;
          if (next < batchQueue.length) {
            setBatchIdx(next);
            setPrompterItem(batchQueue[next]);
          }
        }}
        onTakeUploaded={() => loadDashboard(creatorId)}
      />

      <NewBriefDialog
        creatorId={creatorId}
        defaultDate={day || dashboard?.today_date || ""}
        open={newBriefOpen}
        onOpenChange={setNewBriefOpen}
        onCreated={() => loadDashboard(creatorId)}
      />
    </div>
  );
}
