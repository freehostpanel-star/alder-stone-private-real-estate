import copy, datetime as dt
import pytest
from conftest import SPEC
from engine import mix, render, review, sfx, topics, voice
from engine.config import read_json, write_json
from engine.state import Run
from services import competitors


def test_resume_and_reset(make):
    run = Run.create(make(), "x")
    for s in ("researcher", "competitor", "validator"): run.step(s, "done")
    assert run.next_step() == "script-writer"
    run.step("competitor", "working"); assert run.data["steps"]["validator"]["status"] == "next" and run.data["steps"]["researcher"]["status"] == "done"


def test_numbers_need_a_source():
    s = copy.deepcopy(SPEC); s["scenes"][0]["headline"] = "78% firms"
    assert any("78" in b["problem"] for b in review.check_script(s))
    s["numbers"] = {"78": "https://example.com"}; assert not review.check_script(s)


def test_topic_ranking(make):
    c = make(); old = Run.create(c, "old"); write_json(old.path("script.json"), {"title": "Chatbot vs AI agent"})
    t = lambda name, n, src=("u",): {"topic": name, "sources": list(src), "scores": dict.fromkeys(("demand", "fit", "freshness", "visual"), n)}
    r = topics.rank(c, [t("Chatbot vs AI agents", 10), t("No source", 9, ()), t("Good", 6), t("Better", 7), {"topic": "No scores", "sources": ["u"]}])
    assert [x["topic"] for x in r[:2]] == ["Better", "Good"] and all(x["blocked"] for x in r[2:])


def test_outliers():
    day = dt.date(2026, 12, 23); r = lambda v, d="2026-12-20": {"views": v, "posted": d}
    assert [x["outlier"] for x in competitors.outliers([r(100), r(100), r(500), r(900, "2026-01-01")], today=day)] == [.3, .3, 1.7]


def test_reel_end_to_end_and_broken_reel(make):
    run = Run.create(make(), "x"); write_json(run.path("script.json"), SPEC)
    voice.make_voice(run); assert render.make_video(run) == []
    cues = sfx.make_sfx(run); assert len({c["t"] for c in cues}) == len(cues); mix.make_mix(run)
    rv = review.review(run, "pass"); assert rv["verdict"] == "pass", rv
    # break it: a word too long for the screen, and a number nobody can back up
    s = copy.deepcopy(SPEC); s["scenes"][0]["headline"] = "Automationautomationautomation 93"; write_json(run.path("script.json"), s)
    voice.make_voice(run); render.make_video(run); sfx.make_sfx(run); mix.make_mix(run)
    rv = review.review(run, "pass"); assert rv["verdict"] == "fail" and {i["owner"] for i in rv["issues"]} == {"motion", "script-writer"}, rv


def test_too_long_is_refused(make):
    run = Run.create(make(), "x"); s = copy.deepcopy(SPEC); s["scenes"][0]["lines"] = [{"cap": "word " * 100}]; write_json(run.path("script.json"), s)
    with pytest.raises(voice.TooLong): voice.make_voice(run)
