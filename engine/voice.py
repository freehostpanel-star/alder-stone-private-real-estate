"""Voiceover: one clip per line, pauses trimmed, laid on a timeline that the video follows."""
import asyncio, hashlib, os
from .config import read_json, write_json
from .media import SR, duration, ff, load, save, trim_silence
import numpy as np


class TooLong(Exception):
    pass


def pick_provider(client, cfg):
    if cfg["provider"] != "auto":
        return cfg["provider"]
    return "elevenlabs" if client.secret("ELEVENLABS_API_KEY") and client.secret("ELEVENLABS_VOICE_ID") else "edge"


def say(client, cfg, provider, text, out):
    if provider == "elevenlabs":
        import requests
        r = requests.post(f"https://api.elevenlabs.io/v1/text-to-speech/{client.secret('ELEVENLABS_VOICE_ID', True)}",
                          params={"output_format": "mp3_44100_128"}, timeout=90,
                          headers={"xi-api-key": client.secret("ELEVENLABS_API_KEY", True)},
                          json={"text": text, "model_id": cfg.get("model", "eleven_v3"), **({"voice_settings": cfg["settings"]} if cfg.get("settings") else {})})
        if r.status_code != 200:
            raise RuntimeError(f"ElevenLabs error {r.status_code}: {r.text[:200]}")
        out.write_bytes(r.content)
    elif provider == "edge":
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


def make_voice(run):
    c, cfg, spec = run.client, run.client.settings["voice"], read_json(run.path("script.json"))
    provider = pick_provider(c, cfg); clips = run.path("voice"); clips.mkdir(exist_ok=True)
    lines = [{"scene": si, "tts": l.get("tts") or l["cap"], "cap": l.get("cap") or l["tts"]}
             for si, sc in enumerate(spec["scenes"]) for l in sc.get("lines", [])]
    empty = [i + 1 for i, sc in enumerate(spec["scenes"]) if not sc.get("lines")]
    if empty:
        raise ValueError(f"scenes {empty} have no lines")
    t, prev, placed = 0.3, None, []
    for l in lines:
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
    for wav, st in placed:
        x = load(wav); s = int(st * SR); track[s:s + len(x)] += x[:len(track) - s]
    save(run.path("voice.wav"), track)
    ff("-i", run.path("voice.wav"), "-b:a", "128k", run.path("voice.mp3"))
    scenes = []
    for si, sc in enumerate(spec["scenes"]):
        ls = [l for l in lines if l["scene"] == si]
        scenes.append({**{k: v for k, v in sc.items() if k != "lines"}, "start": ls[0]["start"], "end": ls[-1]["end"]})
    tl = {"duration": D, "voice": provider, "scenes": scenes,
          "lines": [{k: l[k] for k in ("scene", "start", "end", "cap", "tts")} for l in lines]}
    write_json(run.path("timeline.json"), tl)
    return tl
