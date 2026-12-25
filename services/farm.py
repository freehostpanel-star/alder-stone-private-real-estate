"""One film, several computers. Every computer draws its own frames of the same scene, then they are put together.
main computer:    python -m services.farm lay --client NAME --scene DIR --frames "0-329;330-659" [--skip "hd,dr"]     prints the ticket
helper computer:  python -m services.farm draw --board URL --ticket T --part N       needs no key and no client folder
main computer:    python -m services.farm collect --client NAME --ticket T --to DIR   frames that are already there are kept
                  python -m services.farm close --client NAME --ticket T"""
import argparse
import hashlib
import io
import json
import os
import pathlib
import subprocess
import sys
import tarfile
import tempfile
import time

import requests

PIECE = 2_900_000
QUALITY = ["-c:v", "libx264", "-preset", "medium", "-crf", "10", "-pix_fmt", "yuv444p"]          # far finer than the reel itself, which is written once more with its captions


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


def lay(c, scene, parts, skip=(), hours=6):
    scene, b, key, url = pathlib.Path(scene), io.BytesIO(), c.secret("BOARD_KEY", True), c.settings["board_url"].rstrip("/")
    with tarfile.open(fileobj=b, mode="w") as t:
        for p in sorted(scene.rglob("*")):
            rel = p.relative_to(scene)
            if p.is_file() and not p.is_symlink() and rel.parts[0] not in skip and not any(x.startswith((".env", "__pycache__")) for x in rel.parts) and p.suffix != ".log": t.add(p, arcname=str(rel))
    data = b.getvalue(); cut = [data[i:i + PIECE] for i in range(0, len(data), PIECE)]
    if len(cut) > 60: raise SystemExit(f"the scene is too big: {len(data) / 1e6:.0f} MB")
    t = call("POST", f"{url}/api/farm?hours={hours}&bytes={len(data)}", key).json(); at = f"{url}/api/farm/{t['ticket']}/"
    for i, x in enumerate(cut): call("POST", f"{at}in-{i}", key, data=x)
    call("POST", at + "job", key, data=json.dumps({"pieces": len(cut), "sha256": hashlib.sha256(data).hexdigest(), "parts": parts}).encode())
    return {"ticket": t["ticket"], "mb": round(len(data) / 1e6, 1), "used_before_mb": round((t.get("used") or 0) / 1e6)}


def python():
    """Blender as a Python module in its own place, so nothing of this computer changes."""
    home = pathlib.Path(tempfile.gettempdir()) / "farm-venv"; py = home / "bin" / "python"
    if not (home / "ready").exists():
        subprocess.run(["uv", "venv", "-q", "--clear", "--python", "3.13", str(home)], check=True); subprocess.run(["uv", "pip", "install", "-q", "--python", str(py), "bpy==5.3.1", "numpy", "pillow"], check=True); (home / "ready").touch()
    return py


def draw(board, ticket, part, env=None):
    t0, at, home = time.time(), f"{board.rstrip('/')}/api/farm/{ticket}/", pathlib.Path(tempfile.mkdtemp(prefix="farm-")); job = call("GET", at + "job").json(); mine = job["parts"][part]
    data = b"".join(call("GET", f"{at}in-{i}").content for i in range(job["pieces"]))
    if hashlib.sha256(data).hexdigest() != job["sha256"]: raise SystemExit("the scene did not arrive whole")
    with tarfile.open(fileobj=io.BytesIO(data)) as t: t.extractall(home, filter="data")
    t1 = time.time(); py = python(); t2 = time.time(); (home / "st").mkdir(exist_ok=True); (home / "st" / "mine").write_text("\n".join(map(str, mine)))
    e = {**os.environ, "PF": "ACCURATE", "LIST": "st/mine", "PATH": f"{py.parent}:{os.environ['PATH']}", **(env or {})}
    for _ in range(3):                                   # finished frames are skipped, so a stop costs little
        with open(home / "draw.log", "a") as log: subprocess.run([str(py), "film.py", "1080", "1920", "4", str(home / "out"), "0", "0", "0"], cwd=home, env=e, stdout=log, stderr=log)
        done = sorted((home / "out").glob("f????.png"))
        if len(done) == len(mine): break
    else: raise SystemExit("not all frames were drawn:\n" + (home / "draw.log").read_text()[-600:])
    t3 = time.time(); send(at, part, done, {"seconds": {"scene": round(t1 - t0), "blender": round(t2 - t1), "frames": round(t3 - t2)}, "cpus": os.cpu_count()}); return f"part {part}: {len(done)} frames in {(t3 - t2) / 60:.1f} min, all {(time.time() - t0) / 60:.1f} min"


def send(at, part, files, about):
    from PIL import Image
    with tempfile.TemporaryDirectory() as d:
        for i, f in enumerate(files): os.symlink(f, f"{d}/{i:05d}.png")
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-framerate", "30", "-i", f"{d}/%05d.png", *QUALITY, f"{d}/part.mkv"], check=True); v = pathlib.Path(d, "part.mkv").read_bytes()
    n = [v[i:i + PIECE] for i in range(0, len(v), PIECE)]
    for i, x in enumerate(n): call("POST", f"{at}out-{part}-{i}", data=x)
    pixels = {f.stem: hashlib.sha256(Image.open(f).convert("RGB").tobytes()).hexdigest()[:16] for f in files}
    call("POST", f"{at}out-{part}-done", data=json.dumps({"pieces": len(n), "sha256": hashlib.sha256(v).hexdigest(), "frames": [f.stem for f in files], "pixels": pixels, "mb": round(len(v) / 1e6, 1), **about}).encode())


def collect(c, ticket, to):
    """Takes every part that is ready. Returns what is known about each part; None: not there yet."""
    key, at, to = c.secret("BOARD_KEY", True), f"{c.settings['board_url'].rstrip('/')}/api/farm/{ticket}", pathlib.Path(to); names, out = call("GET", at, key).json()["names"], []; to.mkdir(parents=True, exist_ok=True)
    for p in range(len(call("GET", at + "/job", key).json()["parts"])):
        note = to / f"part-{p}.json"
        if note.exists(): out.append(json.loads(note.read_text())); continue
        if f"out-{p}-done" not in names: out.append(None); continue
        d = call("GET", f"{at}/out-{p}-done", key).json(); v = b"".join(call("GET", f"{at}/out-{p}-{i}", key).content for i in range(d["pieces"]))
        if hashlib.sha256(v).hexdigest() != d["sha256"]: raise SystemExit(f"part {p} did not arrive whole")
        with tempfile.TemporaryDirectory(dir=to) as tmp:
            f = pathlib.Path(tmp, "part.mkv"); f.write_bytes(v); subprocess.run(["ffmpeg", "-v", "error", "-i", str(f), "-fps_mode", "passthrough", "-pix_fmt", "rgb24", f"{tmp}/%05d.png"], check=True); got = sorted(pathlib.Path(tmp).glob("*.png"))
            if len(got) != len(d["frames"]): raise SystemExit(f"part {p} has {len(got)} frames, not {len(d['frames'])}")
            for g, name in zip(got, d["frames"]):
                if not (to / f"{name}.png").exists(): os.replace(g, to / f"{name}.png")
        note.write_text(json.dumps(d)); out.append(d)
        for i in range(d["pieces"]): call("DELETE", f"{at}/out-{p}-{i}", key)          # makes room
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument("cmd", choices=["lay", "draw", "collect", "close"])
    for x in ("client", "scene", "frames", "skip", "board", "ticket", "to"): ap.add_argument("--" + x, default="")
    ap.add_argument("--part", type=int, default=0); ap.add_argument("--hours", type=float, default=6); a = ap.parse_args()
    if a.cmd == "draw": print(draw(a.board, a.ticket, a.part)); return 0
    from engine.config import Client
    c = Client(a.client)
    if a.cmd == "lay": print(json.dumps(lay(c, a.scene, [frames(x) for x in a.frames.split(";")], a.skip.split(","), a.hours))); return 0
    if a.cmd == "close": call("DELETE", f"{c.settings['board_url'].rstrip('/')}/api/farm/{a.ticket}", c.secret("BOARD_KEY", True)); print("closed"); return 0
    r = collect(c, a.ticket, a.to); print(json.dumps([x and {k: v for k, v in x.items() if k not in ("pixels", "frames")} for x in r])); return 0 if all(r) else 3


if __name__ == "__main__": sys.exit(main())
