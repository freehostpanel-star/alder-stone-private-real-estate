from engine import monitor
from engine.__main__ import main
from engine.config import write_json
from engine.state import Run


def test_an_agent_stays_working_until_it_is_really_done(make, monkeypatch):
    from engine import sfx
    run = Run.create(make(), "x"); cli = lambda *a: main([*a, "--client", "acme"])
    monkeypatch.setattr(sfx, "make_sfx", lambda *a: [{"t": 1, "sound": "pop", "move": "m"}])
    cli("step", "sfx", "working"); start = run.data["steps"]["sfx"]["started"]; cli("sfx"); cli("sfx"); s = run.data["steps"]["sfx"]
    assert s["status"] == "working" and s["started"] == start and s["doing"] == "1 effects placed"
    run.path("sfx.wav").write_bytes(b"x"); write_json(run.path("cues.json"), {"cues": [1]}); cli("step", "sfx", "done"); s = run.data["steps"]["sfx"]
    assert s["status"] == "done" and "held" not in s and s["spent"] >= 0
    cli("sfx"); assert run.data["steps"]["sfx"]["status"] == "done"          # without an agent the script marks itself, as before


def test_monitor_names_the_missing_file(make):
    run = Run.create(make(), "x"); run.path("sfx.wav").write_bytes(b"x"); write_json(run.path("timeline.json"), {}); assert run.step("sfx", "done") == (False, "cues.json is missing")


def test_time_adds_up_over_fix_rounds(make):
    run = Run.create(make(), "x")
    for _ in range(2):
        run.step("motion", "working"); d = run.data; d["steps"]["motion"]["started"] = "2026-01-01T00:00:00.000+00:00"; run.update(steps=d["steps"]); run.step("motion", "paused")
    one = run.data["steps"]["motion"]["spent"]; run.step("validator", "working"); s = run.data["steps"]["motion"]
    assert s["status"] == "next" and s["spent"] == one > 0


def test_monitor_catches_missing_unsourced_and_out_of_order(make):
    run = Run.create(make(), "x"); run.step("strategist", "skipped", "no page"); assert run.step("researcher", "done") == (False, "topics.json is missing")
    write_json(run.path("topics.json"), [{"topic": "a", "sources": []}, {"topic": "b", "sources": ["https://x"]}])
    assert run.step("researcher", "done") == (False, "1 of 2 topics have no source")
    write_json(run.path("topics.json"), [{"topic": "b", "sources": ["https://x"], "scores": {"demand": 1}}]); assert run.step("researcher", "done")[0]
    run.path("next-reel.md").write_text("x"); ok, text = run.step("validator", "done"); assert not ok and "Competitor" in text
    run.step("competitor", "skipped", "no key"); assert run.step("validator", "done")[0]
    m = run.data["monitor"]; assert m["last"] == "validator" and m["checks"]["competitor"]["ok"] and run.events()[-1]["who"] == "monitor"


def test_monitor_sees_a_video_changed_after_review(reviewed):
    run = reviewed(); assert monitor.inspect(run, "reviewer")[0]
    run.path("final.mp4").write_bytes(b"other"); assert monitor.inspect(run, "reviewer") == (False, "the video changed after the review")


def test_sound_on_a_draft_is_not_called_a_wrong_order(make):
    """The draft gets sound, then the picture is made again in full size. Without a draft it stays a problem."""
    run = Run.create(make(), "x"); write_json(run.path("timeline.json"), {}); run.path("sfx.wav").write_bytes(b"x"); write_json(run.path("cues.json"), {"cues": [1]})
    for s in ("strategist", "researcher", "competitor", "validator", "script-writer", "voiceover"): run.step(s, "skipped", "test")
    run.step("motion", "working"); ok, text = run.step("sfx", "done"); assert not ok and "order is wrong" in text
    run.path("reel.mp4").write_bytes(b"x"); ok, text = run.step("sfx", "done"); assert ok and "on the draft" in text and "Rohan" in text
    run.step("motion", "failed", "stopped"); run.step("sfx", "done"); assert not run.data["monitor"]["checks"]["sfx"]["ok"]
