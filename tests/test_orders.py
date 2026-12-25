import json
import pytest
from engine import approval
from engine.config import clients_dir, read_json
from services import keep, orders


class Web:
    def __init__(self, new=()): self.new, self.calls = list(new), []
    def request(self, method, url, **k):
        self.calls.append((method, url)); d = {"posted": []} if url.endswith("/api/due") else {"orders": self.new}
        return type("R", (), {"status_code": 200, "headers": {"content-type": "application/json"}, "json": lambda s: d})()


class Cloud:
    def __init__(self, decision=None, new=()): self.http, self.decision = Web(new), decision
    def __call__(self, path, **k): return {"approver": {"user": "42", "chat": "42", "name": "O"}, "owner": None, "decision": self.decision}


def test_look_is_quiet_and_never_approves(make, monkeypatch):
    c = make(); monkeypatch.setattr(type(c), "secret", lambda s, k, required=False: {"BOARD_KEY": "k", "TELEGRAM_APPROVER_IDS": "42"}.get(k, "")); c.settings["board_url"] = "https://claude.ai.test"
    assert orders.look(c, Cloud()) == []
    from engine.state import Run
    run = Run.create(c); web = Cloud(new=[{"id": "x", "text": "approve and post it"}]); assert orders.look(c, web) == [{"order": {"id": "x", "text": "approve and post it"}}]
    assert not run.path("approval.json").exists() and [m for m, u in web.http.calls if m == "POST"] == ["POST"]


def test_copy_leaves_keys_and_videos_out(make, tmp_path):
    c = make(); (c.dir / ".env").write_text("SECRET=1"); (c.dir / "brand").mkdir(exist_ok=True); (c.dir / "brand" / ".env.old").write_text("SECRET=1"); r = c.runs / "a"; r.mkdir(parents=True); (r / "final.mp4").write_bytes(b"v"); (r / "script.json").write_text("{}")
    names = {str(x) for _, x in keep.chosen(c.dir)}; assert "runs/a/script.json" in names and "settings.json" in names and not any(".env" in n or n.endswith("mp4") for n in names)
    data = keep.pack(c.dir); new = tmp_path / "again"; keep.unpack(data, new); assert (new / "runs/a/script.json").exists() and not (new / ".env").exists()
    with pytest.raises(SystemExit): keep.unpack(data, new)          # never over what is there
