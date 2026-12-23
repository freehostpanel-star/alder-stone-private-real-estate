# Content engine

One idea becomes a finished, checked and approved Instagram reel. 12 agents do the work, a monitor agent checks every handover, one orchestrator (you, the main session) manages them, one person approves. Built by ScaleDen Media.

To make a reel, use the `run-reel` skill. To add a client, use `new-client`. Rules every agent follows are in @AGENTS.md.

## Map
- `clients/<name>/` one folder per client: `brand.json`, `settings.json`, `context/`, `brand/`, `research/`, `memory/`, `runs/`. Git-ignored, because this is private data. `clients/_template/` is the blank copy.
- `engine/` the tools agents call: `python -m engine --help`
- `services/` Telegram approval bot, Instagram publisher, insights, competitor lookup, live board
- `.claude/agents/` the 12 agents and the monitor. `.claude/skills/` the playbooks.
- `tests/` run `python -m pytest -q` after any code change. `test_gate.py` guards posting: never loosen it.

## Hard rules
- Never post, approve, or edit `approval.json` or `publish.json` by hand. Only the owner approves, in Telegram.
- Never switch `publish_mode` to `live` unless the owner asks for it in this conversation.
- Never read, print or commit a `.env` file. Never commit anything in `clients/` except `_template`.
