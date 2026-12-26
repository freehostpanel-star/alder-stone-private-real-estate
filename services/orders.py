"""The team's hourly look.   python -m services.orders look --client NAME | taken|done --client NAME --id ID [--note "short result"]
look: posts a reel whose approved time has come, fetches the answer to a reel that waits, and prints what the owner asked for (box on the
board, or a message to the bot). Prints only "nothing new" when there is nothing to do. An order can start work; it never approves or posts."""
import argparse
import json
import sys

from engine.config import Client, read_json
from engine.state import Run
from services.telegram_cloud import Cloud, sync


def call(c, cloud, method, path, **k):
    r = cloud.http.request(method, c.settings["board_url"].rstrip("/") + path, timeout=k.pop("timeout", 60), headers={"Authorization": f"Bearer {c.secret('BOARD_KEY', True)}"}, **k)
    d = r.json() if "json" in r.headers.get("content-type", "") else {}
    if r.status_code >= 400: raise RuntimeError(d.get("error") or f"the board said {r.status_code}")
    return d


def look(c, cloud):
    out = [{"posted": x} for x in call(c, cloud, "POST", "/api/due", timeout=290)["posted"]]
    st = cloud(f"status?client={c.slug}")
    for name in st.get("runs") or ([st["decision"]["run"]] if st.get("decision") else []):          # more than one reel may wait side by side
        if not (c.runs / name / "approval.json").exists(): continue
        run = Run(c, name); state = lambda: ((read_json(run.path("approval.json")) or {}).get("status"), run.data["steps"]["publisher"]["status"]); old = state(); a = sync(run, cloud); run = Run(c, name)
        if state() != old: out.append({"reel": run.id, "answer": a["status"], "note": a.get("note") or "", "publisher": run.data["steps"]["publisher"]["status"], "link": (read_json(run.path("publish.json")) or {}).get("permalink")})
    return out + [{"order": o} for o in call(c, cloud, "GET", f"/api/orders/team?client={c.slug}")["orders"]]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument("cmd", choices=["look", "taken", "done"]); ap.add_argument("--client", required=True); ap.add_argument("--id"); ap.add_argument("--note", default=""); a = ap.parse_args()
    c = Client(a.client); cloud = Cloud(c)
    if a.cmd == "look": print("\n".join(json.dumps(x, ensure_ascii=False) for x in look(c, cloud)) or "nothing new"); return 0
    if not a.id: ap.error("--id is needed")
    o = call(c, cloud, "POST", f"/api/orders/team?client={c.slug}", json={"id": a.id, "status": a.cmd, "note": a.note})
    cloud("note", json={"client": c.slug, "text": f"{'Team ne kaam shuru kar diya' if a.cmd == 'taken' else 'Ho gaya'}: \"{o['text'][:200]}\"" + (f"\n\n{a.note}" if a.note else "")}); print(a.cmd); return 0


if __name__ == "__main__": sys.exit(main())
