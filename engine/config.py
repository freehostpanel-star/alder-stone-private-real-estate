"""Client folders and settings. Every client is isolated: own brand, own keys, own runs."""
import json, os, pathlib, re, time

ROOT = pathlib.Path(__file__).resolve().parent.parent
SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{0,40}$")
DEFAULTS = {
    "timezone": "Asia/Kolkata",
    "post_time": None,            # "18:00" = post at that local time once approved; null = straight away
    "publish_mode": "shadow",     # "shadow" never posts. "live" posts approved reels.
    "max_seconds": 30,
    "max_fix_rounds": 2,
    "voice": {"provider": "auto", "voice": "hi-IN-SwaraNeural", "rate": "+15%"},
    "topic_weights": {"demand": 0.35, "fit": 0.35, "freshness": 0.15, "visual": 0.15},
}


def clients_dir():
    return pathlib.Path(os.environ.get("CONTENT_CLIENTS_DIR") or ROOT / "clients")


def read_json(path, default=None):
    path = pathlib.Path(path)
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, data):
    """Atomic write, so the board and the bot never read half a file."""
    path = pathlib.Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    for wait in (.05, .1, .2, .4, None):      # Windows refuses while another program is reading the file
        try:
            return os.replace(tmp, path)
        except PermissionError:
            if wait is None:
                raise
            time.sleep(wait)


def parse_env(text):
    out = {}
    for line in text.splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip().strip("\"'")
    return out


class Client:
    def __init__(self, slug):
        if not SLUG.match(slug or ""):
            raise ValueError(f"bad client name: {slug!r}")
        self.slug, self.dir = slug, clients_dir() / slug
        if not self.dir.is_dir():
            raise FileNotFoundError(f"no client folder: {self.dir}")
        self.brand = read_json(self.dir / "brand.json", {})
        user = read_json(self.dir / "settings.json", {})
        self.settings = {**DEFAULTS, **user}
        self.settings["voice"] = {**DEFAULTS["voice"], **user.get("voice", {})}

    @property
    def runs(self):
        return self.dir / "runs"

    def secret(self, key, required=False):
        """Keys come ONLY from this client's own .env, never from another client or the shell."""
        env = self.dir / ".env"
        val = parse_env(env.read_text(encoding="utf-8")).get(key, "") if env.exists() else ""
        if required and not val:
            raise RuntimeError(f"{key} is missing in clients/{self.slug}/.env")
        return val

    def brand_for_render(self):
        b = dict(self.brand)
        for k in ("logo_light", "logo_mark"):
            p = self.dir / b[k] if b.get(k) else None
            b[k] = p.resolve().as_uri() if p and p.exists() else None
        return b


def all_clients():
    d = clients_dir()
    names = sorted(p.name for p in d.iterdir() if p.is_dir() and SLUG.match(p.name)) if d.exists() else []
    return [Client(n) for n in names]
