export interface SoloConfig {
  solo_mode: boolean;
  creator_id: string;
  display_name: string;
  handle: string;
  timezone: string;
  daily_target: number;
  weekly_target: number;
}

export interface ScriptBeat {
  beat: number;
  window_sec: string;
  cue: string;
  spoken: string;
}

export interface TakeItem {
  id: string;
  item_id: string;
  media_url: string;
  duration_sec: number;
  status: string;
  created_at: string;
}

export interface ShootItem {
  id: string;
  creator_id: string;
  external_id: string;
  title: string;
  category: string;
  deadline_at: string;
  scheduled_date: string;
  state: string;
  remediation_status: string;
  remediation_reason: string;
  duration_min_sec: number;
  duration_max_sec: number;
  estimated_spoken_sec: number;
  wpm: number;
  /** ONLY the punchy native video on-screen hook line — NEVER stiff spoken scripts! */
  hook: string;
  /** Spoken opening variations for the teleprompter carousel */
  modular_hooks: string[];
  skim_brief: string[];
  /** Natural spoken cues & beats for the teleprompter — NEVER copied as captions! */
  beats: ScriptBeat[];
  script_text: string;
  shot_directions: string;
  /** Native post caption + hashtags ONLY */
  caption_and_tags: string;
  audio_note: string;
  promo_tags: string[];
  priority: number;
  truth_bucket: "SHOOT_NOW" | "APPLIED_WAITING" | "SETUP_NEEDED" | "MISSED" | "DONE";
  shoot_location: "AT_DESK" | "ON_LOCATION" | "PENDING" | string;
  submitted_at: string | null;
  unlock_step: string;
  action_url?: string;
  provenance_label: string;
  has_hard_deadline: boolean;
  can_film_now: boolean;
  urgency: "red" | "amber" | "green" | "waiting" | "setup";
  urgency_label: string;
  seconds_left: number;
  time_remaining_pct: number;
  countdown_label: string;
  takes: TakeItem[];
  _offlineQueued?: boolean;
}

export interface CalendarDay {
  date: string;
  weekday: string;
  month_short: string;
  day_num: number;
  is_today: boolean;
  is_past: boolean;
  total_count: number;
  completed_count: number;
  missed_count: number;
  health: string;
}

export interface DashboardPayload {
  creator: {
    id: string;
    slug: string;
    name: string;
    handles: string[];
    daily_target: number;
    weekly_target: number;
  };
  today_date: string;
  selected_date: string;
  cadence: {
    completed_today: number;
    daily_target: number;
    completed_week: number;
    weekly_target: number;
  };
  urgency_counts: { red: number; amber: number; green: number };
  truth_counts: {
    shoot_now: number;
    at_desk: number;
    on_location: number;
    applied_waiting: number;
    setup_needed: number;
    missed: number;
    done: number;
  };
  calendar_days: CalendarDay[];
  items: ShootItem[];
  last_sync_at: string | null;
}
