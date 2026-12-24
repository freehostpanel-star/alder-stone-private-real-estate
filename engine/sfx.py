"""Sound effects. Rules: one effect per visual move, on the exact moment it lands, always quieter than the voice."""
import numpy as np
from .config import read_json, write_json
from .media import SR, save

KINDS = ("whoosh", "pop", "ding", "impact", "tick", "buzz", "freeze", "shatter", "type", "air", "click", "boom", "glass", "riser")


def tone(kind, seed=0):
    rng = np.random.default_rng(seed); T = lambda s: np.arange(int(s * SR)) / SR
    if kind == "whoosh":
        t = T(.42); n = rng.standard_normal(len(t)); k = 60
        n = n - np.convolve(n, np.ones(k) / k, "same"); return .5 * n * np.sin(np.pi * t / .42) ** 3
    if kind == "pop":
        t = T(.09); return .8 * np.sin(2 * np.pi * np.cumsum(420 + 700 * t / .09) / SR) * np.exp(-t * 45)
    if kind == "ding":
        t = T(.7); return .5 * sum(a * np.sin(2 * np.pi * f * t) for f, a in ((1318.5, 1), (1975.5, .5), (2637, .25))) * np.exp(-t * 7)
    if kind == "impact":
        t = T(.6); return .95 * np.sin(2 * np.pi * np.cumsum(38 + 120 * np.exp(-t * 28)) / SR) * np.exp(-t * 6)
    if kind == "tick":
        t = T(.03); return .6 * rng.standard_normal(len(t)) * np.exp(-t * 180)
    if kind == "buzz":
        t = T(.5); return .55 * np.tanh(3 * np.sin(2 * np.pi * 155 * t)) * (np.sin(2 * np.pi * 4 * t) > 0) * np.minimum(1, np.minimum(t, .5 - t) * 60)
    if kind in ("air", "riser"):                    # wide, soft, no hiss at the edges: the camera moves, or something comes
        d = .9 if kind == "air" else 1.3; t = T(d); n = np.fft.rfft(rng.standard_normal(len(t))); f = np.fft.rfftfreq(len(t), 1 / SR); out = np.zeros(len(t))
        for c, a in ((260, 1), (620, .7), (1500, .35)):
            band = np.fft.irfft(n * np.exp(-(np.log((f + 1) / c) ** 2) / .18), len(t)); at = .45 if kind == "air" else .97
            out += a * band / (np.abs(band).max() + 1e-9) * np.exp(-((t / d - at - .12 * np.log(c / 620) / 1.8) ** 2) / (.03 if kind == "air" else .05))
        if kind == "riser": out *= np.minimum(1, (d - t) / .03)
        return .5 * out / np.abs(out).max()
    if kind == "click":
        t = T(.12); return .55 * (np.sin(2 * np.pi * 1850 * t) * np.exp(-t * 190) + .8 * np.sin(2 * np.pi * 320 * t) * np.exp(-t * 60) + .12 * rng.standard_normal(len(t)) * np.exp(-t * 500))
    if kind == "boom":
        t = T(1.8); return .95 * (np.sin(2 * np.pi * np.cumsum(41 + 62 * np.exp(-t * 16)) / SR) * np.exp(-t * 2.6) + .1 * np.convolve(rng.standard_normal(len(t)), np.ones(90) / 90, "same") * 6 * np.exp(-t * 7)) * np.minimum(1, t / .003)
    if kind == "glass":
        t = T(1.3); return .26 * sum(a * np.sin(2 * np.pi * f * t + p) * np.exp(-t * k) for f, a, k, p in ((1760, 1, 4.5, 0), (2637, .6, 6, 1), (3951, .35, 9, 2), (5274, .16, 13, 3))) * np.minimum(1, t / .004)
    if kind in ("freeze", "shatter"):
        n = 1.1 if kind == "freeze" else .8; x = np.zeros(int(n * SR))
        for _ in range(26):
            at = rng.random() ** (1 if kind == "freeze" else 2.5) * (n - .2); t = T(.18); i = int(at * SR)
            x[i:i + len(t)] += .16 * np.sin(2 * np.pi * rng.uniform(2200, 6200) * t) * np.exp(-t * 34)
        if kind == "shatter":
            t = T(.25); x[:len(t)] += .45 * rng.standard_normal(len(t)) * np.exp(-t * 22)
        return x
    if kind == "type":
        x = np.zeros(int(.42 * SR)); t = T(.03)
        for j in range(4): i = int(j * .1 * SR); x[i:i + len(t)] += .6 * rng.standard_normal(len(t)) * np.exp(-t * 180)
        return x
    raise ValueError(f"unknown sound {kind!r}. Use one of {KINDS}")


def plan(tl):
    """Every visual move in the template and the sound that belongs to it. `at` in the timeline drives both picture and sound."""
    cues = []
    add = lambda t, kind, move, gain=1.0: cues.append({"t": round(t, 3), "sound": kind, "move": move, "gain": gain})
    for i, sc in enumerate(tl["scenes"]):
        s, k = sc["start"], sc["kind"]
        if k == "stat":
            add(s + .12, "impact", f"scene {i+1}: number lands")
        else:
            add(max(0, s - .2), "whoosh", f"scene {i+1} enters", .7)
        if k == "list":
            for j, t in enumerate(sc["at"]): add(t, "pop", f"scene {i+1}: item {j+1}")
        if k == "chat":
            for j, m in enumerate(sc["messages"]):
                add(sc["at"][j], "pop" if m["from"] == "them" else "ding", f"scene {i+1}: message {j+1}", .8)
        if k == "versus":
            for j, t in enumerate(sc["at"]): add(t, "pop", f"scene {i+1}: side {j+1}")
        if k == "cta":
            add(s + .6, "ding", f"scene {i+1}: button")
    return cues


def make_sfx(run, replan=False):
    """Uses cues.json when the sfx agent has edited it; otherwise plans fresh cues from the timeline."""
    tl = read_json(run.path("timeline.json")); p = run.path("cues.json"); saved = read_json(p)
    if replan or not saved or saved.get("duration") != tl["duration"]:
        saved = {"duration": tl["duration"], "cues": ((run.path("scene.js").exists() or run.path("film.json").exists()) and read_json(run.path("moves.json"))) or plan(tl)}; write_json(p, saved)
    x = np.zeros(int(tl["duration"] * SR))
    for i, c in enumerate(saved["cues"]):
        s = int(c["t"] * SR); snd = tone(c["sound"], i) * float(c.get("gain", 1))
        if 0 <= s < len(x):
            snd = snd[:len(x) - s]; x[s:s + len(snd)] += snd
    save(run.path("sfx.wav"), x * .35)
    return saved["cues"]
