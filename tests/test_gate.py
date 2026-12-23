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
