"""Comments, messages and the bio, for the inbox agent.   python -m services.inbox read|drafts|bio --client NAME
read: what waits for an answer, into clients/NAME/inbox/waiting.json. drafts: the agent's replies.json goes to Telegram, one card per person.
bio: the agent's bio.json goes to Telegram with a copy button. Nothing is sent to Instagram from here: only a tap in Telegram does that."""
import argparse
import requests
from engine.config import Client, read_json, write_json


def board(c, what, d=None, http=requests):
    r = http.post(c.settings["board_url"].rstrip("/") + "/api/inbox/" + what, timeout=120, json={"client": c.slug, **(d or {})}, headers={"Authorization": f"Bearer {c.secret('BOARD_KEY') or 'proxy-injected'}"})
    j = r.json()
    if r.status_code >= 400: raise SystemExit(f"the board said: {j.get('error')}")
    return j


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument("cmd", choices=["read", "drafts", "bio"]); ap.add_argument("--client", required=True); ap.add_argument("--text", default=""); a = ap.parse_args()
    c = Client(a.client); d = c.dir / "inbox"; d.mkdir(exist_ok=True)
    if a.cmd == "read":
        board(c, "mark", {"status": "working", "doing": "Comments aur DM padh rahi hoon"}); r = board(c, "read"); write_json(d / "waiting.json", r); n = lambda k: sum(x["kind"] == k for x in r["items"])
        print(f"waiting: {n('comment')} comments, {n('message')} messages | already in Telegram: {sum(x['drafted'] for x in r['items'])}"); [print(f"could not read {k}: {v}") for k, v in r["miss"].items()]
        if not r["items"]: board(c, "mark", {"status": "idle"})
        return
    f = d / ("replies.json" if a.cmd == "drafts" else "bio.json"); x = read_json(f)
    if not x: raise SystemExit(f"{f.name} is missing: the inbox agent writes it first")
    print(board(c, "drafts", {"replies": x, "intro": a.text}) if a.cmd == "drafts" else board(c, "bio", x)); f.rename(f.with_name("last-" + f.name))


if __name__ == "__main__": main()
