"""Run state. run.json says where a run is; events.jsonl is the log. The live board reads both."""
import datetime as dt, json, re
from zoneinfo import ZoneInfo
from . import live
from .config import read_json, write_json

STEPS = [  # (id, stage, output file)
    ("strategist", 1, "page-plan.json"),
    ("researcher", 1, "topics.json"), ("competitor", 1, "swipe-file.csv"), ("validator", 1, "next-reel.md"),
    ("script-writer", 2, "script.json"), ("voiceover", 2, "voice.wav"), ("motion", 2, "reel.mp4"),
    ("sfx", 3, "sfx.wav"), ("music", 3, "final.mp4"), ("reviewer", 3, "review.json"),
    ("approval", 4, "approval.json"), ("publisher", 4, "publish.json"), ("analyst", 4, "learnings"),
]
IDS = [s[0] for s in STEPS]


def slugify(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:40] or "reel"


class Run:
    def __init__(self, client, run_id):
        if not re.match(r"^\d{4}-\d{2}-\d{2}_[a-z0-9-]+$", run_id):
            raise ValueError(f"bad run id: {run_id!r}")
        self.client, self.id, self.dir = client, run_id, client.runs / run_id
        if not (self.dir / "run.json").exists():
            raise FileNotFoundError(f"no run: {self.dir}")

    @classmethod
    def create(cls, client, name="reel", date=None):
        date = date or dt.datetime.now(ZoneInfo(client.settings["timezone"])).date().isoformat()
        rid = base = f"{date}_{slugify(name)}"
        n = 2
        while (client.runs / rid).exists():
            rid = f"{base}-{n}"; n += 1
        d = client.runs / rid; d.mkdir(parents=True)
        write_json(d / "run.json", {"id": rid, "date": date, "created": now(), "fix_round": 0,
                                    "steps": {i: {"status": "next"} for i in IDS}})
        run = cls(client, rid); run.log("orchestrator", "run started")
        return run

    @classmethod
    def latest(cls, client):
        ds = [p for p in client.runs.glob("*/run.json")] if client.runs.exists() else []
        ds.sort(key=lambda p: read_json(p)["created"])
        return cls(client, ds[-1].parent.name) if ds else None

    def path(self, name):
        return self.dir / name

    @property
    def data(self):
        d = read_json(self.dir / "run.json")
        for i in IDS: d["steps"].setdefault(i, {"status": "skipped", "note": "this run is older than this agent"})
        return d

    def update(self, **kw):
        d = self.data; d.update(kw); write_json(self.dir / "run.json", d)

    def step(self, sid, status, note="", hold=False):
        """next | paused | working | done | failed | skipped. Starting a step resets every later one.
        hold: an agent has the step until someone marks it done, so its own scripts do not end it early.
        `spent` adds up the seconds an agent really worked, over every fix round."""
        if sid not in IDS:
            raise ValueError(f"unknown step {sid!r}. Steps: {', '.join(IDS)}")
        if status not in ("next", "paused", "working", "done", "failed", "skipped"):
            raise ValueError(f"unknown status {status!r}")
        d = self.data; s = d["steps"][sid]
        if s["status"] == "working" and s.get("started"):
            s["spent"] = round(s.get("spent", 0) + (dt.datetime.fromisoformat(now()) - dt.datetime.fromisoformat(s["started"])).total_seconds(), 1)
        for k in ("doing", "pct", "held"): s.pop(k, None)
        s.update(status=status, note=note, **({"held": True} if hold and status == "working" else {}))
        s["started" if status == "working" else "ended"] = now()
        if status == "working":
            for later in IDS[IDS.index(sid) + 1:]:
                old = d["steps"][later]; d["steps"][later] = {"status": "next", **({"spent": old["spent"]} if old.get("spent") else {})}
        write_json(self.dir / "run.json", d)
        self.log(sid, note or status, status)
        if status in ("done", "failed", "skipped"):
            from . import monitor
            seen = monitor.check(self, sid); live.note(self); return seen
        live.note(self)

    def progress(self, sid, text, pct=None, log=True):
        """What the agent is doing right now. pct is 0-100 when it is really measured. Ignored unless the step is working."""
        d = self.data; s = d["steps"][sid]
        if s["status"] != "working": return
        s["doing"] = str(text)[:140]
        if pct is None: s.pop("pct", None)
        else: s["pct"] = max(0, min(100, int(pct)))
        write_json(self.dir / "run.json", d)
        if log: self.log(sid, text)
        else: live.push(self)

    def next_step(self):
        st = self.data["steps"]
        return next((i for i in IDS if st[i]["status"] not in ("done", "skipped")), None)

    def log(self, who, text, status=None):
        with open(self.dir / "events.jsonl", "a", encoding="utf-8") as f:
            f.write(json.dumps({"at": now(), "who": who, "text": str(text)[:300], **({"status": status} if status else {})}, ensure_ascii=False) + "\n")
        live.push(self)

    def events(self, n=50):
        p = self.dir / "events.jsonl"
        return [json.loads(l) for l in p.read_text(encoding="utf-8").splitlines()[-n:]] if p.exists() else []


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="milliseconds")
