"""Publisher. Posts a reel to Instagram, only after approval.verify passes for that exact file, and never twice."""
import datetime as dt, os, time
from zoneinfo import ZoneInfo
import requests
from engine import approval
from engine.config import read_json, write_json
from engine.state import now


class PublishError(Exception):
    pass


class Api:
    def __init__(self, client, http=requests):
        self.http, self.token = http, client.secret("IG_ACCESS_TOKEN", True)
        self.user, self.ver = client.secret("IG_USER_ID", True), client.secret("GRAPH_API_VERSION") or "v22.0"
        self.base = f"https://{client.secret('IG_HOST') or 'graph.facebook.com'}/{self.ver}"

    def _json(self, r):
        try: d = r.json()
        except ValueError: d = {}
        if r.status_code >= 400 or "error" in d:
            e = d.get("error", {})       # never include the request: it carries the token
            raise PublishError(f"Instagram said: {e.get('message', 'HTTP ' + str(r.status_code))} (code {e.get('code')})")
        return d

    def get(self, path, **params):
        return self._json(self.http.get(f"{self.base}/{path}", params=params, headers={"Authorization": f"Bearer {self.token}"}, timeout=60))

    def post(self, path, **data):
        return self._json(self.http.post(f"{self.base}/{path}", data=data, headers={"Authorization": f"Bearer {self.token}"}, timeout=60))

    def upload(self, uri, path):
        with open(path, "rb") as f:
            return self._json(self.http.post(uri, data=f, timeout=600, headers={"Authorization": f"OAuth {self.token}", "offset": "0", "file_size": str(os.path.getsize(path))}))


def due(run, at=None):
    """True once the client's post time has come. A reel made for today never waits past today."""
    s = run.client.settings
    if not s.get("post_time"): return True
    tz = ZoneInfo(s["timezone"]); at = at or dt.datetime.now(tz); h, m = map(int, s["post_time"].split(":"))
    return at >= dt.datetime.combine(dt.date.fromisoformat(run.data["date"]), dt.time(h, m), tz)


class Lock:
    """One publisher per run at a time. A lock left by a crash is cleared after 30 minutes."""
    def __init__(self, run): self.p = run.path("publish.lock")

    def __enter__(self):
        if self.p.exists() and time.time() - self.p.stat().st_mtime > 1800: self.p.unlink()
        try: os.close(os.open(self.p, os.O_CREAT | os.O_EXCL))
        except FileExistsError: raise PublishError("another publisher is working on this reel")

    def __exit__(self, *a): self.p.unlink(missing_ok=True)


def publish(run, api=None, wait=5, tries=60):
    """Returns the ledger (publish.json). Safe to call again after a crash at any point."""
    a = approval.verify(run); led_p = run.path("publish.json"); led = read_json(led_p, {})
    if led.get("status") == "published": return led
    if run.client.settings["publish_mode"] != "live":
        led = {"status": "shadow", "digest": a["digest"], "at": now()}; write_json(led_p, led)
        run.step("publisher", "skipped", "shadow mode: not posted"); return led
    with Lock(run):
        api = api or Api(run.client); save = lambda **k: (led.update(k, at=now()), write_json(led_p, led))
        if led.get("digest") != a["digest"]:
            if led.get("status") == "publishing": raise PublishError("an earlier cut may already be live. Check Instagram, then delete publish.json.")
            led.clear(); save(digest=a["digest"], status="new")
        run.step("publisher", "working", "posting to Instagram")
        try:
            code = api.get(led["container"], fields="status_code").get("status_code") if led.get("container") else None
            if code == "PUBLISHED": return _finish(run, api, led, save, None)
            if led.get("status") == "publishing" and code != "FINISHED":
                raise PublishError(f"the last try stopped while posting and Instagram says {code}. Check the page before trying again.")
            if code not in ("FINISHED", "IN_PROGRESS"):
                c = api.post(f"{api.user}/media", media_type="REELS", upload_type="resumable", caption=approval.full_caption(run), share_to_feed="true")
                save(container=c["id"], status="uploading")
                api.upload(c.get("uri") or f"https://rupload.facebook.com/ig-api-upload/{api.ver}/{c['id']}", run.path("final.mp4"))
                save(status="uploaded")
            for _ in range(tries):
                code = api.get(led["container"], fields="status_code").get("status_code")
                if code != "IN_PROGRESS": break
                time.sleep(wait)
            if code == "PUBLISHED": return _finish(run, api, led, save, None)
            if code != "FINISHED": raise PublishError(f"Instagram could not process the video ({code})")
            approval.verify(run)                 # last look: nothing changed while we waited
            save(status="publishing")            # written BEFORE the call, so a crash here is noticed
            return _finish(run, api, led, save, api.post(f"{api.user}/media_publish", creation_id=led["container"])["id"])
        except Exception as e:
            run.step("publisher", "failed", str(e)); raise


def _finish(run, api, led, save, media_id):
    if media_id is None:     # crash recovery: find what was posted by its caption
        cap = approval.full_caption(run)
        media_id = next((m["id"] for m in api.get(f"{api.user}/media", fields="id,caption", limit=10).get("data", []) if m.get("caption", "").strip() == cap), None)
    link = None
    if media_id:
        try: link = api.get(media_id, fields="permalink").get("permalink")
        except PublishError: pass
    save(status="published", media_id=media_id, permalink=link)
    run.step("publisher", "done", link or "posted"); return led
