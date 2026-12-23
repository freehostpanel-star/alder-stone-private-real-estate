"""Sound effects. Rules: one effect per visual move, on the exact moment it lands, always quieter than the voice."""
import numpy as np
from .config import read_json, write_json
from .media import SR, save

KINDS = ("whoosh", "pop", "ding", "impact", "tick")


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
    raise ValueError(f"unknown sound {kind!r}. Use one of {KINDS}")


def plan(tl):
    """Every visual move in the template and the sound that belongs to it. Times mirror template.html."""
    cues = []
    add = lambda t, kind, move, gain=1.0: cues.append({"t": round(t, 3), "sound": kind, "move": move, "gain": gain})
    for i, sc in enumerate(tl["scenes"]):
        s, k = sc["start"], sc["kind"]; dur = max(.8, sc["end"] - s)
        if k == "stat":
            add(s + .12, "impact", f"scene {i+1}: number lands")
        else:
            add(max(0, s - .2), "whoosh", f"scene {i+1} enters", .7)
        if k == "list":
            n = len(sc.get("items", []))
            for j in range(n): add(s + .4 + j * (dur - .5) / n, "pop", f"scene {i+1}: item {j+1}")
        if k == "chat":
            n = len(sc.get("messages", []))
            for j, m in enumerate(sc["messages"]):
                add(s + .2 + j * (dur - .4) / n, "pop" if m["from"] == "them" else "ding", f"scene {i+1}: message {j+1}", .8)
        if k == "versus":
            for j in range(2): add(s + .35 + j * .5, "pop", f"scene {i+1}: side {j+1}")
        if k == "cta":
            add(s + .6, "ding", f"scene {i+1}: button")
    return cues


def make_sfx(run, replan=False):
    """Uses cues.json when the sfx agent has edited it; otherwise plans fresh cues from the timeline."""
    tl = read_json(run.path("timeline.json")); p = run.path("cues.json"); saved = read_json(p)
    if replan or not saved or saved.get("duration") != tl["duration"]:
        saved = {"duration": tl["duration"], "cues": plan(tl)}; write_json(p, saved)
    x = np.zeros(int(tl["duration"] * SR))
    for i, c in enumerate(saved["cues"]):
        s = int(c["t"] * SR); snd = tone(c["sound"], i) * float(c.get("gain", 1))
        if 0 <= s < len(x):
            snd = snd[:len(x) - s]; x[s:s + len(snd)] += snd
    save(run.path("sfx.wav"), x * .35)
    return saved["cues"]
