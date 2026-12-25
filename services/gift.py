"""The free thing people get for a comment.   python -m services.gift pack | propose|status|listen|round --client NAME
pack: gift/NAME becomes gift/NAME.zip, the file people download. propose: the client's gift.json (word, public, first, next) goes to
Telegram; it is switched on only by the owner's tap there. listen: Meta tells the board about new comments. round: look now.
off: nothing goes out by itself any more, until the owner taps the button in Telegram again."""
import argparse
import json
import pathlib
import zipfile

import requests

from engine.config import Client, read_json

HOME = pathlib.Path(__file__).resolve().parent.parent / "gift"


def pack(name="insta-team"):
    out = HOME / f"{name}.zip"
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted((HOME / name).rglob("*")):
            if f.is_file():
                i = zipfile.ZipInfo(str(f.relative_to(HOME)), (2026, 1, 1, 0, 0, 0)); i.external_attr = 0o644 << 16; i.compress_type = zipfile.ZIP_DEFLATED; z.writestr(i, f.read_bytes())
    return out


def board(c, what, d=None, http=requests):
    r = http.post(c.settings["board_url"].rstrip("/") + "/api/gift/" + what, timeout=290, json={"client": c.slug, **(d or {})}, headers={"Authorization": f"Bearer {c.secret('BOARD_KEY') or 'proxy-injected'}"})
    j = r.json()
    if r.status_code >= 400: raise SystemExit(f"the board said: {j.get('error')} {j.get('host', '')}")
    return j


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument("cmd", choices=["pack", "propose", "status", "listen", "round", "pause", "off"]); ap.add_argument("--client"); ap.add_argument("--minutes", type=float, default=60); a = ap.parse_args()
    if a.cmd == "pack": return print(pack())
    if not a.client: ap.error("--client is needed")
    c = Client(a.client); d = None
    if a.cmd == "propose":
        d = read_json(c.dir / "inbox" / "gift.json")
        if not d: raise SystemExit("inbox/gift.json is missing")
    if a.cmd == "pause": d = {"minutes": a.minutes}
    print(json.dumps(board(c, a.cmd, d), ensure_ascii=False))


if __name__ == "__main__": main()
