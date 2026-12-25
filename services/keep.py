"""A safe copy of a client's folder on the board's private storage, because clients/ is never in Git.
python -m services.keep save|restore --client NAME      save: texts, brand and small run files; no videos, never a .env file"""
import argparse
import hashlib
import io
import json
import os
import sys
import tarfile

import requests

from engine.config import Client, clients_dir

PART, TEXT = 3_500_000, {".json", ".jsonl", ".md", ".csv", ".txt", ".js"}


def chosen(home):
    for p in sorted(home.rglob("*")):
        rel = p.relative_to(home)
        if not p.is_file() or p.is_symlink() or any(x.startswith((".env", "__pycache__")) for x in rel.parts): continue
        if rel.parts[0] == "runs" and (p.suffix not in TEXT or p.stat().st_size > 400_000): continue
        yield p, rel


def pack(home):
    b = io.BytesIO()
    with tarfile.open(fileobj=b, mode="w:gz") as t:
        for p, rel in chosen(home): t.add(p, arcname=str(rel), recursive=False)
    return b.getvalue()


def unpack(data, home):
    if (home / "settings.json").exists(): raise SystemExit(f"{home} is already there: nothing restored")
    home.mkdir(parents=True, exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(data)) as t: t.extractall(home, filter="data")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument("cmd", choices=["save", "restore"]); ap.add_argument("--client", required=True); ap.add_argument("--board", help="the board's address, for restore"); a = ap.parse_args()
    home = clients_dir() / a.client
    if a.cmd == "save":
        c = Client(a.client); url, key = c.settings["board_url"], c.secret("BOARD_KEY", True)
    else: url, key = a.board or ap.error("--board is needed"), os.environ.get("BOARD_KEY") or ap.error("put the board's BOARD_KEY in the environment")
    at = lambda n: {"url": url.rstrip("/") + "/api/keep", "params": {"client": a.client, "n": n}, "headers": {"Authorization": f"Bearer {key}", "Content-Type": "application/octet-stream"}, "timeout": 60}
    if a.cmd == "save":
        data = pack(home); parts = [data[i:i + PART] for i in range(0, len(data), PART)]
        if len(parts) > 11: raise SystemExit(f"too big to keep: {len(data) / 1e6:.0f} MB")
        for n, b in enumerate(parts, 1): requests.post(data=b, **at(n)).raise_for_status()
        requests.post(data=json.dumps({"parts": len(parts), "sha256": hashlib.sha256(data).hexdigest()}).encode(), **at(0)).raise_for_status(); print(f"kept {len(data) / 1e6:.1f} MB"); return 0
    r = requests.get(**at(0)); r.raise_for_status(); m = json.loads(r.content); data = b""
    for n in range(1, m["parts"] + 1): r = requests.get(**at(n)); r.raise_for_status(); data += r.content
    if hashlib.sha256(data).hexdigest() != m["sha256"]: raise SystemExit("the copy did not arrive whole")
    unpack(data, home); (home / ".env").write_text(f"BOARD_KEY={key}\n", encoding="utf-8")
    print("restored", home); return 0


if __name__ == "__main__": sys.exit(main())
