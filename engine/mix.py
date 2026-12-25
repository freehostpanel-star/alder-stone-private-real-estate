"""Final mix: voice loudest, music ducks under it, effects in between. Then joins sound and picture."""
import pathlib, zlib
import numpy as np
from .config import read_json, write_json
from .media import SR, db, ff, film_bed, fit, load, music_bed, save

VOICE_DB, MUSIC_DB, OPEN_DB = -18.0, -36.0, -25.0   # levels: voice, music under voice, music in gaps


def duck_curve(tl, n):
    """1 while someone speaks, 0 in gaps, with smooth edges. 1.7 in a short gap: a breath or laugh there is quiet, so music drops further."""
    g = np.zeros(n); soft = []
    if tl["voice"] == "none":
        return g
    for l, nxt in zip(tl["lines"], [*tl["lines"][1:], None]):
        gap = nxt["start"] - l["end"] if nxt else 9
        g[max(0, int((l["start"] - .12) * SR)):int((nxt["start"] if gap < .8 else l["end"] + .1) * SR)] = 1
        if .3 <= gap < .8: soft.append((l["end"] - .06, nxt["start"] - .06))
    for a, b in soft: g[int(a * SR):int(b * SR)] = 1.7
    k = int(.18 * SR); c = np.cumsum(np.concatenate([np.zeros(k), g, np.zeros(k)]))
    return np.clip(((c[k:] - c[:-k]) / k)[k // 2:k // 2 + n], 0, 1.7)


def speech_mask(tl, n):
    m = np.zeros(n, bool)
    for l in tl["lines"]:
        m[int(l["start"] * SR):int(l["end"] * SR)] = True
    return m


def hush(spans, n, fade=.12):
    """1 everywhere, 0 inside the spans (seconds): a film may ask for real silence before its big moment."""
    t, g = np.arange(n) / SR, np.ones(n)
    for a, b in spans: g = np.minimum(g, np.clip(np.maximum(a - t, t - b) / fade, 0, 1))
    return g


def make_mix(run):
    spec, tl = read_json(run.path("script.json")), read_json(run.path("timeline.json")); D = tl["duration"]; n = int(round(D * SR))
    track = spec.get("music")
    if track:
        p = (run.client.dir / "brand" / "music" / pathlib.PurePath(track).name)
        if not p.exists(): raise FileNotFoundError(f"music file not found: {p}")
        mu = load(p); mu = np.tile(mu, (int(np.ceil(n / len(mu))), 1))[:n]
        f = min(n, int(1.5 * SR)); mu[-f:] *= np.linspace(1, 0, f)[:, None]
    else:
        drop = (read_json(run.path("film.json")) or {}).get("drop")   # a film says when its music opens up
        mu = fit(film_bed(D, drop) if drop else music_bed(D, seed=zlib.crc32(run.id.encode()) % 1000), D)
    run.progress("music", "Lowering the music under every spoken word")
    voice, fx = fit(load(run.path("voice.wav")), D), fit(load(run.path("sfx.wav")), D); mask = speech_mask(tl, n)
    voiced = tl["voice"] != "none"
    if voiced:
        voice *= 10 ** ((VOICE_DB - db(voice[mask])) / 20)
    g = duck_curve(tl, n); lvl = OPEN_DB + (MUSIC_DB - OPEN_DB) * g
    mu = mu * 10 ** ((lvl - db(mu)) / 20)[:, None]
    mu = mu * hush((read_json(run.path("film.json")) or {}).get("hush") or [], n)[:, None]
    x = voice + mu + fx
    margin = db(voice[mask]) - db((mu + fx)[mask]) if voiced else None
    save(run.path("premix.wav"), x / max(1, np.abs(x).max() / .98))
    ff("-i", run.path("premix.wav"), "-af", "alimiter=limit=0.7:attack=3:release=60:level=disabled,loudnorm=I=-14:TP=-1.5:LRA=11", "-ar", SR, run.path("mix.wav"))
    run.path("premix.wav").unlink()
    k = n // 140; loud = np.sqrt((mu[:k * 140].mean(1).reshape(140, k) ** 2).mean(1))          # how loud the music really is, for the live board
    write_json(run.path("levels.json"), {"voice_over_bed_db": None if margin is None else round(margin, 1), "music": [round(float(v), 2) for v in loud / (loud.max() or 1)]})
    ff("-i", run.path("reel.mp4"), "-i", run.path("mix.wav"), "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac",
       "-b:a", "192k", "-t", D, "-movflags", "+faststart", run.path("final.mp4"))
    return margin
