"""Sends the run to the online board the moment something changes. Only for watching: a failure here never stops a reel."""
import sys, time
from . import making
from .config import write_json

_quiet_until = 0


def push(run):
    global _quiet_until
    url = run.client.settings.get("board_url", "")
    if not url or "claude.ai" in url or time.time() < _quiet_until: return False
    try:
        import requests
        from services.board import hosted_state
        from services.meeting import facts
        key = run.client.secret("BOARD_KEY") or "proxy-injected"
        url, head = url.rstrip("/"), {"Authorization": f"Bearer {key}"}; clip(run, url, head)
        r = requests.post(url + "/api/push", json={**hosted_state(run.client.slug), "meeting": facts(run.client)}, timeout=4, headers=head)
        r.raise_for_status(); return True
    except Exception as e:
        _quiet_until = time.time() + 20      # do not slow the run down while the board is unreachable
        print("board not updated:", type(e).__name__, file=sys.stderr); return False


def clip(run, url, head):
    """The growing video of the reel goes ahead of the news about it."""
    if not run.path("timeline.json").exists() or run.data["steps"]["voiceover"]["status"] != "done": return
    import requests
    try:
        m = making.refresh(run)
        if not m.get("v") or m.get("sent") == m["v"]: return
        requests.post(url + "/api/clip", params={"client": run.client.slug, "v": m["v"], "keep": int(not m["src"].startswith("frames"))}, data=run.path("making.mp4").read_bytes(), timeout=12, headers={**head, "Content-Type": "video/mp4"}).raise_for_status()
        write_json(run.path("making.json"), {**m, "sent": m["v"]})
    except Exception as e: print("video for the board not sent:", type(e).__name__, file=sys.stderr)


WORK = {"strategist": "Page ki study", "researcher": "Research", "competitor": "Doosron ki viral reels", "validator": "Topic chunna", "script-writer": "Script", "voiceover": "Awaaz", "motion": "Video", "sfx": "Sound effects",
        "music": "Music", "reviewer": "Quality check", "approval": "Aapka Approve", "publisher": "Post karna", "analyst": "Result dekhna"}


def summary(run):
    """The whole run in one short message. The same message is updated in place, so the phone does not ring for every step."""
    st = run.data["steps"]; mark = {"done": "✅", "working": "⏳", "failed": "⚠️", "paused": "⏸"}; lines = []
    from .monitor import TEAM
    for i, name in WORK.items():
        s = st[i]
        if s["status"] == "skipped" or (s["status"] == "next" and i in ("publisher", "analyst")): continue
        lines.append(f"{mark.get(s['status'], '▫️')} {TEAM[i]['name'] + ': ' if i in TEAM else ''}{name}" + (" (chal raha hai)" if s["status"] == "working" and i != "approval" else " (roka hua)" if s["status"] == "paused" else " (theek ho raha hai)" if s["status"] == "failed" else ""))
    return "\n".join(["🎬 Aapki agli reel", "", *lines, "", f"Live dekho: {run.client.settings.get('public_url') or run.client.settings['board_url']}"])


def note(run):
    """The progress message in Telegram. Like the board it is only for watching: it can never stop a reel."""
    s = run.client.settings; url = s.get("board_url", "")
    if not s.get("telegram_updates", True) or not url or "claude.ai" in url or time.time() < _quiet_until: return False
    try:
        import requests
        return requests.post(url.rstrip("/") + "/api/telegram/note", json={"client": run.client.slug, "live": True, "run": run.id, "text": summary(run)}, timeout=6, headers={"Authorization": f"Bearer {run.client.secret('BOARD_KEY') or 'proxy-injected'}"}).ok
    except Exception as e:
        print("Telegram not updated:", type(e).__name__, file=sys.stderr); return False
