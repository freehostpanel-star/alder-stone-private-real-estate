"""Voiceover, laid on a timeline that the video follows.
ElevenLabs records the whole script in ONE take, so it flows like a person talking. Other voices record line by line."""
import asyncio, base64, hashlib, json, os, re
from .config import read_json, write_json
from .media import SR, duration, ff, load, save, trim_silence
import numpy as np


class TooLong(Exception):
    pass


def pick_provider(client, cfg):
    if cfg["provider"] != "auto":
        return cfg["provider"]
    return "elevenlabs" if client.secret("ELEVENLABS_API_KEY") else "edge"


def tighten(x, longest):
    """Shortens every silence over `longest` seconds. Returns the audio and a function from old times to new times."""
    hop = SR // 100; n = len(x) // hop
    rms = np.sqrt((x[:n * hop].mean(1).reshape(n, hop) ** 2).mean(1)); quiet = rms < rms.max() * 0.012
    cuts, i, f = [], 0, SR // 200
    while i < n:
        j = i
        while j < n and quiet[j]: j += 1
        if (j - i) / 100 > longest and i > 0 and j < n:
            half = longest / 2; cuts.append((i / 100 + half, j / 100 - half))       # keep both edges, so breaths and word tails stay
        i = max(j, i + 1)
    out, at = x[:0], 0
    for a, b in cuts + [(len(x) / SR, None)]:
        part = x[int(at * SR):int(a * SR)].copy(); ramp = np.linspace(0, 1, f)[:, None]
        if len(out) and len(part) > f: part[:f] *= ramp
        if b is not None and len(part) > f: part[-f:] *= ramp[::-1]
        out = np.concatenate([out, part]); at = b
    return out, lambda t: t - sum(max(0, min(t, b) - a) for a, b in cuts)


def one_take(client, cfg, lines, folder, say_now=lambda t: None):
    """Records all lines together. Sets start, end and word times on each line from the real speech. Returns the audio."""
    import requests
    vid = cfg.get("voice_id") or client.secret("ELEVENLABS_VOICE_ID", True); parts, pos, text = [], [], ""
    for i, l in enumerate(lines):
        if i: text += "\n\n" if l["scene"] != lines[i - 1]["scene"] else " "
        pos.append(len(text)); text += l["tts"].strip(); parts.append(len(text))
    body = {"text": text, "model_id": cfg.get("model", "eleven_v4"), **({"voice_settings": cfg["settings"]} if cfg.get("settings") else {})}
    key = hashlib.sha256(json.dumps([vid, body, cfg.get("take", 1)], sort_keys=True).encode()).hexdigest()[:16]; mp3, al = folder / f"{key}.mp3", folder / f"{key}.json"
    if not (mp3.exists() and al.exists()):
        say_now(f"Recording {len(lines)} lines in one take")
        r = requests.post(f"https://api.elevenlabs.io/v1/text-to-speech/{vid}/with-timestamps", params={"output_format": "mp3_44100_128"}, json=body, timeout=120,
                          headers={"xi-api-key": client.secret("ELEVENLABS_API_KEY") or "proxy-injected"})     # in Claude's cloud the network adds the real key
        if r.status_code != 200: raise RuntimeError(f"ElevenLabs error {r.status_code}: {r.text[:200]}")
        d = r.json(); mp3.write_bytes(base64.b64decode(d["audio_base64"])); write_json(al, d["alignment"])
    say_now("Shortening long pauses and timing every word"); a = read_json(al); st, en = a["character_start_times_seconds"], a["character_end_times_seconds"]
    if "".join(a["characters"]) != text: raise RuntimeError("the voice service returned timings for a different text")
    lead = 0.15; x, new = tighten(load(mp3), cfg.get("max_pause", 0.26)); st, en = [new(t) for t in st], [new(t) for t in en]
    for l, p, q in zip(lines, pos, parts):
        words = [m.span() for m in re.finditer(r"\S+", re.sub(r"\[[^\]]*\]", lambda m: " " * len(m[0]), text[p:q])) if re.search(r"\w", m[0])]
        if not words: raise ValueError("a voice line has no words")
        t = [round(lead + st[p + w[0]], 3) for w in words]; n = len(l["cap"].split())
        l["start"], l["end"] = t[0], round(lead + en[p + words[-1][1] - 1], 3); l["words"] = [t[min(len(t) - 1, i * len(t) // n)] for i in range(n)]
    return np.concatenate([np.zeros((int(lead * SR), 2)), x])


def say(client, cfg, provider, text, out):
    if provider == "edge":
        import edge_tts
        proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
        asyncio.run(edge_tts.Communicate(text, cfg["voice"], rate=cfg.get("rate", "+0%"), proxy=proxy).save(str(out)))
    elif provider == "piper":   # offline test voice; check the voice's licence before publishing with it
        import glob, subprocess, sys
        model = glob.glob(os.path.expanduser(cfg["piper_dir"]) + "/*.onnx")[0]
        r = subprocess.run([sys.executable, "-m", "piper", "-m", model, "-f", str(out), "--length-scale", str(1 / float(cfg.get("speed", 1.1)))],
                           input=text, text=True, encoding="utf-8", capture_output=True)
        if r.returncode or not out.exists():
            raise RuntimeError("piper failed: " + r.stderr[-300:])
    else:
        raise ValueError(f"unknown voice provider {provider!r} (elevenlabs, edge, piper or none)")


def visual_times(sc, lines, s, e):
    """When each message, item or side appears. `say` names the caption word it lands on; without it they are spread out."""
    dur = max(.8, e - s); n = len(sc.get({"list": "items", "chat": "messages"}.get(sc["kind"], ""), [])) or (2 if sc["kind"] == "versus" else 0)
    at = {"list": lambda j: s + .4 + j * (dur - .5) / n, "chat": lambda j: s + .2 + j * (dur - .4) / n, "versus": lambda j: s + .35 + j * .5}
    out = [at[sc["kind"]](j) for j in range(n)]; say = sc.get("say") or []
    if say and len(say) != n: raise ValueError(f"`say` needs {n} words, one for each part of the {sc['kind']} scene")
    bare = lambda w: re.sub(r"[^\w]", "", w).lower(); spoken = []
    for l in lines:
        ws = l["cap"].split(); spoken += [(bare(w), l["words"][k] if "words" in l else l["start"] + k * (l["end"] - l["start"]) / len(ws)) for k, w in enumerate(ws)]
    k = 0
    for j, w in enumerate(say):
        while k < len(spoken) and spoken[k][0] != bare(w): k += 1
        if k == len(spoken): raise ValueError(f"`say` word {w!r} is not in the captions of its scene, in this order")
        out[j] = spoken[k][1]; k += 1
    return [round(x, 3) for x in out]


def make_voice(run):
    c, cfg, spec = run.client, run.client.settings["voice"], read_json(run.path("script.json"))
    provider = pick_provider(c, cfg); clips = run.path("voice"); clips.mkdir(exist_ok=True)
    lines = [{"scene": si, "tts": l.get("tts") or l["cap"], "cap": l.get("cap") or l["tts"]}
             for si, sc in enumerate(spec["scenes"]) for l in sc.get("lines", [])]
    empty = [i + 1 for i, sc in enumerate(spec["scenes"]) if not sc.get("lines")]
    if empty:
        raise ValueError(f"scenes {empty} have no lines")
    t, prev, placed = 0.3, None, []
    whole = one_take(c, cfg, lines, clips, lambda t: run.progress("voiceover", t)) if provider == "elevenlabs" else None
    for n, l in enumerate(lines if whole is None else []):
        run.progress("voiceover", f"Recording line {n + 1} of {len(lines)}", 100 * n / len(lines), log=False)
        if provider == "none":
            d = 0.6 + 0.33 * len(l["cap"].split())
        else:
            key = hashlib.sha256(repr((provider, sorted(cfg.items(), key=str), l["tts"])).encode()).hexdigest()[:16]
            wav = clips / f"{key}.wav"        # cached: a fix round only re-records the lines that changed
            if not wav.exists():
                raw = clips / f"{key}.raw"; say(c, cfg, provider, l["tts"], raw); trim_silence(raw, wav); raw.unlink()
            d = duration(wav); placed.append((wav, t + (0.2 if prev not in (None, l["scene"]) else 0)))
        if prev not in (None, l["scene"]):
            t += 0.2
        l["start"], l["end"] = round(t, 3), round(t + d, 3); t += d + 0.1; prev = l["scene"]
    D = round(lines[-1]["end"] + 1.3, 2)
    if D > c.settings["max_seconds"]:
        raise TooLong(f"{D:.1f}s is over the {c.settings['max_seconds']}s limit. Shorten the voice lines.")
    track = np.zeros((int(D * SR), 2))
    if whole is not None: track[:len(whole)] = whole[:len(track)]
    for wav, st in placed:
        x = load(wav); s = int(st * SR); track[s:s + len(x)] += x[:len(track) - s]
    save(run.path("voice.wav"), track)
    ff("-i", run.path("voice.wav"), "-b:a", "128k", run.path("voice.mp3"))
    scenes = []
    for si, sc in enumerate(spec["scenes"]):
        ls = [l for l in lines if l["scene"] == si]
        scenes.append({**{k: v for k, v in sc.items() if k != "lines"}, "start": ls[0]["start"], "end": ls[-1]["end"]})
        at = visual_times(sc, ls, ls[0]["start"], ls[-1]["end"])
        if at: scenes[-1]["at"] = at
    tl = {"duration": D, "voice": provider, "scenes": scenes,
          "lines": [{k: l[k] for k in ("scene", "start", "end", "cap", "tts", "words") if k in l} for l in lines]}
    write_json(run.path("timeline.json"), tl)
    return tl
