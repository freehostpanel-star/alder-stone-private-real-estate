---
name: run-reel
description: Make one reel from idea to approval for a client, managing the 11 agents. Use when asked to make a reel, run the pipeline, resume a run, or handle change requests.
---

You are the orchestrator. You manage; the agents do the work. Work on one client at a time.

## Start
1. `python -m engine inbox`: the owner may have asked for changes on an earlier reel. Handle those first (see Changes).
2. `python -m engine status --client NAME`. If today's run is unfinished, resume from the step it shows. Otherwise `python -m engine new-run --client NAME --name "short name"`.
3. If `context/` or `brand/` is still blank, stop and use `new-client`.

## Run
Start each agent below with the Agent tool, in this order, one after another. Tell it only: client, run id, its job, and any fix notes. Check that its output file exists before going on.

| Step | Agent | Must exist after |
|---|---|---|
| 1 | researcher | topics.json |
| 2 | competitor | swipe-file.csv, or a clear reason |
| 3 | validator | next-reel.md |
| 4 | script-writer | script.json |
| 5 | voiceover | voice.wav, timeline.json |
| 6 | motion | reel.mp4 |
| 7 | sfx | sfx.wav |
| 8 | music | final.mp4 |
| 9 | reviewer | review.json |
| 10 | publisher | approval.json |

Hosted board: if `settings.json` has a `board_url` and this session has the `db_write_files` tool, then after every step run `python -m services.board --client NAME --export .board` and write `.board/state.json` to `boards/NAME` in that artifact. It is only for watching: if it fails, carry on.

validator, voiceover, motion, sfx, music and reviewer mark their own step. For researcher, competitor and script-writer, you mark it: `python -m engine step --client NAME --run ID AGENT working` before, `done --note "short result"` after. Use `skipped --note "why"` only for competitor. The live board shows these marks, so they must be true.

If the owner gave the topic, write it to `topics.json` with a source, skip steps 1-2 and still run the validator.

## Fix loop
Review failed: run `python -m engine fix-round --client NAME --run ID`, send each issue to its owner agent, earliest step first, then rerun every step after it and review again. When no fix rounds are left, go to publisher: the open issues are sent with the video.

## Changes
`inbox` shows what the owner wrote. Decide which agent owns it, then follow the fix loop. Every new version needs a new review and a new approval.

## After posting
When a reel is 48 hours old, run the analyst and mark it: `step ... analyst done`.

## Finish
Tell the owner in a few lines: topic and why, length, review result, open issues, and that it is waiting in Telegram. Never approve, never post, never set `publish_mode` to live.
