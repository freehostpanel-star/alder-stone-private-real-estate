import json, shutil, subprocess
import pytest
from engine import live
from engine.config import ROOT, Client, write_json
from engine.state import Run


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node.js")
def test_online_board_is_locked_and_live():
    r = subprocess.run(["node", "tests/board_api.js"], cwd=ROOT, capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node.js")
def test_storage_keeps_whole_files_and_never_hides_an_outage():
    r = subprocess.run(["node", "tests/drive.js"], cwd=ROOT, capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr


def test_progress_shows_only_while_working(make):
    run = Run.create(make()); run.progress("motion", "too early"); assert "doing" not in run.data["steps"]["motion"]
    run.step("motion", "working"); run.progress("motion", "Drawing frame 5 of 10", 50, log=False)
    assert run.data["steps"]["motion"]["pct"] == 50 and run.events()[-1]["status"] == "working"
    run.step("motion", "done"); s = run.data["steps"]["motion"]; assert "doing" not in s and "pct" not in s


def test_every_change_is_sent_and_a_dead_board_never_stops_the_run(make, monkeypatch):
    import requests
    c = make(); write_json(c.dir / "settings.json", {**c.settings, "board_url": "https://board.example"}); (c.dir / ".env").open("a").write("BOARD_KEY=abc\n"); c = Client(c.slug); sent = []
    class Ok:
        def raise_for_status(self): pass
    monkeypatch.setattr(live, "_quiet_until", 0); monkeypatch.setattr(requests, "post", lambda url, **k: sent.append((url, k)) or Ok())
    run = Run.create(c); run.step("motion", "working"); assert sent.pop()[0].endswith("/api/telegram/note")
    assert sent[-1][0] == "https://board.example/api/push" and sent[-1][1]["json"]["run"]["current"] == "motion"
    assert "secret-acme" not in json.dumps(sent[-1][1]["json"]) and "tok-acme" not in json.dumps(sent[-1][1]["json"])
    def dead(*a, **k): raise requests.ConnectionError()
    monkeypatch.setattr(requests, "post", dead); run.step("motion", "done"); assert run.data["steps"]["motion"]["status"] == "done"


def test_board_shows_the_page_and_old_runs_still_open(make):
    from services import board
    c = make(); assert board.state(c.slug)["page"] is None
    run = Run.create(c, "x"); post = {"id": "9", "kind": "Reel", "likes": 5, "comments": 1, "views": 90, "link": "", "pic": True, "times": 2, "text": "t" * 300}
    write_json(c.dir / "memory" / "page.json", {"at": 1, "who": {"username": "u"}, "facts": {"likes": 3}, "best": [post], "latest": [post], "comments": ["secret words"]})
    write_json(run.path("page-plan.json"), {"summary": "s", "findings": [{"what": "a", "proof": "b"}] * 3, "optimize": [{"do": "Fix bio", "why": "w", "paste": "new"}] * 3, "audience": {"who": "Builders", "why": "24 shares"}})
    run.step("strategist", "done"); assert run.data["monitor"]["checks"]["strategist"]["ok"]
    p = board.state(c.slug)["page"]; assert p["optimize"][0]["do"] == "Fix bio" and len(p["best"][0]["text"]) == 90 and "secret words" not in str(p)
    d = run.data; del d["steps"]["strategist"]; write_json(run.path("run.json"), d); assert Run(c, run.id).data["steps"]["strategist"]["status"] == "skipped"


def test_what_the_owner_said_stays_off_the_board(make):
    from services import board
    c = make(); f = c.dir / board.READS["analyst"]; f.parent.mkdir(exist_ok=True)
    f.write_text("- Short hooks work\n- owner on Telegram: this video is bad\n- Dark look (owner, today)\n- The owner has not judged it\n- Talk to one shop owner\n", encoding="utf-8")
    assert board.state(c.slug)["reading"]["text"].splitlines() == ["- Short hooks work", "- Talk to one shop owner"]


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs ffmpeg")
def test_the_reel_grows_on_the_board(make):
    from engine import making
    from services import board
    run = Run.create(make()); words = {"start": .1, "end": 3.8, "cap": "Ek line", "tts": "x"}
    write_json(run.path("script.json"), {"hooks": ["Ek hook"], "scenes": [{"lines": [words]}]}); assert board.studio(run) is None
    run.step("script-writer", "done"); assert board.studio(run)["words"] == [{"cap": "Ek line"}]
    write_json(run.path("timeline.json"), {"duration": 4.0, "lines": [words], "scenes": [{"start": 0, "end": 4}]}); run.step("voiceover", "done"); run.step("motion", "working")
    f = making.folder(run); f.mkdir(); subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=360x640:r=10:d=4", "-start_number", "0", str(f / "%04d.jpg")], check=True)
    for n in range(12, 20): (f / f"{n:04d}.jpg").unlink()                       # two parts are drawn at once: a gap in between
    m = making.refresh(run); assert m["spans"] == [[0.0, 1.2], [2.0, 4.0]] and not m["sound"] and 0 < run.path("making.mp4").stat().st_size < 1.4e6
    assert len(m["strip"]["cells"]) < m["strip"]["of"] and "clip" not in board.studio(run)          # shown only once the board really has it
    write_json(run.path("making.json"), {**m, "sent": m["v"]}); s = board.studio(run); assert s["clip"]["v"] == m["v"] and "effects" not in s and "music" not in s
    assert making.refresh(run)["v"] == m["v"]                                                       # nothing new drawn, nothing new sent
