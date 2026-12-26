"""One film, several computers. Every computer draws its own frames of the same scene, then they are put together.
main computer:    python -m services.farm lay --client NAME --scene DIR --total 1318 --computers 4 --skip "hd,dr"     prints the ticket
helper computers: python -m services.farm draw --board URL --ticket T --part 1       (2, 3 ...) needs no key and no client folder
main computer:    python -m services.farm lead --client NAME --ticket T --scene DIR --to DIR --blender PYTHON      part 0, and whatever does not come
                  python -m services.farm close --client NAME --ticket T"""
import argparse
import hashlib
import io
import json
import os
import pathlib
import re
import subprocess
import sys
import tarfile
import tempfile
import time

import requests

PIECE = 2_900_000
EXACT = ["-sws_flags", "accurate_rnd+full_chroma_int+full_chroma_inp+bitexact"]          # without it every colour comes back about 1 step darker, a seam between two computers
QUALITY = [*EXACT, "-c:v", "libx264", "-preset", "medium", "-crf", "14", "-pix_fmt", "yuv444p10le"]          # finer than the reel itself, which is written once more with its captions
CHUNK, PAUSE = 60, 10
SCENE_MB, MONTH_MB = 20, 6000          # the free storage moves 10 GB a month, and approvals and posting need it too
chunks = lambda x: [x[i:i + CHUNK] for i in range(0, len(x), CHUNK)]


def frames(text):
    out = []
    for x in filter(None, text.split(",")): a, _, b = x.partition("-"); out += range(int(a), int(b or a) + 1)
    return out


def call(method, url, key=None, **k):
    for n in range(4):
        try:
            r = requests.request(method, url, timeout=90, headers={"Content-Type": "application/octet-stream", **({"Authorization": f"Bearer {key}"} if key else {})}, **k)
            if r.status_code < 500 or r.status_code == 507: r.raise_for_status(); return r
        except requests.ConnectionError: pass
        time.sleep(2 ** n)
    raise SystemExit(f"the board did not answer: {method} {url.split('/api/')[0]}")


def lighter(p):
    """A big picture without losing one pixel. Blender looks at what is inside, not at the name."""
    raw = p.read_bytes()
    if p.suffix != ".png" or len(raw) < 200_000: return raw
    from PIL import Image
    with Image.open(io.BytesIO(raw)) as im:
        if im.format != "PNG" or im.mode not in ("RGB", "RGBA"): return raw
        b = io.BytesIO(); im.save(b, "WEBP", lossless=True, quality=60, method=2, exact=True); return min(raw, b.getvalue(), key=len)


def lay(c, scene, parts, skip=(), hours=6):
    scene, b, key, url = pathlib.Path(scene), io.BytesIO(), c.secret("BOARD_KEY", True), c.settings["board_url"].rstrip("/")
    with tarfile.open(fileobj=b, mode="w") as t:
        for p in sorted(scene.rglob("*")):
            rel = p.relative_to(scene)
            if p.is_file() and not p.is_symlink() and rel.parts[0] not in skip and not any(x.startswith((".env", "__pycache__")) for x in rel.parts) and p.suffix != ".log":
                small = lighter(p); i = t.gettarinfo(p, arcname=str(rel)); i.size = len(small); t.addfile(i, io.BytesIO(small))
    data = b.getvalue(); cut = [data[i:i + PIECE] for i in range(0, len(data), PIECE)]
    if len(data) > SCENE_MB * 1e6: raise SystemExit(f"the scene is too big: {len(data) / 1e6:.0f} MB, at most {SCENE_MB}. Leave out what the film does not use, and save photo-like pictures as JPEG")
    away, n = len(parts) - 1, sum(map(len, parts[1:])); trip = (len(data) * (away + 1) + n * 60_000 * 2) * 4 / 3 / 1e6; book = c.dir / "memory" / "farm.json"; seen = json.loads(book.read_text()) if book.exists() else {}; month = time.strftime("%Y-%m"); total = seen.get(month, 0) + trip
    if total > MONTH_MB: raise SystemExit(f"this month's share of the storage is used ({seen.get(month, 0):.0f} MB). Draw on this computer alone")
    t = call("POST", f"{url}/api/farm?hours={hours}&bytes={len(data)}", key).json(); at = f"{url}/api/farm/{t['ticket']}/"
    for i, x in enumerate(cut): call("POST", f"{at}in-{i}", key, data=x)
    call("POST", at + "job", key, data=json.dumps({"pieces": len(cut), "sha256": hashlib.sha256(data).hexdigest(), "parts": parts}).encode())
    book.parent.mkdir(parents=True, exist_ok=True); book.write_text(json.dumps({**seen, month: round(total)}))
    return {"ticket": t["ticket"], "travels_mb": round(trip), "month_mb": round(total), "mb": round(len(data) / 1e6, 1), "used_before_mb": round((t.get("used") or 0) / 1e6)}


def python():
    """Blender as a Python module in its own place, so nothing of this computer changes."""
    home = pathlib.Path(tempfile.gettempdir()) / "farm-venv"; py = home / "bin" / "python"
    if not (home / "ready").exists():
        subprocess.run(["uv", "venv", "-q", "--clear", "--python", "3.13", str(home)], check=True); subprocess.run(["uv", "pip", "install", "-q", "--python", str(py), "bpy==5.3.1", "numpy", "pillow"], check=True); (home / "ready").touch()
    return py


def start(py, scene, out, todo, name, log):
    """Blender draws exactly these frames; the ones that are already there are skipped."""
    (scene / "st").mkdir(exist_ok=True); (scene / "st" / name).write_text("\n".join(map(str, todo)))
    e = {**os.environ, "PF": "ACCURATE", "LIST": f"st/{name}", "PATH": f"{pathlib.Path(py).parent}:{os.environ['PATH']}"}
    with open(log, "a") as f: return subprocess.Popen([str(py), "film.py", "1080", "1920", "4", str(out), "0", "0", "0"], cwd=scene, env=e, stdout=f, stderr=f)


def draw(board, ticket, part):
    """A helper: its frames go back in chunks, so little waits in the storage and the reel is seen growing."""
    t0, at, home = time.time(), f"{board.rstrip('/')}/api/farm/{ticket}/", pathlib.Path(tempfile.gettempdir()) / f"farm-{hashlib.sha256(ticket.encode()).hexdigest()[:10]}-{part}"; job = call("GET", at + "job").json(); mine = job["parts"][part]
    if not (home / "ready").exists():
        data = b"".join(call("GET", f"{at}in-{i}").content for i in range(job["pieces"]))
        if hashlib.sha256(data).hexdigest() != job["sha256"]: raise SystemExit("the scene did not arrive whole")
        home.mkdir(exist_ok=True)
        with tarfile.open(fileobj=io.BytesIO(data)) as t: t.extractall(home, filter="data")
        (home / "ready").touch()
    py, out, tries, proc = python(), home / "out", 0, None; out.mkdir(exist_ok=True); file = lambda f: out / f"f{f:04d}.png"
    for k, chunk in enumerate(chunks(mine)):
        if (home / f"sent-{k}").exists(): continue
        while not all(file(f).exists() for f in chunk):
            if proc is None or proc.poll() is not None:
                tries += 1
                if tries > 3: raise SystemExit("not all frames were drawn:\n" + (home / "draw.log").read_text()[-600:])
                proc = start(py, home, out, mine, "mine", home / "draw.log")
            time.sleep(PAUSE)
        send(at, f"{part}-{k}", [file(f) for f in chunk]); (home / f"sent-{k}").touch(); print(f"sent {chunk[0]}-{chunk[-1]}", flush=True)
    if proc: proc.wait()
    return f"part {part}: {len(mine)} frames in {(time.time() - t0) / 60:.1f} min, {os.cpu_count()} processors"


def send(at, name, files):
    with tempfile.TemporaryDirectory() as d:
        for i, f in enumerate(files): os.symlink(f, f"{d}/{i:05d}.png")
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-framerate", "30", "-i", f"{d}/%05d.png", *QUALITY, f"{d}/part.mkv"], check=True); v = pathlib.Path(d, "part.mkv").read_bytes()
    n = [v[i:i + PIECE] for i in range(0, len(v), PIECE)]
    for i, x in enumerate(n): call("POST", f"{at}out-{name}x{i}", data=x)
    call("POST", f"{at}out-{name}done", data=json.dumps({"pieces": len(n), "sha256": hashlib.sha256(v).hexdigest(), "frames": [f.stem for f in files]}).encode())


def collect(c, ticket, to):
    """Takes every chunk that is ready and makes room for the next. Returns how many frames came."""
    key, at, to, new = c.secret("BOARD_KEY", True), f"{c.settings['board_url'].rstrip('/')}/api/farm/{ticket}", pathlib.Path(to), 0; to.mkdir(parents=True, exist_ok=True)
    for name in [n[:-4] for n in call("GET", at, key).json()["names"] if n.startswith("out-") and n.endswith("done")]:
        d = call("GET", f"{at}/{name}done", key).json(); v = b"".join(call("GET", f"{at}/{name}x{i}", key).content for i in range(d["pieces"]))
        if hashlib.sha256(v).hexdigest() != d["sha256"]: raise SystemExit(f"{name} did not arrive whole")
        if not all(re.fullmatch(r"f\d{4}", x) for x in d["frames"]): raise SystemExit(f"{name} holds something else than frames")
        with tempfile.TemporaryDirectory(dir=to) as tmp:
            f = pathlib.Path(tmp, "part.mkv"); f.write_bytes(v); subprocess.run(["ffmpeg", "-v", "error", "-i", str(f), "-fps_mode", "passthrough", *EXACT, "-pix_fmt", "rgb24", f"{tmp}/%05d.png"], check=True); got = sorted(pathlib.Path(tmp).glob("*.png"))
            if len(got) != len(d["frames"]): raise SystemExit(f"{name} has {len(got)} frames, not {len(d['frames'])}")
            for g, x in zip(got, d["frames"]):
                if not (to / f"{x}.png").exists(): os.replace(g, to / f"{x}.png"); new += 1
        for x in [f"{name}done", *(f"{name}x{i}" for i in range(d["pieces"]))]: call("DELETE", f"{at}/{x}", key)
    return new


def lead(c, ticket, scene, to, py, quiet=20, mine=(0,)):
    """The main computer: draws part 0, takes what the helpers bring, and draws the rest itself when nothing came for `quiet` minutes.
    `mine`: more parts to draw here at once, when it is known that a helper will not. Can be started again after a stop; what is there stays."""
    scene, to = pathlib.Path(scene), pathlib.Path(to).resolve(); parts = call("GET", f"{c.settings['board_url'].rstrip('/')}/api/farm/{ticket}/job").json()["parts"]; to.mkdir(parents=True, exist_ok=True)
    need = [f for p in parts for f in p]; left = lambda x: [f for f in x if not (to / f"f{f:04d}.png").exists()]; proc, last, tries, own = None, time.time(), 0, 0
    while left(need):
        try:
            if collect(c, ticket, to): last = time.time()
        except (SystemExit, requests.RequestException, subprocess.CalledProcessError) as e: print("helpers:", e, flush=True)          # never a reason to stop drawing here
        if proc is None or proc.poll() is not None:
            todo = next((x for x in (left(parts[i]) for i in mine) if x), []) or (left(need)[-12:] if time.time() - last > quiet * 60 else []); now = len(left(need)); tries = tries + 1 if todo and proc and now == own else 0; own = now
            if tries > 3: raise SystemExit("not all frames were drawn, see lead.log")
            if todo: print(f"{len(need) - now} of {len(need)}, drawing {len(todo)} here", flush=True); proc = start(py, scene, to, todo, "lead", scene / "lead.log")
        time.sleep(PAUSE)
    if proc: proc.wait()
    return f"all {len(need)} frames are there"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument("cmd", choices=["lay", "draw", "lead", "close"])
    for x in ("client", "scene", "frames", "skip", "board", "ticket", "to", "blender"): ap.add_argument("--" + x, default="")
    for x, n in (("part", 1), ("total", 0), ("computers", 4)): ap.add_argument("--" + x, type=int, default=n)
    ap.add_argument("--hours", type=float, default=6); ap.add_argument("--mine", default="0", help="parts this computer draws, such as 0,2"); a = ap.parse_args()
    if a.cmd == "draw": print(draw(a.board, a.ticket, a.part)); return 0
    from engine.config import Client
    c = Client(a.client)
    if a.cmd == "lay":
        parts = [frames(x) for x in a.frames.split(";")] if a.frames else [list(range(a.total * i // a.computers, a.total * (i + 1) // a.computers)) for i in range(a.computers)]
        if not all(parts): raise SystemExit("--total or --frames is missing")
        print(json.dumps({**lay(c, a.scene, parts, a.skip.split(","), a.hours), "parts": [f"{p[0]}-{p[-1]}" for p in parts]})); return 0
    if a.cmd == "close": call("DELETE", f"{c.settings['board_url'].rstrip('/')}/api/farm/{a.ticket}", c.secret("BOARD_KEY", True)); print("closed"); return 0
    print(lead(c, a.ticket, a.scene, a.to, a.blender or python(), mine=[int(x) for x in a.mine.split(",")])); return 0


if __name__ == "__main__": sys.exit(main())
