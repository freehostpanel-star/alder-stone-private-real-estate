"""Live board. Shows only what is really in the run files.   python -m services.board   then open http://127.0.0.1:8765
   python -m services.board --client NAME --export DIR     writes page.html and state.json for the board on claude.ai"""
import argparse, base64, csv, datetime as dt, functools, json, mimetypes, pathlib, re, statistics, subprocess, wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse
import numpy as np
from engine.config import ROOT, Client, all_clients, read_json, write_json
from engine.state import IDS, STEPS, Run, now

READS = {"strategist": "context/instagram-page.md", "researcher": "context/audience.md", "competitor": "research/competitors.md", "validator": "context/priorities.md", "script-writer": "brand/brand-voice.md",
         "voiceover": "brand/brand-voice.md", "motion": "brand/editing-style.md", "sfx": "brand/sound-rules.md", "music": "brand/sound-rules.md",
         "reviewer": "brand/review-checklist.md", "approval": "brand/review-checklist.md", "publisher": "context/offers.md", "analyst": "memory/learnings.md"}
FOLDERS = {"context": "*.md", "brand": "*.md", "research": "*.*", "memory": "*.*"}


@functools.lru_cache(16)
def wave_bars(path, mtime, n=28):
    with wave.open(path) as w: x = np.abs(np.frombuffer(w.readframes(w.getnframes()), "<i2").astype(float))
    k = max(1, len(x) // n); b = x[:k * n].reshape(-1, k).mean(1); return [round(float(v), 2) for v in b / (b.max() or 1)]


def details(run):
    """One small piece of real output per agent. Missing file = nothing shown."""
    out, st = {}, run.data["steps"]; done = lambda s: st[s]["status"] in ("done", "failed")
    r = lambda name, d=None: read_json(run.path(name), d); sp, tl = r("script.json"), r("timeline.json")
    if (p := r("page-plan.json")) and done("strategist"): out["strategist"] = {"text": f"{len(p['findings'])} findings, {len(p['optimize'])} fixes"}
    if (t := r("topics.json")) is not None:
        out["researcher"] = {"text": f"{len(t)} topics"}; w = run.client.settings["topic_weights"]
        s = sorted((sum(w[k] * x["scores"].get(k, 0) for k in w) / sum(w.values()) for x in t if x.get("scores")), reverse=True)
        if s and done("validator"): out["validator"] = {"meters": [round(v, 1) for v in s[:4]]}
    f = run.client.dir / "research" / "swipe-file.csv"
    if f.exists() and (rows := list(csv.DictReader(f.open(encoding="utf-8")))): out["competitor"] = {"bars": [float(x["outlier"] or 0) for x in rows[:16]], "text": f"best {rows[0]['outlier']}x"}
    if sp and done("script-writer"): out["script-writer"] = {"quote": sp["hooks"][0]}
    v = run.path("voice.wav")
    if v.exists() and done("voiceover"): out["voiceover"] = {"bars": wave_bars(str(v), v.stat().st_mtime), "text": f"{tl['duration']:.0f} s"}
    if run.path("cover.jpg").exists() and done("motion"): out["motion"] = {"image": f"/cover?client={run.client.slug}&run={run.id}"}
    if (c := r("cues.json")) and done("sfx"): out["sfx"] = {"ticks": [round(q["t"] / c["duration"], 3) for q in c["cues"]], "text": f"{len(c['cues'])} effects"}
    if (l := r("levels.json")) and done("music") and l["voice_over_bed_db"] is not None: out["music"] = {"text": f"voice {l['voice_over_bed_db']} dB louder"}
    if (rv := r("review.json")) and done("reviewer"): out["reviewer"] = {"badge": "Pass" if rv["verdict"] == "pass" else f"{len(rv['issues'])} to fix", "good": rv["verdict"] == "pass"}
    if a := r("approval.json"): out["approval"] = {"badge": {"pending": "Post it?", "approved": "Yes", "rejected": "No", "changes": "Change"}[a["status"]], "good": a["status"] == "approved"}
    if p := r("publish.json"): out["publisher"] = {"badge": {"published": "Live", "shadow": "Test mode"}.get(p["status"], p["status"]), "good": p["status"] == "published", "link": p.get("permalink")}
    return out


def studio(run):
    """The reel as it stands: words, voice, picture, effects and music on one time line. A part shows only when its agent has made it."""
    st = run.data["steps"]; done = lambda s: st[s]["status"] in ("done", "failed"); r = lambda name: read_json(run.path(name)); sp, tl = r("script.json"), r("timeline.json")
    if not sp or not done("script-writer"): return None
    out = {"hook": sp["hooks"][0]}
    if not tl or not done("voiceover"): return {**out, "words": [{"cap": l["cap"]} for s in sp["scenes"] for l in s.get("lines", [])]}
    v = run.path("voice.wav"); out |= {"duration": tl["duration"], "words": [{k: l[k] for k in ("start", "end", "cap")} for l in tl["lines"]], "scenes": [round(s["start"], 2) for s in tl["scenes"]]}
    if v.exists(): out["voice"] = wave_bars(str(v), v.stat().st_mtime, 140)
    m = r("making.json") or {}
    if m.get("sent") and st["motion"]["status"] in ("working", "done", "failed"): out |= {"clip": {"v": m["sent"], "sound": m["sound"], "spans": m["spans"]}, "strip": m.get("strip")}
    if (c := r("cues.json")) and done("sfx"): out["effects"] = [{"t": round(q["t"], 2), "sound": q["sound"]} for q in c["cues"]]
    if (l := r("levels.json")) and done("music"): out["music"] = l.get("music") or []
    return out


def page(c):
    """The connected Instagram page, as last read, with the newest plan of the page agent."""
    p = read_json(c.dir / "memory" / "page.json")
    if not p: return None
    plans = sorted(c.runs.glob("*/page-plan.json"), key=lambda f: f.stat().st_mtime) if c.runs.exists() else []; plan = read_json(plans[-1]) if plans else {}
    keep = lambda rows: [{k: x.get(k) for k in ("id", "kind", "likes", "comments", "views", "link", "pic", "times")} | {"text": str(x.get("text") or "")[:90], "shares": (x.get("deep") or {}).get("shares")} for x in rows]
    return {"at": p["at"], "who": p["who"], "facts": p["facts"], "heard": len(p.get("comments") or []), "best": keep(p["best"]), "latest": keep(p.get("latest") or []),
            "goal": next((x["answer"] for x in read_json(c.dir / "memory" / "answers.json") or [] if x["id"] == "goal"), None), "audience": {k: str((plan.get("audience") or {}).get(k) or "")[:300] for k in ("who", "why", "where")} if plan.get("audience") else None, "plan": {k: re.split(r"(?<=[.!?])\s", str((plan.get("goal_plan") or {}).get(k) or ""))[0][:200].rstrip(".") for k in ("goal", "watch", "now", "next")} if plan.get("goal_plan") else None, "summary": plan.get("summary"), "optimize": [{k: str(o.get(k) or "")[:400] for k in ("do", "why", "paste")} for o in (plan.get("optimize") or []) if not o.get("private")][:5]}


# what the owner told us stays between us: a client may be looking at the board
PRIVATE = re.compile(r"\bthe owner\b|\(owner|owner on telegram|owner's", re.I)


def state(slug=None):
    cs = all_clients(); c = next((x for x in cs if x.slug == slug), cs[0] if cs else None)
    if not c: return {"clients": []}
    run = Run.latest(c); perf = read_json(c.dir / "memory" / "performance.json"); b = c.brand; posts = (perf or {}).get("posts", [])
    out = {"clients": [x.slug for x in cs], "client": c.slug, "brand": {k: b.get(k) for k in ("name", "handle", "website", "colors")}, "mode": c.settings["publish_mode"], "profile": (perf or {}).get("profile"),
           "logo": next((f"/logo?client={c.slug}" for k in ("logo_mark", "logo_light") if b.get(k) and (c.dir / b[k]).exists()), None),
           "files": {d: sorted(p.name for p in (c.dir / d).glob(g) if p.is_file()) for d, g in FOLDERS.items()}, "run": None, "page": page(c)}
    views = {p["run"]: p.get("views") for p in posts}; seen = [p.get("views") for p in posts if p.get("views")]
    dirs = sorted(c.runs.glob("*/run.json"), key=lambda p: read_json(p)["created"], reverse=True) if c.runs.exists() else []
    out["reels"] = [{"title": (read_json(p.parent / "script.json") or {}).get("title", p.parent.name), "cover": f"/cover?client={c.slug}&run={p.parent.name}", "views": views.get(p.parent.name), "posted": (read_json(p.parent / "publish.json") or {}).get("status") == "published"} for p in dirs if (p.parent / "cover.jpg").exists()][:9]
    out["totals"] = {k: sum(p.get(k) or 0 for p in posts) for k in ("views", "saved", "shares", "comments")} if posts else None
    if run:
        d = run.data; out["synced"] = dt.datetime.fromtimestamp((run.dir / "run.json").stat().st_mtime, dt.timezone.utc).isoformat()
        cur = next((s for s in IDS if d["steps"][s]["status"] == "working"), None)
        out["run"] = {"id": run.id, "round": d["fix_round"], "steps": d["steps"], "current": cur, "next": run.next_step(), "events": run.events(250), "details": details(run), "studio": studio(run), "monitor": d.get("monitor"),
                      "files": sorted(p.name for p in run.dir.iterdir() if p.name in {s[2] for s in STEPS} | {"timeline.json", "cues.json", "script.json"})}
        if seen: out["run"]["details"]["analyst"] = {"text": f"middle reel {statistics.median(seen):,.0f} views"}
    look = READS[(run and (out["run"]["current"] or out["run"]["next"])) or "analyst"]; f = c.dir / look
    out["reading"] = {"file": look, "text": "\n".join([x for x in f.read_text(encoding="utf-8").splitlines() if not PRIVATE.search(x)][:9]) if f.exists() else ""}
    return out


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def send(self, body, kind, code=200):
        self.send_response(code); self.send_header("Content-Type", kind); self.send_header("Content-Length", str(len(body))); self.send_header("Cache-Control", "no-store"); self.end_headers(); self.wfile.write(body)

    def do_GET(self):
        if self.headers.get("Host", "").split(":")[0] not in ("127.0.0.1", "localhost"): return self.send(b"local only", "text/plain", 403)
        u = urlparse(self.path); q = {k: v[0] for k, v in parse_qs(u.query).items()}; f = None
        try:
            if u.path == "/": return self.send((ROOT / "dashboard" / "index.html").read_bytes(), "text/html; charset=utf-8")
            if u.path == "/api/state": return self.send(json.dumps(state(q.get("client")), ensure_ascii=False).encode(), "application/json")
            if u.path == "/cover": f = Run(Client(q["client"]), q["run"]).path("cover.jpg")
            if u.path == "/studio.js": return self.send((ROOT / "dashboard" / "studio.js").read_bytes(), "text/javascript; charset=utf-8")
            if u.path == "/api/clip": f = Run.latest(Client(q["client"])).path("making.mp4")
            if u.path == "/logo": c = Client(q["client"]); f = c.dir / (c.brand.get("logo_mark") if (c.dir / (c.brand.get("logo_mark") or "-")).is_file() else c.brand["logo_light"])
            if u.path.startswith("/fonts/"): f = next((p for p in (ROOT / "engine" / "assets" / "fonts").iterdir() if p.name == u.path[7:]), None)
            if f and f.is_file(): return self.send(f.read_bytes(), mimetypes.guess_type(f.name)[0] or "font/ttf")
        except (KeyError, ValueError, FileNotFoundError): pass
        except BrokenPipeError: return
        self.send(b"not found", "text/plain", 404)


def data_uri(path, width=None):
    """Small copy of an image inside the text, because the hosted page cannot reach this computer."""
    if width: body, kind = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-vf", f"scale={width}:-1", "-q:v", "7", "-f", "mjpeg", "-"], capture_output=True, check=True).stdout, "image/jpeg"
    else: body, kind = path.read_bytes(), mimetypes.guess_type(path.name)[0]
    return f"data:{kind};base64," + base64.b64encode(body).decode()


@functools.lru_cache(32)
def small_cover(path, mtime):
    return data_uri(pathlib.Path(path), 210)


def hosted_state(slug):
    """The same state as the local board, with pictures inside it, for a page that cannot reach this computer."""
    c = Client(slug); d = state(slug); d["synced"] = now(); d["clients"] = [slug]
    cover = lambda url: (lambda p: small_cover(str(p), p.stat().st_mtime))(c.runs / parse_qs(urlparse(url).query)["run"][0] / "cover.jpg")
    for r in d["reels"]: r["cover"] = cover(r["cover"])
    m = (d["run"] or {"details": {}})["details"].get("motion")
    if m: m["image"] = cover(m["image"])
    if d["logo"]: d["logo"] = data_uri(next(c.dir / c.brand[k] for k in ("logo_mark", "logo_light") if c.brand.get(k) and (c.dir / c.brand[k]).exists()))
    return d


def export(slug, folder):
    """state.json goes to the claude.ai page's database as boards/NAME. page.html is the page itself."""
    out = pathlib.Path(folder); out.mkdir(parents=True, exist_ok=True); write_json(out / "state.json", hosted_state(slug))
    page = re.sub(r"@font-face\{[^}]*\}\n?", "", (ROOT / "dashboard" / "index.html").read_text(encoding="utf-8"))
    link = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600&family=Unbounded:wght@400..800&family=Urbanist:wght@400..800&display=swap">'
    (out / "page.html").write_text(page.replace("<style>", link + "\n<style>", 1), encoding="utf-8")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__); ap.add_argument("--port", type=int, default=8765); ap.add_argument("--client"); ap.add_argument("--export"); a = ap.parse_args()
    if a.export: export(a.client, a.export); raise SystemExit(print("exported to", a.export))
    print(f"board: http://127.0.0.1:{a.port}"); ThreadingHTTPServer(("127.0.0.1", a.port), Handler).serve_forever()
