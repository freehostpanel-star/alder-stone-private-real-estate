"""Monitor, on the board called Neha, the Team Lead: stands between every two agents. When a step ends it opens the real output file and says if the next agent can start.
It only looks. It never fixes, approves or posts."""
import wave
from .config import ROOT, read_json
from .state import IDS, STEPS, now

TEAM = read_json(ROOT / "engine" / "team.json")            # the only place with the agents' names
NAMES = {k: f"{t['name']} ({t['role']})" for k, t in TEAM.items()} | {"approval": "Your approval"}


def _older(run, made, *sources):
    """Made before something it depends on, so it shows an old version."""
    return any(run.path(s).exists() and run.path(made).stat().st_mtime + 1 < run.path(s).stat().st_mtime for s in sources)


def inspect(run, sid):
    """(ok, one plain sentence) about what this agent really left behind."""
    from . import review
    def r(name):
        if not run.path(name).exists(): raise FileNotFoundError(name)
        return read_json(run.path(name))
    st = run.data["steps"]; s = st[sid]; out = dict((i, f) for i, _, f in STEPS)[sid]
    if s["status"] == "skipped": return True, f"skipped: {s.get('note') or 'no reason given'}"
    if sid == "approval": return True, s.get("note") or "decided"
    if s["status"] == "failed": return False, "sent back to be fixed" if sid == "reviewer" else f"stopped: {s.get('note') or 'no reason given'}"
    if sid in ("publisher", "analyst"): return True, s.get("note") or "done"
    if sid == "competitor": out = "../../research/swipe-file.csv"
    if not run.path(out).exists(): return False, f"{out.split('/')[-1]} is missing"
    if sid == "strategist":
        p = r(out); f, o = p.get("findings") or [], p.get("optimize") or []; bare = sum(not x.get("proof") for x in f)
        if bare or len(f) < 3: return False, f"{bare} findings have no proof" if bare else "fewer than 3 findings about the page"
        if not (p.get("audience") or {}).get("why"): return False, "it does not say who the page should talk to, and why"
        return len(o) >= 3, f"audience chosen, {len(f)} findings with proof, {len(o)} things to improve"
    if sid == "researcher":
        t = r(out); bare = sum(not x.get("sources") for x in t)
        return (False, f"{bare} of {len(t)} topics have no source") if bare or not t else (True, f"{len(t)} topics, each with a source")
    if sid == "competitor": return True, "swipe file is there"
    if sid == "validator":
        t = r("topics.json"); n = sum(bool(x.get("scores")) for x in t)
        return n == len(t), f"{n} of {len(t)} topics scored, one picked"
    if sid == "script-writer":
        bad = review.check_script(r(out)); return (False, bad[0]["problem"]) if bad else (True, f"{len(r(out)['scenes'])} scenes, every number has a source")
    tl = r("timeline.json")
    if sid == "voiceover":
        caps = [l["cap"] for sc in r("script.json")["scenes"] for l in sc.get("lines", [])]
        with wave.open(str(run.path(out))) as w: secs = w.getnframes() / w.getframerate()
        if [l["cap"] for l in tl["lines"]] != caps: return False, "the recording does not match the script"
        if secs > run.client.settings["max_seconds"] + .1: return False, f"{secs:.1f} s is too long"
        return True, f"{secs:.1f} s, matches the script"
    if sid == "motion":
        v, _, secs = review.probe(run.path(out))
        if _older(run, out, "timeline.json"): return False, "the video is older than the voice timing"
        if (v["width"], v["height"]) != (1080, 1920) or abs(secs - tl["duration"]) > .3: return False, f"{v['width']}x{v['height']}, {secs:.1f} s does not fit the voice"
        n = len((read_json(run.path("layout.json")) or {}).get("problems", [])); return n == 0, f"{n} layout problems" if n else "right size, right length, no text cut off"
    if sid == "sfx":
        n = len(r("cues.json")["cues"]); return n > 0, f"{n} sounds, same length as the video"
    if sid == "music":
        if _older(run, out, "reel.mp4", "sfx.wav"): return False, "the final video is older than its picture or sound"
        _, a, _ = review.probe(run.path(out)); m = (read_json(run.path("levels.json")) or {}).get("voice_over_bed_db")
        if not a: return False, "the final video has no sound"
        return (m is None or m >= 8), "no voice in this one" if m is None else f"voice is {m} dB above the music"
    from .approval import digest
    rv = r(out); return (True, "review belongs to this exact video") if rv.get("digest") == digest(run) else (False, "the video changed after the review")


def check(run, sid):
    """Runs by itself after every finished step. Saves the result where the board can see it."""
    try: ok, text = inspect(run, sid)
    except FileNotFoundError as e: ok, text = False, f"{str(e)[:60]} is missing"
    except Exception as e: ok, text = False, f"could not check it ({type(e).__name__})"
    st = run.data["steps"]; i = IDS.index(sid)
    late = [x for x in IDS[:i] if st[x]["status"] not in ("done", "skipped")]
    made = dict((x, f) for x, _, f in STEPS)
    if ok and late and st[late[0]]["status"] == "working" and run.path(made[late[0]]).exists():      # a draft exists and is being made again in full size
        text = f"on the draft. Again when {TEAM[late[0]]['name']} is done"
    elif ok and late: ok, text = False, f"finished before {NAMES[late[0]]}, so the order is wrong"
    m = run.data.get("monitor") or {"checks": {}}
    m["checks"] = {k: v for k, v in m["checks"].items() if IDS.index(k) < i}; m["checks"][sid] = {"ok": ok, "text": text[:140]}
    run.update(monitor={**m, "last": sid, "at": now()})
    run.log("monitor", f"{NAMES[sid]}: {text}", "ok" if ok else "problem")
    return ok, text


def report(run):
    """Every finished step again, from the files as they are now."""
    return [(i, *check(run, i)) for i in IDS if run.data["steps"][i]["status"] in ("done", "failed", "skipped")]
