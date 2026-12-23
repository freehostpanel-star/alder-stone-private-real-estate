"""Pulls real results from Instagram into memory/performance.json and performance.md.   python -m services.insights --client NAME"""
import argparse, statistics
from engine.config import Client, read_json, write_json
from engine.state import now
from .instagram import Api, PublishError

METRICS = ["views", "reach", "likes", "comments", "saved", "shares", "ig_reels_avg_watch_time", "reels_skip_rate"]


def media_metrics(api, mid):
    """Asks for all at once; if Instagram rejects one name, asks one by one and keeps what works."""
    read = lambda d: {m["name"]: m["values"][0]["value"] if m.get("values") else m.get("total_value", {}).get("value") for m in d.get("data", [])}
    try: return read(api.get(f"{mid}/insights", metric=",".join(METRICS)))
    except PublishError:
        out = {}
        for m in METRICS:
            try: out.update(read(api.get(f"{mid}/insights", metric=m)))
            except PublishError: pass
        return out


def pull(client, api=None):
    api = api or Api(client); prof = api.get(api.user, fields="username,name,followers_count,follows_count,media_count"); posts = []
    for p in sorted(client.runs.glob("*/publish.json"), reverse=True)[:30]:
        led = read_json(p)
        if led.get("status") == "published" and led.get("media_id"):
            s = read_json(p.parent / "script.json", {})
            posts.append({"run": p.parent.name, "title": s.get("title"), "hook": (s.get("hooks") or [None])[0], "permalink": led.get("permalink"), **media_metrics(api, led["media_id"])})
    d = {"at": now(), "profile": prof, "posts": posts}; write_json(client.dir / "memory" / "performance.json", d)
    med = statistics.median([p["views"] for p in posts if p.get("views")] or [0]); v = lambda x: "-" if x is None else x
    md = ["# Performance", "", f"Updated {d['at'][:16]} UTC. Followers: {prof.get('followers_count', '-')}. Middle reel: {med:g} views.", "",
          "| Reel | Views | vs middle | Saves | Shares | Comments | Avg watch (s) | Skipped in 3 s |", "|---|---|---|---|---|---|---|---|"]
    for p in sorted(posts, key=lambda p: -(p.get("views") or 0)):
        w = p.get("ig_reels_avg_watch_time")
        md.append(f"| {p['title']} | {v(p.get('views'))} | {round(p['views'] / med, 1) if med and p.get('views') else '-'}x | {v(p.get('saved'))} | {v(p.get('shares'))} | {v(p.get('comments'))} | {'-' if w is None else round(w / 1000, 1)} | {v(p.get('reels_skip_rate'))} |")
    (client.dir / "memory" / "performance.md").write_text("\n".join(md) + "\n", encoding="utf-8"); return d


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__); ap.add_argument("--client", required=True)
    print(len(pull(Client(ap.parse_args().client))["posts"]), "reels updated")
