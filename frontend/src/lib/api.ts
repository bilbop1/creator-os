import type { DashboardPayload, ShootItem, SoloConfig } from "./types";

const OFFLINE_QUEUE_KEY = "creatoros_offline_draft_queue_v2";
const CACHE_KEY = "creatoros_solo_dashboard_cache_v2";

export interface OfflineDraftPatch {
  itemId: string;
  creatorId: string;
  payload: Record<string, unknown>;
  savedAt: string;
}

export async function apiRequest<T = unknown>(
  url: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const init: RequestInit = { method: options.method || "GET" };
  if (options.body instanceof FormData) {
    init.body = options.body;
  } else if (options.body !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(options.body);
  }
  const resp = await fetch(url, init);
  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({ detail: `HTTP ${resp.status}` }));
    throw new Error(errBody.detail || `Request failed (${resp.status})`);
  }
  return resp.json() as Promise<T>;
}

export function readOfflineQueue(): Record<string, OfflineDraftPatch> {
  try {
    return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || "{}");
  } catch {
    return {};
  }
}

export function writeOfflineQueue(q: Record<string, OfflineDraftPatch>): void {
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(q));
  } catch {
    // ignore storage quota
  }
}

export function enqueueOfflineDraft(itemId: string, creatorId: string, payload: Record<string, unknown>): void {
  const q = readOfflineQueue();
  q[itemId] = { itemId, creatorId, payload, savedAt: new Date().toISOString() };
  writeOfflineQueue(q);
}

export function applyQueuedDraftToItem(item: ShootItem): ShootItem {
  const q = readOfflineQueue();
  const entry = q[item.id];
  if (!entry) return item;
  return { ...item, ...(entry.payload as Partial<ShootItem>), _offlineQueued: true };
}

export async function flushOfflineQueue(): Promise<number> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return 0;
  const q = readOfflineQueue();
  const keys = Object.keys(q);
  if (!keys.length) return 0;
  let flushed = 0;
  for (const id of keys) {
    try {
      await apiRequest(`/api/items/${encodeURIComponent(id)}`, { method: "PATCH", body: q[id].payload });
      delete q[id];
      flushed += 1;
    } catch {
      // keep queued
    }
  }
  writeOfflineQueue(q);
  return flushed;
}

export function cacheDashboard(dash: DashboardPayload): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(dash));
  } catch {
    // ignore
  }
}

export function loadCachedDashboard(): DashboardPayload | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as DashboardPayload) : null;
  } catch {
    return null;
  }
}

export async function fetchSoloConfig(): Promise<SoloConfig> {
  try {
    return await apiRequest<SoloConfig>("/api/config");
  } catch {
    return {
      solo_mode: true, creator_id:"solo", display_name:"Studio", handle:"Solo", timezone:"local", daily_target:1, weekly_target:5,
    };
  }
}
