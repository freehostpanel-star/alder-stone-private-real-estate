import json, shutil, subprocess
import pytest
from engine import live
from engine.config import ROOT, Client, write_json
from engine.state import Run


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node.js")
def test_online_board_is_locked_and_live():
    r = subprocess.run(["node", "tests/board_api.js"], cwd=ROOT, capture_output=True, text=True, timeout=60)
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
    run = Run.create(c); run.step("motion", "working")
    assert sent[-1][0] == "https://board.example/api/push" and sent[-1][1]["json"]["run"]["current"] == "motion"
    assert "secret-acme" not in json.dumps(sent[-1][1]["json"]) and "tok-acme" not in json.dumps(sent[-1][1]["json"])
    def dead(*a, **k): raise requests.ConnectionError()
    monkeypatch.setattr(requests, "post", dead); run.step("motion", "done"); assert run.data["steps"]["motion"]["status"] == "done"
