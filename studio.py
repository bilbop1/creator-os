"""Local shoot desk with a single SQLite library."""
import json
import math
import re
import sqlite3
from contextlib import asynccontextmanager, contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

from fastapi import FastAPI, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from local_server import copy_video, local_only, serve

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"


def load_settings(path):
    defaults = {"display_name": "Studio", "daily_target": 1, "weekly_target": 5}
    try:
        raw = json.loads(path.read_text(encoding="utf8"))
    except (OSError, ValueError):
        return defaults
    if isinstance(raw, dict):
        for key, default in defaults.items():
            value = raw.get(key)
            if type(value) is type(default) and (value.strip() if isinstance(value, str) else value > 0):
                defaults[key] = value
    return defaults


SETTINGS = load_settings(ROOT / "settings.json")


@asynccontextmanager
async def lifespan(app):
    DATA.mkdir(exist_ok=True)
    with database() as db:
        db.executescript("""
            PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS items (
                id TEXT PRIMARY KEY, scheduled_date TEXT, state TEXT, deadline_at TEXT, body TEXT);
            CREATE TABLE IF NOT EXISTS takes (
                id TEXT PRIMARY KEY, item_id TEXT, duration_sec REAL, created_at TEXT);
        """)
    yield


app = FastAPI(title="CreatorOS", lifespan=lifespan)
local_only(app)
if (ROOT / "web").is_dir():
    app.mount("/static", StaticFiles(directory=ROOT / "web"), name="static")


def utc_now():
    return datetime.now(timezone.utc)


@contextmanager
def database():
    db = sqlite3.connect(DATA / "studio.sqlite")
    db.row_factory = sqlite3.Row
    try:
        with db:
            yield db
    finally:
        db.close()


def estimate_spoken_seconds(beats: list[dict[str, Any]], script_text: str, wpm: int) -> float:
    safe_wpm = max(80, min(260, int(wpm or 145)))
    words = 0
    silent_bonus = 0.0
    if beats:
        for b in beats:
            spoken = str(b.get("spoken") or "").strip()
            if not spoken:
                continue
            # Detect explicit silent hold beats like "[SILENT 2-SECOND VIEWER SEARCH HOLD]"
            m_silent = re.search(r"SILENT\s+(\d+(?:\.\d+)?)\s*-?\s*S", spoken, re.I)
            if m_silent:
                silent_bonus += float(m_silent.group(1))
                continue
            cleaned = re.sub(r"\[[^\]]*\]", " ", spoken)
            words += len(re.findall(r"[A-Za-z0-9']+", cleaned))
    else:
        cleaned = re.sub(r"\[[^\]]*\]", " ", script_text or "")
        words = len(re.findall(r"[A-Za-z0-9']+", cleaned))

    if words == 0 and silent_bonus == 0:
        return 0.0
    return round((words / (safe_wpm / 60.0)) + silent_bonus, 1)


def format_elapsed_since(iso_ts: str | None, now_utc: datetime) -> tuple[int | None, str]:
    if not iso_ts:
        return None, ""
    try:
        dt = datetime.fromisoformat(str(iso_ts).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
    except Exception:
        return None, ""
    elapsed = max(0, int((now_utc - dt).total_seconds()))
    dt_local = dt.astimezone()
    stamp = dt_local.strftime("%b %d · %I:%M %p").replace(" 0", " ")
    if elapsed < 60:
        ago = "just now"
    elif elapsed < 3600:
        ago = f"{elapsed // 60}m ago"
    elif elapsed < 86400:
        hrs = elapsed // 3600
        mins = (elapsed % 3600) // 60
        ago = f"{hrs}h {mins:02d}m ago" if mins > 0 else f"{hrs}h ago"
    else:
        days = elapsed // 86400
        rem_h = (elapsed % 86400) // 3600
        ago = f"{days}d {rem_h}h ago" if rem_h > 0 else f"{days}d ago"
    return elapsed, f"Applied {ago} · {stamp}"


def compute_urgency(item: dict[str, Any], now_utc: datetime) -> dict[str, Any]:
    state = item["state"]
    truth_bucket = item.get("truth_bucket") or ""

    if state == "APPLIED_WAITING" or truth_bucket == "APPLIED_WAITING":
        _, elapsed_lbl = format_elapsed_since(item.get("submitted_at"), now_utc)
        return {
            "urgency": "waiting",
            "urgency_label": "Applied · Waiting",
            "seconds_left": 0,
            "time_remaining_pct": 0,
            "countdown_label": elapsed_lbl or "Waiting",
        }

    if state == "SETUP_NEEDED" or truth_bucket == "SETUP_NEEDED":
        return {
            "urgency": "setup",
            "urgency_label": "Setup Needed",
            "seconds_left": 0,
            "time_remaining_pct": 0,
            "countdown_label": item.get("unlock_step") or "1-step setup required",
        }

    try:
        dl = datetime.fromisoformat(str(item["deadline_at"]).replace("Z", "+00:00"))
        if dl.tzinfo is None:
            dl = dl.replace(tzinfo=timezone.utc)
    except Exception:
        dl = now_utc + timedelta(hours=24)

    delta_sec = int((dl - now_utc).total_seconds())
    hours_left = delta_sec / 3600.0

    if state in {"DONE", "REMEDIATED"}:
        return {
            "urgency": "green",
            "urgency_label": "Done" if state == "DONE" else "Remediated",
            "seconds_left": max(0, delta_sec),
            "time_remaining_pct": 100,
            "countdown_label": "DONE" if state == "DONE" else "RESOLVED",
        }

    if state == "MISSED" or delta_sec <= 0:
        abs_sec = abs(delta_sec)
        if abs_sec < 60:
            cd = "OVERDUE <1m"
        elif abs_sec < 3600:
            cd = f"OVERDUE {abs_sec // 60}m"
        elif abs_sec < 86400:
            cd = f"OVERDUE {abs_sec // 3600}h"
        else:
            cd = f"MISSED · {abs_sec // 86400}d AGO"
        return {
            "urgency": "red",
            "urgency_label": "Missed" if state == "MISSED" else "Overdue",
            "seconds_left": delta_sec,
            "time_remaining_pct": 4,
            "countdown_label": cd,
        }

    # Shrink graphically across a 48h window (clamped 6..100%)
    remaining_pct = int(max(6, min(100, round((hours_left / 48.0) * 100))))

    def _fmt_pos_countdown(sec: int) -> str:
        if sec < 60:
            return "<1m LEFT"
        hrs = sec // 3600
        mins = (sec % 3600) // 60
        if hrs >= 48:
            return f"{hrs // 24}d {hrs % 24}h LEFT"
        if hrs > 0:
            return f"{hrs}h {mins:02d}m LEFT"
        return f"{mins}m LEFT"

    cd = _fmt_pos_countdown(delta_sec)

    if hours_left < 4.0:
        return {
            "urgency": "red",
            "urgency_label": "Urgent",
            "seconds_left": delta_sec,
            "time_remaining_pct": max(6, min(100, int(round((hours_left / 24.0) * 100)))),
            "countdown_label": cd,
        }

    if hours_left <= 12.0:
        return {
            "urgency": "amber",
            "urgency_label": "Approaching",
            "seconds_left": delta_sec,
            "time_remaining_pct": max(18, min(100, int(round((hours_left / 24.0) * 100)))),
            "countdown_label": cd,
        }

    return {
        "urgency": "green",
        "urgency_label": "On Track",
        "seconds_left": delta_sec,
        "time_remaining_pct": max(52, min(100, int(round((hours_left / 24.0) * 100)))),
        "countdown_label": cd,
    }


def _build_calendar_days(
    conn: sqlite3.Connection,
    daily_target: int,
    start_date: date,
    end_date: date,
    today_date: date,
) -> list[dict[str, Any]]:
    # Exclude unapproved APPLIED_WAITING & blocked SETUP_NEEDED from daily shoot denominators so Today shows honest 0/4 (not 0/12!)
    rows = conn.execute(
        """
        SELECT id, scheduled_date, state, '' AS remediation_status, deadline_at
        FROM items
        WHERE scheduled_date >= ? AND scheduled_date <= ?
          AND state NOT IN ('APPLIED_WAITING', 'SETUP_NEEDED')

        """,
        (start_date.isoformat(), end_date.isoformat()),
    ).fetchall()

    by_day: dict[str, list[sqlite3.Row]] = {}
    for r in rows:
        by_day.setdefault(r["scheduled_date"], []).append(r)

    days: list[dict[str, Any]] = []
    cur = start_date
    now_utc = utc_now()
    while cur <= end_date:
        dstr = cur.isoformat()
        day_items = by_day.get(dstr, [])
        total = len(day_items)
        completed = sum(1 for r in day_items if r["state"] == "DONE")
        missed = sum(1 for r in day_items if r["state"] == "MISSED")
        salvageable = sum(
            1
            for r in day_items
            if r["state"] == "MISSED" and r["remediation_status"] in {"SALVAGEABLE", "NO_PENALTY_EXPIRY"}
        )
        urgent = 0
        for r in day_items:
            if r["state"] not in {"DONE", "REMEDIATED", "MISSED"}:
                u = compute_urgency(dict(r), now_utc)
                if u["urgency"] == "red":
                    urgent += 1

        if cur < today_date:
            if missed >= 2 or (missed > 0 and completed < max(1, daily_target // 2)):
                health = "red"
            elif missed > 0 or (total > 0 and completed < daily_target):
                health = "amber"
            elif completed >= daily_target or (total > 0 and completed == total):
                health = "green"
            else:
                health = "neutral"
        elif cur == today_date:
            if completed >= daily_target:
                health = "green"
            elif urgent > 0 or missed > 0:
                health = "red"
            elif total > 0:
                health = "amber"
            else:
                health = "neutral"
        else:
            if urgent > 0:
                health = "red"
            elif total > 0:
                health = "green"
            else:
                health = "neutral"

        days.append(
            {
                "date": dstr,
                "weekday": cur.strftime("%a"),
                "day_num": cur.day,
                "month_short": cur.strftime("%b"),
                "is_today": cur == today_date,
                "is_past": cur < today_date,
                "is_future": cur > today_date,
                "total_count": total,
                "completed_count": completed,
                "missed_count": missed,
                "salvageable_count": salvageable,
                "urgent_count": urgent,
                "daily_target": daily_target,
                "health": health,
            }
        )
        cur += timedelta(days=1)
    return days



class Brief(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    scheduled_date: date
    category: str = Field(default="Shoot", max_length=100)
    hook: str = Field(default="", max_length=500)
    caption_and_tags: str = Field(default="", max_length=5000)
    script_text: str = Field(default="", max_length=100000)
    shoot_location: Literal["AT_DESK", "ON_LOCATION"] = "AT_DESK"
    state: Literal["SHOOT_NOW", "SETUP_NEEDED", "APPLIED_WAITING"] = "SHOOT_NOW"


class BeatModel(BaseModel):
    beat: int = Field(default=1, ge=1, le=99)
    window_sec: str = Field(default="", max_length=32)
    cue: str = Field(default="", max_length=200)
    spoken: str = Field(default="", max_length=1200)



class Edit(BaseModel):
    hook: str | None = Field(None, max_length=500)
    caption_and_tags: str | None = Field(None, max_length=5000)
    script_text: str | None = Field(None, max_length=100000)
    beats: list[BeatModel] | None = Field(None, max_length=99)
    wpm: int | None = Field(None, ge=50, le=400)
    state: Literal["SHOOT_NOW", "APPLIED_WAITING", "STAGED", "DONE"] | None = None


def take_info(row):
    return dict(row) | {"media_url": f"/api/takes/{row['id']}/media", "status": "saved"}


def get_item(db, key):
    row = db.execute("SELECT * FROM items WHERE id=?", (key,)).fetchone()
    if not row:
        raise HTTPException(404, "Unknown brief")
    item = json.loads(row["body"])
    item["truth_bucket"] = row["state"] if row["state"] in ("APPLIED_WAITING", "SETUP_NEEDED") else "SHOOT_NOW"
    item["estimated_spoken_sec"] = estimate_spoken_seconds(item["beats"], item["script_text"], item["wpm"])
    item["takes"] = [take_info(r) for r in db.execute("SELECT * FROM takes WHERE item_id=?", (key,))]
    return item | compute_urgency(item, utc_now())


@app.get("/")
def index():
    if not (ROOT / "web/index.html").is_file():
        raise HTTPException(503, "Run npm run build in frontend/ first")
    return FileResponse(ROOT / "web/index.html")


@app.get("/api/health")
def health():
    return {"ok": True, "service": "CreatorOS"}


@app.get("/api/config")
def config():
    return SETTINGS | dict(solo_mode=True, creator_id="solo", handle="", timezone="local")


@app.get("/api/dashboard")
def dashboard(day: str = ""):
    today = date.today()
    try:
        selected = date.fromisoformat(day) if day else today
        start = selected - timedelta(days=selected.weekday())
        end = start + timedelta(days=6)
    except (ValueError, OverflowError):
        raise HTTPException(422, "Invalid date")
    with database() as db:
        days = _build_calendar_days(db, SETTINGS["daily_target"], start, end, today)
        rows = db.execute("SELECT id FROM items WHERE scheduled_date=?", (selected.isoformat(),))
        return dict(calendar_days=days, items=[get_item(db, r["id"]) for r in rows],
                    selected_date=selected, today_date=today, last_sync_at=utc_now())


@app.post("/api/sync")
def refresh():
    with database() as db:
        return {"items_synced": db.execute("SELECT count(*) FROM items").fetchone()[0]}


@app.post("/api/items", status_code=201)
def create(brief: Brief):
    key = uuid4().hex
    deadline = datetime.combine(brief.scheduled_date, datetime.max.time()).astimezone().isoformat()
    beats = [dict(beat=i, window_sec="", cue="", spoken=line)
             for i, line in enumerate(brief.script_text.splitlines(), 1) if line.strip()]
    item = brief.model_dump(mode="json") | dict(id=key, creator_id="solo", beats=beats,
        deadline_at=deadline, wpm=145, modular_hooks=[],
        submitted_at=utc_now().isoformat(), unlock_step="Check setup")
    with database() as db:
        db.execute("INSERT INTO items VALUES (?,?,?,?,?)",
                   (key, item["scheduled_date"], brief.state, deadline, json.dumps(item)))
        return {"item": get_item(db, key)}


@app.patch("/api/items/{key}")
def update(key: str, edit: Edit):
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT body FROM items WHERE id=?", (key,)).fetchone()
        if not row:
            raise HTTPException(404, "Unknown brief")
        item = json.loads(row[0]) | edit.model_dump(exclude_none=True)
        db.execute("UPDATE items SET body=?, state=? WHERE id=?", (json.dumps(item), item["state"], key))
        return {"item": get_item(db, key)}


@app.post("/api/items/{key}/approve")
@app.post("/api/items/{key}/complete-setup")
def ready(key: str):
    return update(key, Edit(state="SHOOT_NOW"))


@app.post("/api/items/{key}/takes", status_code=201)
def upload(key: str, file: UploadFile, duration_sec: float = Form(...)):
    if not math.isfinite(duration_sec) or not 0 < duration_sec <= 3600:
        raise HTTPException(400, "Duration must be positive and at most one hour")
    if file.file.read(4) != bytes.fromhex("1a45dfa3"):
        raise HTTPException(415, "Expected a WebM recording")
    file.file.seek(0)
    tid = uuid4().hex
    path = DATA / (tid + ".webm")
    created = False
    try:
        with database() as db:
            get_item(db, key)
            with path.open("xb") as out:
                created = True
                copy_video(file.file, out)
            db.execute("INSERT INTO takes VALUES (?,?,?,?)", (tid, key, duration_sec, utc_now().isoformat()))
            return {"take": take_info(db.execute("SELECT * FROM takes WHERE id=?", (tid,)).fetchone())}
    except Exception:
        if created:
            path.unlink(missing_ok=True)
        raise


@app.get("/api/takes/{tid}/media")
def media(tid: str):
    with database() as db:
        if not db.execute("SELECT 1 FROM takes WHERE id=?", (tid,)).fetchone():
            raise HTTPException(404, "Unknown take")
    path = DATA / (tid + ".webm")
    if not path.is_file():
        raise HTTPException(404, "Take file missing")
    return FileResponse(path, media_type="video/webm")


if __name__ == "__main__":
    serve(app)
