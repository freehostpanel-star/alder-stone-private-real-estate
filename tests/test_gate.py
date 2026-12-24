"""The rules that must never break: nothing posts without your yes, and nothing posts twice."""
import datetime as dt
from zoneinfo import ZoneInfo
import pytest
from engine import approval
from engine.config import read_json, write_json
from services import instagram, telegram_bot as bot


class FakeIG:
    """Stands in for Instagram. crash='before'/'after' stops the program around the posting call."""
    user, ver = "1", "v22.0"
    def __init__(self, crash=None): self.crash, self.posts, self.code, self.uploads = crash, [], None, 0
    def get(self, path, **q):
        if q.get("fields") == "status_code": return {"status_code": self.code}
        if q.get("fields") == "permalink": return {"permalink": "https://instagram.com/reel/x"}
        return {"data": [{"id": "m1", "caption": self.posts[0]}] if self.posts else []}
    def post(self, path, **d):
        if path.endswith("/media"): self.caption = d["caption"]; return {"id": "c1", "uri": "https://up"}
        if self.crash == "before": self.crash = None; raise KeyboardInterrupt
        self.posts.append(self.caption); self.code = "PUBLISHED"
        if self.crash == "after": self.crash = None; raise KeyboardInterrupt
        return {"id": "m1"}
    def upload(self, uri, path): self.uploads += 1; self.code = "FINISHED"


def approve(run): approval.request(run); approval.decide(run, "approved", "42")


def test_no_approval_no_post(reviewed):
    run, ig = reviewed(), FakeIG()
    with pytest.raises(approval.NotApproved): instagram.publish(run, ig)
    approval.request(run)
    with pytest.raises(approval.NotApproved): instagram.publish(run, ig)
    approval.decide(run, "rejected", "42")
    with pytest.raises(approval.NotApproved): instagram.publish(run, ig)
    assert not ig.posts


@pytest.mark.parametrize("edit", ["video", "caption"])
def test_edit_after_approval_voids_it(reviewed, edit):
    run, ig = reviewed(), FakeIG(); approve(run)
    if edit == "video": run.path("final.mp4").write_bytes(b"other")
    else: write_json(run.path("script.json"), {**read_json(run.path("script.json")), "caption": "New"})
    with pytest.raises(approval.NotApproved): instagram.publish(run, ig)
    assert not ig.posts


def test_stranger_cannot_approve(reviewed):
    run = reviewed(); approval.request(run)
    with pytest.raises(PermissionError): approval.decide(run, "approved", "999")
    a = read_json(run.path("approval.json")); write_json(run.path("approval.json"), {**a, "status": "approved", "by": "999"})
    with pytest.raises(approval.NotApproved): instagram.publish(run, FakeIG())


def test_unreviewed_or_failed_cut_is_not_sent(reviewed):
    run = reviewed(); rv = read_json(run.path("review.json"))
    write_json(run.path("review.json"), {**rv, "verdict": "fail", "issues": [{"owner": "motion", "problem": "cut text"}]})
    with pytest.raises(approval.NotApproved): approval.request(run)
    run.update(fix_round=2); assert approval.request(run)["open_issues"] == ["cut text"]
    run.path("final.mp4").write_bytes(b"new cut")
    with pytest.raises(approval.NotApproved): approval.request(run)


def test_posts_once(reviewed):
    run, ig = reviewed(), FakeIG(); approve(run)
    assert instagram.publish(run, ig)["permalink"]; instagram.publish(run, ig)
    assert len(ig.posts) == 1


@pytest.mark.parametrize("crash", ["before", "after"])
def test_crash_while_posting_never_posts_twice(reviewed, crash):
    run, ig = reviewed(), FakeIG(crash); approve(run)
    with pytest.raises(KeyboardInterrupt): instagram.publish(run, ig)
    led = instagram.publish(run, ig)
    assert led["status"] == "published" and led["media_id"] == "m1" and len(ig.posts) == 1 and ig.uploads == 1


def test_unclear_state_stops_for_a_person(reviewed):
    run, ig = reviewed(), FakeIG("before"); approve(run)
    with pytest.raises(KeyboardInterrupt): instagram.publish(run, ig)
    ig.code = "EXPIRED"
    with pytest.raises(instagram.PublishError): instagram.publish(run, ig)
    assert not ig.posts


def test_shadow_mode_never_posts(reviewed):
    run, ig = reviewed(mode="shadow"), FakeIG(); approve(run)
    assert instagram.publish(run, ig)["status"] == "shadow" and not ig.posts and not ig.uploads


def test_waits_for_post_time(reviewed):
    run = reviewed(); run.client.settings["post_time"] = "18:00"; d = dt.date.fromisoformat(run.data["date"]); tz = ZoneInfo("Asia/Kolkata")
    assert not instagram.due(run, dt.datetime.combine(d, dt.time(17, 59), tz)) and instagram.due(run, dt.datetime.combine(d, dt.time(18, 0), tz))


def test_token_not_in_errors(make):
    class R: status_code = 400; json = staticmethod(lambda: {"error": {"message": "bad", "code": 1}})
    class Http: get = staticmethod(lambda *a, **k: R)
    with pytest.raises(instagram.PublishError) as e: instagram.Api(make(), Http).get("x")
    assert "secret-acme" not in str(e.value)


class FakeTg:
    def __init__(self): self.sent = []
    def __call__(self, method, files=None, wait=0, **d): self.sent.append((method, d)); return {"message_id": 7}


def tap(act, run, user=42, chat=-100):
    return {"callback_query": {"id": "q", "data": f"{act}:{read_json(run.path('approval.json'))['token']}", "from": {"id": user}, "message": {"chat": {"id": chat}}}}


def test_bot_flow(reviewed):
    run, tg = reviewed(mode="shadow"), FakeTg(); cs = [run.client]; approval.request(run); st = lambda: read_json(run.path("approval.json"))["status"]
    bot.send_pending(tg, cs); bot.send_pending(tg, cs)
    assert [m for m, _ in tg.sent] == ["sendVideo"] and "TEST MODE" in tg.sent[0][1]["caption"]
    bot.handle(tg, cs, tap("ok", run, user=5)); assert st() == "pending"          # stranger
    bot.handle(tg, cs, tap("ok", run, chat=-5)); assert st() == "pending"         # another chat
    bot.handle(tg, cs, {"message": {"text": "bold text", "from": {"id": 42}, "chat": {"id": -100}, "reply_to_message": {"message_id": 7}}})
    assert st() == "changes" and read_json(run.path("approval.json"))["note"] == "bold text"
    approval.request(run); bot.send_pending(tg, cs); bot.handle(tg, cs, tap("ok", run)); assert st() == "approved"


def test_clients_are_isolated(make, monkeypatch):
    a, b = make("acme"), make("bravo", user="77", chat="-200"); monkeypatch.setenv("IG_ACCESS_TOKEN", "from-shell")
    assert a.secret("IG_ACCESS_TOKEN") == "secret-acme" and b.secret("IG_ACCESS_TOKEN") == "secret-bravo"
    (b.dir / ".env").unlink(); assert b.secret("IG_ACCESS_TOKEN") == ""
    for bad in ("../acme", "A", ""):
        with pytest.raises(ValueError): type(a)(bad)


class FakeCloud:
    """Stands in for the online board's Telegram side."""
    url = "https://board.example/api/telegram/"
    def __init__(self, user="42"): self.user, self.sent, self.answer, self.video = user, [], None, b""
    def __call__(self, path, kind=None, data=None, json=None):
        if path.startswith("part"): self.video += data; return {}
        if path == "send": self.sent.append(json); return {"message_id": 9}
        d = self.answer and {"run": self.sent[-1]["run"], "token": self.sent[-1]["token"], "by": self.user, "note": "", **self.answer}
        return {"connected": True, "bot": "b", "approver": {"user": self.user, "chat": "1", "name": "A"}, "decision": d}


def test_cloud_approval_uses_the_same_gate(reviewed):
    from services import telegram_cloud as tc
    run, c = reviewed(mode="shadow"), FakeCloud(); write_json(run.path("script.json"), {**read_json(run.path("script.json"))})
    tc.send(run, c); tc.send(run, c); assert len(c.sent) == 1 and c.video == b"video-bytes" and "TEST MODE" in c.sent[0]["text"]
    assert tc.sync(run, c) is None
    c.answer = {"status": "approved", "token": "old"}; assert tc.sync(run, c) is None                     # an answer for an older cut
    c.answer = {"status": "approved"}; run.path("final.mp4").write_bytes(b"other")
    with pytest.raises(approval.NotApproved): tc.sync(run, c)                                             # changed after it was sent
    run.path("final.mp4").write_bytes(b"video-bytes"); assert tc.sync(run, c)["status"] == "approved"
    assert read_json(run.path("publish.json"))["status"] == "shadow"


def test_cloud_cannot_swap_the_approver(reviewed):
    from services import telegram_cloud as tc
    run, c = reviewed(), FakeCloud(user="999"); tc.send(run, c); c.answer = {"status": "approved"}
    with pytest.raises(PermissionError): tc.sync(run, c)
    assert read_json(run.path("approval.json"))["status"] == "pending"
    new = reviewed(slug="bravo", user=""); assert tc.link(new.client, {"user": "42"}) and approval.allowed(new.client) == {"42"}
    with pytest.raises(PermissionError): tc.link(new.client, {"user": "43"})


def test_cloud_post_is_written_down_only_for_this_exact_video(reviewed):
    from services import telegram_cloud as tc
    run, c = reviewed(), FakeCloud(); tc.send(run, c); a = read_json(run.path("approval.json")); assert c.sent[0]["live"] and approval.full_caption(run) == c.sent[0]["caption"] and "Post karo" in c.sent[0]["text"]
    c.answer = {"status": "approved", "post": {"status": "published", "digest": "another", "permalink": "https://x"}}; tc.sync(run, c); assert not run.path("publish.json").exists() and not tc.finished(run, read_json(run.path("approval.json")))
    c.answer["post"] = {"status": "failed", "digest": a["digest"], "why": "no"}; tc.sync(run, c); assert run.data["steps"]["publisher"]["status"] == "failed"
    c.answer["post"] = {"status": "published", "digest": a["digest"], "permalink": "https://instagram.com/reel/y", "media_id": "m2", "posted": "2026-01-01T00:00:00Z"}; d = tc.sync(run, c)
    assert read_json(run.path("publish.json"))["permalink"].endswith("/y") and run.data["steps"]["publisher"]["status"] == "done" and tc.finished(run, d)
    ig = FakeIG(); instagram.publish(run, ig); assert not ig.posts          # the engine never posts it a second time


def test_cloud_post_for_a_later_time(reviewed):
    from datetime import datetime, timedelta
    from services import telegram_cloud as tc
    soon, day = datetime.now() + timedelta(days=2), "%Y-%m-%d %H:%M"
    run, c = reviewed(), FakeCloud()
    with pytest.raises(ValueError): tc.send(run, c, "2020-01-01 10:00")
    assert not c.sent; tc.send(run, c, soon.strftime(day)); assert c.sent[0]["post_at"].endswith("+05:30") and "apne aap post hogi" in c.sent[0]["text"]
    c.answer = {"status": "approved", "post": None}; a = tc.sync(run, c); assert a["status"] == "approved" and not tc.finished(run, a) and not run.path("publish.json").exists()
    c.answer = {"status": "rejected"}; a = tc.sync(run, c); assert tc.finished(run, a) and run.data["steps"]["publisher"]["status"] == "failed" and not run.path("publish.json").exists()      # stopped before its time
    run, c = reviewed(slug="bravo", mode="shadow"), FakeCloud(); tc.send(run, c, soon.strftime(day)); assert "post_at" not in c.sent[0] and "TEST MODE" in c.sent[0]["text"]


def test_a_video_too_big_for_telegram_is_never_sent(reviewed):
    from engine import approval as ap, render
    from services import telegram_cloud as tc
    assert int(render.film_x264(42)[render.film_x264(42).index("-maxrate") + 1][:-1]) * 42 / 8 < 45_000
    run, c = reviewed(), FakeCloud(); run.path("final.mp4").write_bytes(b"0" * 49_000_001); r = read_json(run.path("review.json")); write_json(run.path("review.json"), {**r, "digest": ap.digest(run)})
    with pytest.raises(ValueError, match="MB"): tc.send(run, c)
    assert not c.sent
