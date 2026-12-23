"""Sends the run to the online board the moment something changes. Only for watching: a failure here never stops a reel."""
import sys, time

_quiet_until = 0


def push(run):
    global _quiet_until
    url = run.client.settings.get("board_url", "")
    if not url or "claude.ai" in url or time.time() < _quiet_until: return False
    try:
        import requests
        from services.board import hosted_state
        key = run.client.secret("BOARD_KEY") or "proxy-injected"
        r = requests.post(url.rstrip("/") + "/api/push", json=hosted_state(run.client.slug), timeout=4, headers={"Authorization": f"Bearer {key}"})
        r.raise_for_status(); return True
    except Exception as e:
        _quiet_until = time.time() + 20      # do not slow the run down while the board is unreachable
        print("board not updated:", type(e).__name__, file=sys.stderr); return False
