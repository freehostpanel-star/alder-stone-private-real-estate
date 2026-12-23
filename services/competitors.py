"""Finds competitor videos doing better than usual, using official APIs only.   python -m services.competitors --client NAME"""
import argparse, csv, datetime as dt, re, statistics
import requests
from engine.config import Client
from .instagram import Api, PublishError

FIELDS = ["platform", "account", "outlier", "views", "likes", "comments", "posted", "title", "link"]


def accounts(client):
    p = client.dir / "research" / "competitors.md"; out = {"instagram": [], "youtube": []}
    for l in p.read_text(encoding="utf-8").splitlines() if p.exists() else []:
        m = re.match(r"^\s*-?\s*(instagram|youtube)\s*:\s*@?([\w.\-]+)", l, re.I)
        if m: out[m[1].lower()].append(m[2])
    return out


def instagram(client, name, api=None):
    api = api or Api(client)
    f = "username,followers_count,media.limit(30){caption,like_count,comments_count,view_count,media_product_type,permalink,timestamp}"
    d = api.get(api.user, fields=f"business_discovery.username({name}){{{f}}}")["business_discovery"]
    return [{"platform": "instagram", "account": name, "views": m.get("view_count"), "likes": m.get("like_count"), "comments": m.get("comments_count"),
             "posted": m["timestamp"][:10], "title": (m.get("caption") or "").split("\n")[0][:120], "link": m.get("permalink")}
            for m in d.get("media", {}).get("data", []) if m.get("media_product_type") in (None, "REELS")]


def youtube(client, name, http=requests):
    key = client.secret("YOUTUBE_API_KEY", True)
    def get(path, **q):
        r = http.get(f"https://www.googleapis.com/youtube/v3/{path}", params={**q, "key": key}, timeout=30); d = r.json()
        if "error" in d: raise PublishError("YouTube said: " + d["error"].get("message", "error"))
        return d.get("items", [])
    ch = get("channels", part="contentDetails", forHandle=name)
    if not ch: raise PublishError(f"no YouTube channel @{name}")
    ids = [i["contentDetails"]["videoId"] for i in get("playlistItems", part="contentDetails", maxResults=30, playlistId=ch[0]["contentDetails"]["relatedPlaylists"]["uploads"])]
    n = lambda v, k: int(v["statistics"][k]) if k in v["statistics"] else None
    return [{"platform": "youtube", "account": name, "views": n(v, "viewCount"), "likes": n(v, "likeCount"), "comments": n(v, "commentCount"),
             "posted": v["snippet"]["publishedAt"][:10], "title": v["snippet"]["title"], "link": f"https://youtu.be/{v['id']}"} for v in get("videos", part="snippet,statistics", id=",".join(ids))]


def outliers(rows, days=30, today=None):
    """outlier = how many times the account's own middle result. 1 is normal for them, 3+ is worth studying."""
    key = "views" if any(r.get("views") for r in rows) else "likes"
    med = statistics.median([r[key] for r in rows if r.get(key)] or [0]); since = ((today or dt.date.today()) - dt.timedelta(days=days)).isoformat()
    return [{**r, "outlier": round((r.get(key) or 0) / med, 1) if med else 0} for r in rows if r["posted"] >= since]


def collect(client):
    rows, errors = [], []
    for platform, names in accounts(client).items():
        for n in names:
            try: rows += outliers(globals()[platform](client, n))
            except (PublishError, RuntimeError, requests.RequestException) as e: errors.append(f"{platform} {n}: {type(e).__name__ if isinstance(e, requests.RequestException) else e}")
    rows.sort(key=lambda r: -r["outlier"])
    with open(client.dir / "research" / "swipe-file.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, FIELDS); w.writeheader(); w.writerows(rows)
    return rows, errors


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__); ap.add_argument("--client", required=True); rows, errors = collect(Client(ap.parse_args().client))
    print(len(rows), "videos saved to research/swipe-file.csv")
    for r in rows[:10]: print(f"{r['outlier']}x", r["account"], r["title"][:70], r["link"])
    for e in errors: print("SKIPPED", e)
