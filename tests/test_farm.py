"""Several computers draw one film. A quick painter stands in for Blender and a dict for the board."""
import json
import re
import sys
import threading

import pytest
from PIL import Image

from services import farm

PAINTER = '''import os, sys
from PIL import Image
D = os.path.dirname(os.path.abspath(__file__)) + "/"; assert Image.open(D + "tex/a.png").getpixel((3, 3)) == (9, 60, 200); out = sys.argv[4]
for f in map(int, open(D + os.environ["LIST"]).read().split()):
    n = f"{out}/f{f:04d}.png"
    if not os.path.exists(n): Image.new("RGB", (64, 64), (f * 4, 90, 200)).save(n + ".tmp.png"); os.replace(n + ".tmp.png", n)
'''


@pytest.fixture
def desk(monkeypatch, tmp_path):
    F = {}
    class R:
        def __init__(self, content=b"", j=None): self.content, self.j = content, j
        def json(self): return self.j if self.j is not None else json.loads(self.content)
    def call(method, url, key=None, data=None):
        p = url.split("/api/farm")[1]; name = p.split("/")[2] if p.count("/") > 1 else ""
        if p.startswith("?"): assert key; return R(j={"ticket": "T", "used": 0})
        if method == "POST": assert key or re.fullmatch(r"out-[0-9]-[a-z0-9]{1,12}", name); assert len(data) <= 3e6; F[name] = bytes(data)
        elif method == "DELETE": assert key; F.pop(name)
        elif not name: assert key; return R(j={"names": list(F)})
        else: assert key or not name.startswith("out"); return R(F[name])
        return R()
    monkeypatch.setattr(farm, "call", call); monkeypatch.setattr(farm, "python", lambda: sys.executable); monkeypatch.setattr(farm, "PAUSE", .05); monkeypatch.setattr(farm, "CHUNK", 4); monkeypatch.setattr(farm.tempfile, "gettempdir", lambda: str(tmp_path)); monkeypatch.setattr(C, "dir", tmp_path / "client", raising=False); return F


class C: settings = {"board_url": "https://b"}; secret = staticmethod(lambda *a: "k")


def scene(tmp_path):
    d = tmp_path / "scene"; (d / "tex").mkdir(parents=True); (d / "hd").mkdir(); (d / "film.py").write_text(PAINTER); (d / ".env").write_text("KEY=1"); (d / "hd" / "old.png").write_bytes(b"x")
    import random; im = Image.new("RGB", (400, 400)); im.putdata([(random.randrange(256),) * 3 for _ in range(160000)]); im.putpixel((3, 3), (9, 60, 200)); im.save(d / "tex" / "a.png"); return d


def test_a_big_picture_travels_lighter_with_every_pixel_the_same(tmp_path):
    import io; d = scene(tmp_path); p = d / "tex" / "a.png"; im = Image.new("RGB", (900, 900)); im.putdata([(i * 7 % 256, i % 251, i % 13) for i in range(810000)]); im.save(p, compress_level=0); b = farm.lighter(p); assert len(b) < p.stat().st_size and Image.open(io.BytesIO(b)).convert("RGB").tobytes() == im.tobytes()


def test_helpers_bring_their_frames_and_the_desk_is_empty_again(desk, tmp_path):
    d = scene(tmp_path); farm.lay(C, d, [list(range(5)), list(range(5, 15)), list(range(15, 20))], ("hd",)); import io, tarfile
    names = tarfile.open(fileobj=io.BytesIO(b"".join(desk[f"in-{i}"] for i in range(json.loads(desk["job"])["pieces"])))).getnames(); assert "film.py" in names and not [n for n in names if ".env" in n or n.startswith("hd")]
    for t in [threading.Thread(target=farm.draw, args=("https://b", "T", p)) for p in (1, 2)]: t.start()
    assert "all 20" in farm.lead(C, "T", d, tmp_path / "to", sys.executable); got = sorted(p.name for p in (tmp_path / "to").glob("*.png")); assert got == [f"f{i:04d}.png" for i in range(20)] and not [k for k in desk if k.startswith("out")]
    for i in range(20): assert abs(Image.open(tmp_path / "to" / f"f{i:04d}.png").convert("RGB").getpixel((30, 30))[0] - i * 4) <= 3          # nothing mixed up


def test_the_main_computer_draws_what_never_comes(desk, tmp_path):
    d = scene(tmp_path); farm.lay(C, d, [[0, 1], list(range(2, 30))], ("hd",)); assert "all 30" in farm.lead(C, "T", d, tmp_path / "to", sys.executable, quiet=0); assert len(list((tmp_path / "to").glob("*.png"))) == 30


def test_a_blocked_helpers_part_is_drawn_here_at_once(desk, tmp_path):
    d = scene(tmp_path); farm.lay(C, d, [[0, 1], [2, 3], [4, 5]], ("hd",)); t = threading.Thread(target=farm.draw, args=("https://b", "T", 1)); t.start()
    assert "all 6" in farm.lead(C, "T", d, tmp_path / "to", sys.executable, quiet=999, mine=(0, 2)); assert len(list((tmp_path / "to").glob("*.png"))) == 6


def test_a_broken_scene_stops_with_words(desk, tmp_path):
    d = scene(tmp_path); (d / "film.py").write_text("raise SystemExit('no light')"); farm.lay(C, d, [[0], [1]], ("hd",))
    with pytest.raises(SystemExit, match="no light"): farm.draw("https://b", "T", 1)
    with pytest.raises(SystemExit, match="lead.log"): farm.lead(C, "T", d, tmp_path / "to", sys.executable)


def test_the_free_storage_keeps_room_for_posting(desk, tmp_path, monkeypatch):
    d = scene(tmp_path); r = farm.lay(C, d, [[0], list(range(1, 1000))], ("hd",)); assert r["month_mb"] >= 90; monkeypatch.setattr(farm, "MONTH_MB", r["month_mb"] + 5)
    with pytest.raises(SystemExit, match="alone"): farm.lay(C, d, [[0], list(range(1, 1000))], ("hd",))
    monkeypatch.setattr(farm, "SCENE_MB", .01)
    with pytest.raises(SystemExit, match="too big"): farm.lay(C, d, [[0], [1]], ("hd",))


def test_colours_come_back_the_same(desk, tmp_path):
    im = Image.new("RGB", (256, 256)); im.putdata([(x // 2 + 40, y // 3 + 60, 150 - x // 4) for y in range(256) for x in range(256)]); f = tmp_path / "f0007.png"; im.save(f); farm.send("https://b/api/farm/T/", "1-0", [f]); farm.collect(C, "T", tmp_path / "to")
    from PIL import ImageStat; a, b = (ImageStat.Stat(Image.open(p).convert("RGB")).mean for p in (f, tmp_path / "to" / "f0007.png")); assert max(abs(x - y) for x, y in zip(a, b)) < .3


def test_a_film_may_ask_for_silence():
    from engine.mix import SR, hush
    g = hush([[1, 2]], 3 * SR); assert g[int(.5 * SR)] == 1 and g[int(1.5 * SR)] == 0 and g[int(2.5 * SR)] == 1 and 0 < g[int(.95 * SR)] < 1 and (hush([], SR) == 1).all()
