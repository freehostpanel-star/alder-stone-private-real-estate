import json, pathlib, shutil, sys
import pytest
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
from engine import approval                      # noqa: E402
from engine.config import ROOT, Client, write_json   # noqa: E402
from engine.state import Run                      # noqa: E402

SPEC = {"type": "reel", "title": "Test reel", "hooks": list("abcde"), "numbers": {}, "caption": "Hello", "hashtags": ["#a"],
        "scenes": [{"kind": "title", "headline": "Hi", "lines": [{"cap": "Hi there friend", "tts": "Hi there friend"}]},
                   {"kind": "list", "title": "Two", "items": ["One thing", "Next thing"], "lines": [{"cap": "One thing and next thing"}]},
                   {"kind": "cta", "headline": "Go", "button": "DM", "lines": [{"cap": "Send us a message"}]}]}


@pytest.fixture
def make(tmp_path, monkeypatch):
    monkeypatch.setenv("CONTENT_CLIENTS_DIR", str(tmp_path))

    def build(slug="acme", mode="live", user="42", chat="-100"):
        shutil.copytree(ROOT / "clients" / "_template", tmp_path / slug)
        s = json.loads((tmp_path / slug / "settings.json").read_text()); s.update(publish_mode=mode, post_time=None); s["voice"]["provider"] = "none"
        write_json(tmp_path / slug / "settings.json", s)
        (tmp_path / slug / ".env").write_text(f"TELEGRAM_BOT_TOKEN=tok-{slug}\nTELEGRAM_CHAT_ID={chat}\nTELEGRAM_APPROVER_IDS={user}\nIG_ACCESS_TOKEN=secret-{slug}\nIG_USER_ID=1\n")
        return Client(slug)
    return build


@pytest.fixture
def reviewed(make):
    """A run with a fake final cut that has passed review."""
    def build(**kw):
        run = Run.create(make(**kw), "test"); write_json(run.path("script.json"), SPEC)
        run.path("final.mp4").write_bytes(b"video-bytes"); write_json(run.path("timeline.json"), {"duration": 9.0})
        write_json(run.path("review.json"), {"verdict": "pass", "issues": [], "digest": approval.digest(run)})
        return run
    return build
