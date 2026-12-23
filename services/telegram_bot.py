"""Approval bot. Sends each finished reel, takes Approve / Change / Reject, then hands approved reels to the publisher.
   python -m services.telegram_bot          one program serves every client. It stays running."""
import collections, json, sys, time
import requests
from engine import approval
from engine.config import all_clients, read_json, write_json
from engine.state import Run
from . import instagram


class Tg:
    def __init__(self, token, http=requests): self.url, self.http = f"https://api.telegram.org/bot{token}/", http

    def __call__(self, method, files=None, wait=60, **data):
        try: d = self.http.post(self.url + method, data=data if files else None, json=None if files else data, files=files, timeout=wait).json()
        except requests.RequestException as e: raise RuntimeError(f"Telegram {method}: {type(e).__name__}") from None   # the URL holds the token
        if not d.get("ok"): raise RuntimeError(f"Telegram {method}: {d.get('description')}")
        return d["result"]


def open_runs(clients):
    for c in clients:
        for p in sorted(c.runs.glob("*/approval.json")) if c.runs.exists() else []:
            yield Run(c, p.parent.name), read_json(p)


def send_pending(tg, clients):
    for run, a in open_runs(clients):
        if a["status"] != "pending" or a.get("message_id"): continue
        tl = read_json(run.path("timeline.json")); text = f"{run.client.brand.get('name', run.client.slug)}: {read_json(run.path('script.json'))['title']} ({tl['duration']:.0f}s)\n\n{approval.full_caption(run)}"
        if a.get("open_issues"): text = "Still open after the fix rounds:\n- " + "\n- ".join(a["open_issues"][:5]) + "\n\n" + text
        if run.client.settings["publish_mode"] != "live": text = "TEST MODE: approving will not post.\n\n" + text
        keys = {"inline_keyboard": [[{"text": t, "callback_data": f"{k}:{a['token']}"} for t, k in (("Approve", "ok"), ("Change", "ch"), ("Reject", "no"))]]}
        with open(run.path("final.mp4"), "rb") as f:
            m = tg("sendVideo", files={"video": ("reel.mp4", f, "video/mp4")}, wait=300, chat_id=run.client.secret("TELEGRAM_CHAT_ID", True), caption=text[:1020], reply_markup=json.dumps(keys), supports_streaming="true")
        write_json(run.path("approval.json"), {**a, "message_id": m["message_id"]})


def find(clients, chat, **want):
    """The run a tap or reply belongs to. The chat must be that client's own chat."""
    k, v = next(iter(want.items()))
    return next((r for r, a in open_runs(clients) if a.get(k) == v and str(chat) == r.client.secret("TELEGRAM_CHAT_ID")), None)


def handle(tg, clients, u):
    if q := u.get("callback_query"):
        say = lambda t: tg("answerCallbackQuery", callback_query_id=q["id"], text=t[:190], show_alert=True)
        act, _, token = q.get("data", "").partition(":"); chat = q.get("message", {}).get("chat", {}).get("id"); run = find(clients, chat, token=token)
        if not run: return say("This one is no longer waiting.")
        if str(q["from"]["id"]) not in approval.allowed(run.client): return say("You are not on the approver list.")
        if act == "ch":
            say("Reply to the video with what to change."); return
        try: approval.decide(run, {"ok": "approved", "no": "rejected"}[act], q["from"]["id"])
        except (approval.NotApproved, PermissionError, KeyError) as e: return say(str(e))
        live = run.client.settings["publish_mode"] == "live"
        say("Rejected. Nothing will be posted." if act == "no" else f"Approved. Posting at {run.client.settings.get('post_time') or 'once'}." if live else "Approved. Test mode, so nothing is posted.")
    elif (m := u.get("message")) and m.get("reply_to_message") and m.get("text"):
        run = find(clients, m["chat"]["id"], message_id=m["reply_to_message"]["message_id"])
        if not run or str(m.get("from", {}).get("id")) not in approval.allowed(run.client): return
        try: approval.decide(run, "changes", m["from"]["id"], m["text"][:1000])
        except approval.NotApproved as e: return tg("sendMessage", chat_id=m["chat"]["id"], text=str(e))
        tg("sendMessage", chat_id=m["chat"]["id"], text="Saved. The new version will come here for approval.")


def publish_due(tg, clients, tried):
    for run, a in open_runs(clients):
        if a["status"] != "approved" or not instagram.due(run) or run.data["steps"]["publisher"]["status"] in ("done", "skipped"): continue
        n, last = tried[run.dir]
        if n >= 3 or time.time() - last < 300: continue      # three tries, five minutes apart, then a person looks
        tried[run.dir] = (n + 1, time.time())
        try:
            led = instagram.publish(run)
            text = f"Posted: {led.get('permalink') or 'live on Instagram'}" if led["status"] == "published" else None
        except Exception as e: text = f"Not posted ({run.id}): {e}" + ("\nI stopped trying." if n == 2 else "")
        if text: tg("sendMessage", chat_id=run.client.secret("TELEGRAM_CHAT_ID", True), text=text)


def main():
    groups = collections.defaultdict(list)
    for c in all_clients():
        if t := c.secret("TELEGRAM_BOT_TOKEN"): groups[t].append(c.slug)
    if not groups: sys.exit("No client has TELEGRAM_BOT_TOKEN in its .env yet.")
    bots = [[Tg(t), names, 0] for t, names in groups.items()]; tried = collections.defaultdict(lambda: (0, 0)); print("bot running for:", ", ".join(sum(groups.values(), [])))
    while True:
        for b in bots:
            tg, names, offset = b
            try:
                clients = [c for c in all_clients() if c.slug in names]     # re-read, so settings changes apply at once
                send_pending(tg, clients)
                for u in tg("getUpdates", wait=70, timeout=20 if len(bots) == 1 else 2, offset=offset, **{"allowed_updates": ["message", "callback_query"]}):
                    b[2] = offset = u["update_id"] + 1
                    handle(tg, clients, u)
                publish_due(tg, clients, tried)
            except requests.RequestException as e: print("network:", type(e).__name__); time.sleep(10)
            except Exception as e: print("error:", e); time.sleep(5)


if __name__ == "__main__":
    main()
