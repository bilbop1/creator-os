import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatSubmittedStampLocal(isoTs?: string | null): string {
  if (!isoTs) return "";
  const dt = new Date(isoTs);
  if (Number.isNaN(dt.getTime())) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).formatToParts(dt);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
    return `${get("month")} ${get("day")} · ${get("hour")}:${get("minute")} ${get("dayPeriod")}`;
  } catch {
    return "";
  }
}

export function formatSyncTimeLocal(isoTs?: string | null): string {
  const full = formatSubmittedStampLocal(isoTs);
  if (!full) return "Live";
  return full.replace(/^[A-Za-z]+\s+\d+\s*·\s*/, "");
}

export function formatElapsedSince(isoTs?: string | null, nowMs: number = Date.now()): string {
  if (!isoTs) return "Applied";
  const ts = new Date(isoTs).getTime();
  if (Number.isNaN(ts)) return "Applied";
  const elapsed = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (elapsed < 60) return "Applied just now";
  if (elapsed < 3600) return `Applied ${Math.floor(elapsed / 60)}m ago`;
  if (elapsed < 86400) {
    const h = Math.floor(elapsed / 3600);
    const m = Math.floor((elapsed % 3600) / 60);
    return m > 0 ? `Applied ${h}h ${String(m).padStart(2, "0")}m ago` : `Applied ${h}h ago`;
  }
  const d = Math.floor(elapsed / 86400);
  const remH = Math.floor((elapsed % 86400) / 3600);
  return remH > 0 ? `Applied ${d}d ${remH}h ago` : `Applied ${d}d ago`;
}

export function estimateSpokenSeconds(beats: { spoken: string }[], wpm: number): number {
  const safeWpm = Math.max(80, Math.min(260, wpm || 145));
  let words = 0;
  let silent = 0;
  for (const b of beats || []) {
    const txt = String(b.spoken || "").trim();
    if (!txt) continue;
    const ms = txt.match(/SILENT\s+(\d+(?:\.\d+)?)\s*-?\s*S/i);
    if (ms) {
      silent += Number(ms[1]);
      continue;
    }
    const clean = txt.replace(/\[[^\]]*\]/g, " ");
    const m = clean.match(/[A-Za-z0-9']+/g);
    if (m) words += m.length;
  }
  if (!words && !silent) return 0;
  return Math.round(((words / (safeWpm / 60)) + silent) * 10) / 10;
}

export function cleanCardTitle(title: string): string {
  return title.trim();
}

export function inferPropCue(item: { shoot_location: string }): string {
  return item.shoot_location === "ON_LOCATION" ? "Check your framing on location" : "Check framing and sound";
}
