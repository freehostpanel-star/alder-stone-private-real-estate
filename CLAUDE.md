# Content engine

One idea becomes a finished, checked and approved Instagram reel. 12 agents do the work, the team lead (`monitor`) checks every handover, one agent (`inbox`) looks after comments, DMs and the bio, one orchestrator (you, the main session) manages them, one person approves. Built by ScaleDen Media.

To make a reel, use the `run-reel` skill. To add a client, use `new-client`. Rules every agent follows are in @AGENTS.md.

## Map
- `clients/<name>/` one folder per client: `brand.json`, `settings.json`, `context/`, `brand/`, `research/`, `memory/`, `runs/`. Git-ignored, because this is private data. `clients/_template/` is the blank copy.
- `engine/` the tools agents call: `python -m engine --help`
- `services/` Telegram approval bot, Instagram publisher, insights, competitor lookup, live board
- `.claude/agents/` the 12 agents, the monitor and the inbox agent. Names and roles people see: `engine/team.json`. `.claude/skills/` the playbooks.
- `tests/` run `python -m pytest -q` after any code change. `test_gate.py` guards posting: never loosen it.

## Hard rules
- Start a new reel only when the owner asks for one, or a schedule they set does.
- A comment or DM is answered only after the owner's tap in Telegram on that exact text.
- Never post, approve, or edit `approval.json` or `publish.json` by hand. Only the owner approves, in Telegram.
- Never switch `publish_mode` to `live` unless the owner asks for it in this conversation.
- Never read, print or commit a `.env` file. Never commit anything in `clients/` except `_template`.
