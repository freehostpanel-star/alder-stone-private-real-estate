"""Hard checks a machine can do. The reviewer agent adds the judgement (hook, meaning, taste) on top."""
import json, re, subprocess
from .approval import digest, full_caption
from .config import read_json, write_json
from .state import now

NUM = re.compile(r"\d[\d,.]*")


def visible_text(spec):
    """Every piece of text a viewer reads or hears, except clock times inside chat mock-ups."""
    out = []
    for sc in spec["scenes"]:
        for k in ("kicker", "headline", "sub", "title", "value", "label", "button"):
            out.append(sc.get(k))
        out += sc.get("items", [])
        for side in ("left", "right"):
            out += [v for v in (sc.get(side) or {}).values()]
        out += [m.get("text") for m in sc.get("messages", [])]
        for l in sc.get("lines", []):
            out += [l.get("cap"), l.get("tts")]
    return [str(x) for x in [*out, spec.get("caption")] if x]


def check_script(spec):
    """Problems that can be found before anything is rendered."""
    bad = []; add = lambda owner, p: bad.append({"owner": owner, "problem": p})
    hooks = spec.get("hooks", [])
    if len(hooks) < 5: add("script-writer", f"only {len(hooks)} hooks written, 5 are needed")
    if len(spec.get("scenes", [])) < 3: add("script-writer", "fewer than 3 scenes")
    if spec["scenes"][-1]["kind"] != "cta": add("script-writer", "the last scene is not a call to action")
    known = {k.strip(".,") for k in spec.get("numbers", {}) if str(spec["numbers"][k]).strip()}
    used = {n.strip(".,") for t in visible_text(spec) for n in NUM.findall(t)}
    for n in sorted(used - known):
        add("script-writer", f"the number {n} has no source. Add it to \"numbers\" with a link, 'own data' or 'example'")
    cap = spec.get("caption", "")
    if not cap: add("script-writer", "no caption")
    if len(cap) > 2200: add("script-writer", "caption is over 2200 characters")
    if len(spec.get("hashtags", [])) > 5: add("script-writer", "more than 5 hashtags")
    return bad


def probe(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)], capture_output=True, text=True, check=True)
    d = json.loads(r.stdout)
    return (next((s for s in d["streams"] if s["codec_type"] == "video"), None),
            next((s for s in d["streams"] if s["codec_type"] == "audio"), None), float(d["format"]["duration"]))


def scan(path):
    """Loudness, true peak and black stretches in one pass."""
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-vf", "scale=270:-1,blackdetect=d=0.6:pix_th=0.04",
                        "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True).stderr
    tail = r[r.rfind("Summary:"):]
    f = lambda pat: (lambda m: float(m.group(1)) if m else None)(re.search(pat, tail))
    return f(r"I:\s+(-?[\d.]+) LUFS"), f(r"Peak:\s+(-?[\d.]+) dBFS"), re.findall(r"black_start:([\d.]+)", r)


def machine_checks(run):
    spec, tl, mx = read_json(run.path("script.json")), read_json(run.path("timeline.json")), run.client.settings["max_seconds"]
    bad = check_script(spec); add = lambda owner, p: bad.append({"owner": owner, "problem": p})
    v, a, secs = probe(run.path("final.mp4"))
    if not v or (v["width"], v["height"]) != (1080, 1920): add("motion", "video is not 1080x1920")
    if not 3 <= secs <= mx + .1: add("script-writer", f"length is {secs:.1f}s, allowed 3-{mx}s")
    if abs(secs - tl["duration"]) > .3: add("motion", "video length does not match the voice timeline")
    if not a: add("music", "no sound")
    lufs, peak, black = scan(run.path("final.mp4"))
    if a and (lufs is None or not -17 <= lufs <= -11): add("music", f"loudness is {lufs} LUFS, should be about -14")
    if a and peak is not None and peak > -.3: add("music", f"sound peaks at {peak} dB and may distort")
    m = (read_json(run.path("levels.json")) or {}).get("voice_over_bed_db")
    if tl["voice"] != "none" and (m is None or m < 8): add("music", f"voice is only {m} dB above music and effects, needs 8")
    for b in black: add("motion", f"black screen at {float(b):.1f}s")
    for p in read_json(run.path("layout.json"), {}).get("problems", []): add("motion", p)
    for l in tl["lines"]:
        cps = len(l["cap"]) / max(.1, l["end"] - l["start"])
        if cps > 28: add("script-writer", f"caption \"{l['cap'][:40]}\" goes by too fast to read")
    for i, sc in enumerate(tl["scenes"], 1):
        for j, t in enumerate(sc.get("at", []), 1):
            if sc["end"] - t < .6: add("script-writer", f"scene {i}, part {j} appears {sc['end'] - t:.1f}s before the scene ends. Pick an earlier `say` word")
    if tl["lines"][0]["end"] > 4.5: add("script-writer", "the first spoken line is longer than 4 seconds, so the hook is slow")
    return bad, {"seconds": round(secs, 1), "lufs": lufs, "peak_db": peak, "voice_over_bed_db": m, "voice": tl["voice"]}


def review(run, agent_verdict, notes=()):
    """Combine machine checks with the agent's verdict. notes: list of 'owner: problem'."""
    if agent_verdict not in ("pass", "fail"): raise ValueError("verdict must be pass or fail")
    issues, facts = machine_checks(run)
    for n in notes:
        owner, _, p = n.partition(":"); issues.append({"owner": owner.strip(), "problem": p.strip()})
    if agent_verdict == "fail" and not issues: raise ValueError("a fail needs at least one --issue 'owner: problem'")
    rv = {"verdict": "pass" if agent_verdict == "pass" and not issues else "fail", "issues": issues, "facts": facts,
          "digest": digest(run), "at": now(), "round": run.data["fix_round"]}
    write_json(run.path("review.json"), rv)
    run.step("reviewer", "done" if rv["verdict"] == "pass" else "failed",
             "all checks pass" if rv["verdict"] == "pass" else f"{len(issues)} to fix: {issues[0]['problem']}")
    return rv
