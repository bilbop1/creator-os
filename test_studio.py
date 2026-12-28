from datetime import date, timedelta
from fastapi.testclient import TestClient
import pytest
import subprocess
import sqlite3
import local_server
import studio


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(studio, "DATA", tmp_path)
    with TestClient(studio.app, base_url="http://127.0.0.1:8000") as session:
        yield session


def test_planner_and_edit(client):
    assert client.get("/").status_code == 200
    assert client.get("/api/health").json()["ok"]
    assert client.get("/api/config").json()["solo_mode"]
    day = (date.today() + timedelta(days=2)).isoformat()
    assert client.get("/api/dashboard").json()["items"] == []
    brief = dict(title="Practice", scheduled_date=day, state="SETUP_NEEDED")
    key = client.post("/api/items", json=brief).json()["item"]["id"]
    path = "/api/items/" + key
    assert client.post(path + "/complete-setup").status_code == 200
    edit = dict(beats=[dict(beat=1, spoken="One two three")], wpm=120)
    assert client.patch(path, json=edit).json()["item"]["estimated_spoken_sec"] == 1.5
    dash = client.get("/api/dashboard?day=" + day).json()
    assert len(dash["calendar_days"]) == 7
    assert sum(d["total_count"] for d in dash["calendar_days"]) == 1
    assert dash["items"][0]["beats"][0]["spoken"] == "One two three"
    assert client.get("/api/dashboard").json()["items"] == []


@pytest.fixture(scope="module")
def video():
    return subprocess.check_output([
        "ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=96x64:rate=10",
        "-t", "1", "-threads", "1", "-c:v", "libvpx", "-f", "webm", "pipe:1",
    ], timeout=20)


def test_take_round_trip(client, video, tmp_path):
    brief = dict(title="Practice", scheduled_date=date.today().isoformat(), state="APPLIED_WAITING")
    key = client.post("/api/items", json=brief).json()["item"]["id"]
    path = "/api/items/" + key
    assert client.post(path + "/approve").status_code == 200
    data = video
    response = client.post(path + "/takes", files={"file": ("test.webm", data)}, data={"duration_sec": 1})
    assert response.status_code == 201
    take = response.json()["take"]
    assert take["duration_sec"] == 1
    body = client.get(take["media_url"]).content
    assert body == data
    clip = tmp_path / "retrieved.webm"
    clip.write_bytes(body)
    frames = subprocess.check_output([
        "ffmpeg", "-v", "error", "-xerror", "-i", str(clip), "-pix_fmt", "gray",
        "-f", "rawvideo", "pipe:1",
    ], timeout=20)
    assert len(frames) == 96 * 64 * 10
    last = subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
        "packet=pts_time,duration_time", "-of", "csv=p=0", str(clip),
    ], timeout=20, text=True).splitlines()[-1]
    assert sum(map(float, last.split(","))) == pytest.approx(1, abs=0.01)
    assert len(client.get("/api/dashboard").json()["items"][0]["takes"]) == 1
    (tmp_path / (take["id"] + ".webm")).unlink()
    missing = client.get(take["media_url"])
    assert missing.status_code == 404
    assert missing.json()["detail"] == "Take file missing"


def test_deadline_colors():
    now = studio.utc_now()
    for hours, color in [(2, "red"), (6, "amber"), (36, "green")]:
        item = dict(state="SHOOT_NOW", deadline_at=(now + timedelta(hours=hours)).isoformat())
        assert studio.compute_urgency(item, now)["urgency"] == color


def test_take_limits_and_cleanup(client, video, monkeypatch, tmp_path):
    brief = dict(title="Practice", scheduled_date=date.today().isoformat())
    key = client.post("/api/items", json=brief).json()["item"]["id"]

    def save(duration):
        return client.post("/api/items/" + key + "/takes",
                           files={"file": ("test.webm", video)}, data={"duration_sec": duration})

    for duration in ("nan", "inf", "-1", "0", "3601"):
        assert save(duration).status_code == 400
    with monkeypatch.context() as patch:
        patch.setattr(local_server, "MAX_VIDEO_BYTES", len(video) - 1)
        assert save("1").status_code == 413
    assert not list(tmp_path.glob("*.webm"))
    with studio.database() as db:
        db.execute("CREATE TRIGGER cancel BEFORE INSERT ON takes BEGIN SELECT RAISE(ABORT, 'cancel'); END")
    with pytest.raises(sqlite3.IntegrityError):
        save("1")
    assert not list(tmp_path.glob("*.webm"))


def test_setup_defaults(tmp_path, monkeypatch):
    settings = tmp_path / "settings.json"
    assert studio.load_settings(settings)["daily_target"] == 1
    settings.write_text("{", encoding="utf8")
    assert studio.load_settings(settings)["display_name"] == "Studio"
    monkeypatch.setattr(studio, "ROOT", tmp_path)
    with pytest.raises(studio.HTTPException) as error:
        studio.index()
    assert error.value.status_code == 503


def test_upload_budget_and_length_headers():
    import asyncio

    async def accept(scope, receive, send):
        await send({"type": "http.response.start", "status": 204})

    def status(path, sizes, method="POST", media=b"multipart/form-data; boundary=sample"):
        headers = [(b"content-type", media)] + [(b"content-length", value) for value in sizes]
        scope = dict(type="http", path=path, method=method, headers=headers)
        responses = []

        async def send(message):
            if message["type"] == "http.response.start":
                responses.append(message["status"])

        asyncio.run(local_server.BodyLimit(accept)(scope, None, send))
        return responses[0]

    routes = ["/api/items/practice/takes"]
    for route in routes:
        assert status(route, [b"12000000"]) == 204
        assert status(route, [b"12000000"], "PATCH") == 413
        assert status(route, [b"12000000"], media=b"application/json") == 413
        assert status(route, [b"600000000"]) == 413
    assert status("/api/health", [b"12000000"]) == 413
    assert status(routes[0], [b"5", b"5"]) == 204
    for sizes in ([b" 5"], [b"5 "], [b"5", b"6"], [b""], [b"five", b"5"]):
        assert status(routes[0], sizes) == 400


def test_brief_text_limits(client):
    brief = dict(title="Practice", scheduled_date=date.today().isoformat())
    assert client.post("/api/items", json={**brief, "hook": "a" * 501}).status_code == 422
    key = client.post("/api/items", json=brief).json()["item"]["id"]
    assert client.patch("/api/items/" + key, json={"caption_and_tags": "a" * 5001}).status_code == 422
