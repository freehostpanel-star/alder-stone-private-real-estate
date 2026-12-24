import copy, datetime as dt
import pytest
from conftest import SPEC
from engine import mix, render, review, sfx, topics, voice
from engine.config import read_json, write_json
from engine.media import ff
from engine.state import Run
from services import competitors


def test_resume_and_reset(make):
    run = Run.create(make(), "x")
    for s in ("strategist", "researcher", "competitor", "validator"): run.step(s, "done")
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


def test_tighten_shortens_pauses_and_moves_word_times():
    import numpy as np
    from engine.media import SR
    from engine.voice import tighten
    tone = lambda s: np.repeat(np.sin(np.arange(int(s * SR)) / 20)[:, None], 2, 1)
    x = np.concatenate([tone(1), np.zeros((SR, 2)), tone(1)])      # the second sound starts at 2.0 s
    y, new = tighten(x, 0.25)
    assert abs(len(y) / SR - 2.25) < 0.03 and abs(new(2.0) - 1.25) < 0.03 and new(0.5) == 0.5
    assert abs(y[int((new(2.0) + 0.05) * SR):]).max() > 0.9


def test_one_take_times_captions_from_the_recording(tmp_path, monkeypatch):
    import base64, requests
    import engine.voice as v, numpy as np
    from engine.media import SR
    sent = {}
    def post(url, json=None, **k):
        sent.update(json); n = len(json["text"])
        body = {"audio_base64": base64.b64encode(b"x").decode(), "alignment": {"characters": list(json["text"]), "character_start_times_seconds": [i / 10 for i in range(n)],
                "character_end_times_seconds": [(i + 1) / 10 for i in range(n)]}}
        return type("R", (), {"status_code": 200, "json": lambda self: body, "text": ""})()
    monkeypatch.setattr(requests, "post", post); monkeypatch.setattr(v, "load", lambda p: np.ones((SR * 3, 2)))
    client = type("C", (), {"secret": lambda self, *a: "k"})()
    lines = [{"scene": 0, "tts": "[curious] ek do", "cap": "ek do"}, {"scene": 1, "tts": "teen", "cap": "teen"}]
    v.one_take(client, {"voice_id": "a"}, lines, tmp_path)
    assert sent["text"] == "[curious] ek do\n\nteen"
    assert lines[0]["words"] == [1.15, 1.45] and lines[1]["start"] == 1.85      # the tag is never treated as a spoken word


def test_visuals_land_on_their_spoken_word():
    import pytest
    from engine.voice import visual_times
    sc = {"kind": "versus", "say": ["jawab", "kaam"]}
    lines = [{"cap": "Chatbot jawab deta hai...", "start": 1, "end": 3, "words": [1, 1.5, 2, 2.5]}, {"cap": "agent kaam karta hai.", "start": 3.2, "end": 5, "words": [3.2, 3.8, 4.2, 4.6]}]
    assert visual_times(sc, lines, 1, 5) == [1.5, 3.8]
    assert visual_times({"kind": "versus"}, lines, 1, 5) == [1.35, 1.85]          # no `say`: spread out as before
    assert visual_times({"kind": "title"}, lines, 1, 5) == []
    with pytest.raises(ValueError): visual_times({"kind": "versus", "say": ["kaam", "jawab"]}, lines, 1, 5)


def test_chat_photo_comes_from_the_clients_own_folder(make):
    import pytest
    from engine.render import add_images
    run = Run.create(make(), "x"); d = run.client.dir / "brand" / "images"; d.mkdir(parents=True); (d / "a.svg").write_text("<svg/>")
    tl = lambda n: {"scenes": [{"messages": [{"image": n}, {"text": "hi"}]}]}
    assert add_images(run, tl("../../other/a.svg"))["scenes"][0]["messages"][0]["image"] == (d / "a.svg").resolve().as_uri()
    with pytest.raises(FileNotFoundError): add_images(run, tl("missing.png"))


def test_music_stays_low_in_a_short_gap_only():
    from engine.mix import duck_curve
    from engine.media import SR
    g = duck_curve({"voice": "x", "lines": [{"start": .5, "end": 2}, {"start": 2.6, "end": 4}, {"start": 6, "end": 7}]}, 8 * SR)
    assert g[int(2.3 * SR)] > 1.6 and .99 < g[int(1.5 * SR)] < 1.01 and g[5 * SR] < .01


def test_chat_card_never_jumps(make):
    from playwright.sync_api import sync_playwright
    run = Run.create(make(), "x"); s = copy.deepcopy(SPEC); d = run.client.dir / "brand" / "images"; d.mkdir(parents=True)
    (d / "a.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"/>')
    s["scenes"][1] = {"kind": "chat", "messages": [{"from": "bot", "image": "a.svg", "text": "A long first message that needs two lines"}, {"from": "them", "text": "A long answer that also needs two lines"}, {"from": "bot", "text": "Done"}],
                      "lines": [{"cap": "One thing and next thing"}]}
    write_json(run.path("script.json"), s); voice.make_voice(run); tl, init = render._init(run); sc = tl["scenes"][1]
    with sync_playwright() as p:
        br, pg = render._page(p, init, "reel"); boxes = set()
        for t in [sc["start"] + .5, *[a + d for a in sc["at"][1:] for d in (-.3, .4)]]:
            pg.evaluate(f"window.setTime({t})"); boxes.add(pg.evaluate("document.querySelector('.phone').offsetHeight+','+document.querySelector('.phone').offsetTop"))
        br.close()
    assert len(boxes) == 1 and int(boxes.pop().split(",")[0]) > 700


def test_drawn_story_brings_its_own_sounds_and_layout_check(make):
    run = Run.create(make(), "x"); write_json(run.path("script.json"), SPEC); n = len(voice.make_voice(run)["scenes"])
    scene = lambda x: ("return k.TL.scenes.map((s,i)=>({from:s.start-.2,to:s.end+.2,cues:[[s.start,'shatter','break']],"
                       "svg:k.g('far'+i,'<text font-size=\"60\">gone</text>')+k.g('here'+i,'<text font-size=\"60\">Hello there</text>'),"
                       "draw(t){k.set('far'+i,{x:-3000,y:600});k.set('here'+i,{x:%d,y:600})}}))" % x)
    run.path("scene.js").write_text(scene(200), encoding="utf-8")
    assert render.make_stills(run)[1] == []                       # text that has left the picture is not a mistake
    assert [c["sound"] for c in sfx.make_sfx(run, replan=True)] == ["shatter"] * n
    run.path("scene.js").write_text(scene(900), encoding="utf-8")
    assert len([p for p in render.make_stills(run)[1] if "outside the safe area" in p]) == n


def test_film_reel(make):
    """Rendered frames + film.json become a reel with captions, its own cues and its own music."""
    run = Run.create(make(), "x"); write_json(run.path("script.json"), SPEC); voice.make_voice(run)
    n = round(read_json(run.path("timeline.json"))["duration"] * 30); run.path("film").mkdir()
    write_json(run.path("film.json"), {"frames": "film/f%04d.png", "drop": 2, "labels": [], "cues": [{"t": .5, "sound": "click", "move": "press"}]})
    with pytest.raises(RuntimeError, match="0 frames"): render.make_stills(run)
    ff("-f", "lavfi", "-i", "color=c=navy:s=108x192:r=30", "-frames:v", n, "-start_number", 0, run.path("film") / "f%04d.png")
    _, problems = render.make_stills(run); assert problems == []
    assert [c["sound"] for c in sfx.make_sfx(run)] == ["click"]
