"""The reel while it is being made: a small copy of the frames drawn so far, so people can watch it grow on the live board.
Only for watching. Nothing here touches reel.mp4 or final.mp4."""
import base64, glob, pathlib, subprocess, time
from .config import read_json, write_json
from .media import FPS, ff

EVERY, CELLS, BYTES = 3, 12, 1_150_000          # one frame in three is enough to watch; the board keeps files under 2 MB


def folder(run): return run.path("making")


def shrink(first=0):
    """Extra ffmpeg output: the same frames, small, for the board. `first` must be a multiple of EVERY."""
    return ["-map", "0:v", "-vf", f"select=not(mod(n\\,{EVERY})),scale=360:-2", "-fps_mode", "passthrough", "-q:v", "5", "-start_number", str(first // EVERY), "-atomic_writing", "1", "-f", "image2"]


def frames(run): return sorted(folder(run).glob("????.jpg"))


def spans(run):
    """The drawn parts of the reel, in seconds. Several parts are drawn at once, so there can be gaps."""
    out = []
    for n in (int(p.stem) for p in frames(run)):
        if out and out[-1][1] == n: out[-1][1] = n + 1
        else: out.append([n, n + 1])
    return [[round(a * EVERY / FPS, 2), round(b * EVERY / FPS, 2)] for a, b in out]


def strip(run, pics):
    """A film strip of what is drawn: one small picture, and which of the cells it holds."""
    have = {int(p.stem): p for p in pics}; total = int(round(read_json(run.path("timeline.json"))["duration"] * FPS / EVERY))
    cells = [(i, have[n]) for i in range(CELLS) if (n := int((i + .5) * total / CELLS)) in have]
    if len(cells) < 2: return None
    r = subprocess.run(["ffmpeg", "-v", "error", *(x for _, p in cells for x in ("-i", str(p))), "-filter_complex", "".join(f"[{i}]scale=62:110,setsar=1[a{i}];" for i in range(len(cells))) + "".join(f"[a{i}]" for i in range(len(cells))) + f"hstack=inputs={len(cells)}",
                        "-frames:v", "1", "-q:v", "6", "-f", "mjpeg", "-"], capture_output=True)
    return {"cells": [i for i, _ in cells], "of": CELLS, "image": "data:image/jpeg;base64," + base64.b64encode(r.stdout).decode()} if not r.returncode else None


def refresh(run, wait=8):
    """Makes making.mp4 again when there is more to see. Returns what the board needs to know about it."""
    old = read_json(run.path("making.json")) or {}; st = run.data["steps"]; pics = frames(run); final = run.path("final.mp4"); reel = run.path("reel.mp4"); out = run.path("making.mp4")
    whole = final if st["music"]["status"] == "done" and final.exists() else reel if st["motion"]["status"] == "done" and reel.exists() else None
    src = f"{whole.name}-{int(whole.stat().st_mtime)}" if whole else f"frames-{len(pics)}"
    if old.get("src") == src or (not whole and (len(pics) < 8 or time.time() - old.get("at", 0) < wait)): return old
    D = read_json(run.path("timeline.json"))["duration"]; sound = whole is final and whole is not None
    rate = min(450_000, int(BYTES * 8 / D) - 70_000 * sound); video = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-maxrate", rate, "-bufsize", rate, "-g", "30", "-pix_fmt", "yuv420p", "-movflags", "+faststart"]
    if whole: ff("-i", whole, "-vf", "scale=360:-2", *video, *(["-c:a", "aac", "-b:a", "64k"] if sound else ["-an"]), out)
    else: ff("-framerate", FPS / EVERY, "-pattern_type", "glob", "-i", folder(run) / "????.jpg", *video, out)
    new = {"src": src, "at": time.time(), "v": f"{run.id[:10]}-{int(time.time() * 1000)}", "sound": sound, "spans": [[0, D]] if whole else spans(run), "strip": strip(run, pics) or old.get("strip")}
    write_json(run.path("making.json"), new); return new


def watch_film(run, pattern, total):
    """A film drawn by another program (Blender): shows its new frames and the real count until all are there."""
    folder(run).mkdir(exist_ok=True); got = -1
    while got < total:
        files = sorted(glob.glob(pattern)); ready = files if len(files) >= total else files[:-1]          # the newest one may be half written
        for f in ready:
            n = int(pathlib.Path(f).stem[-4:]); to = folder(run) / f"{n // EVERY:04d}.jpg"
            if n % EVERY == 0 and not to.exists(): ff("-i", f, "-vf", "scale=360:-2", "-q:v", "5", "-atomic_writing", "1", "-f", "image2", "-update", "1", to)
        if len(files) != got: got = len(files); run.progress("motion", f"Drawing 3D frame {got} of {total}", 100 * got / total, log=False)
        if got < total: time.sleep(5)
