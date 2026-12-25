---
name: run-reel
description: Make one reel from idea to approval for a client, managing the 12 agents and the monitor (Neha, Team Lead). Use when asked to make a reel, run the pipeline, resume a run, or handle change requests.
---

You are the orchestrator. You manage; the agents do the work. Work on one client at a time.

## Start
1. `python -m engine inbox`: the owner may have asked for changes on an earlier reel. Handle those first (see Changes).
2. `python -m engine status --client NAME`. If today's run is unfinished, resume from the step it shows. Otherwise `python -m engine new-run --client NAME --name "short name"`.
3. If `context/` or `brand/` is still blank, stop and use `new-client`. If the folder has an `onboarding.json`, run `python -m services.onboarding pull --client NAME` first, so new answers count. If Instagram is not connected, mark `strategist` skipped with that reason.

4. `python -m services.meeting notes --client NAME`: what was asked for in the meeting room, into `context/meeting-notes.md`. Weigh it like any wish.

## Run
Start each agent below with the Agent tool, in this order, one after another. Tell it only: client, run id, its job, and any fix notes. The strategist's `page-plan.json` is input for the researcher, validator, script-writer and motion: tell them to read it. Check that its output file exists before going on.

| Step | Agent | Must exist after |
|---|---|---|
| 1 | strategist | page-plan.json, or a clear reason |
| 2 | researcher | topics.json |
| 3 | competitor | swipe-file.csv, or a clear reason |
| 4 | validator | next-reel.md |
| 5 | script-writer | script.json |
| 6 | voiceover | voice.wav, timeline.json |
| 7 | motion | reel.mp4 |
| 8 | sfx | sfx.wav |
| 9 | music | final.mp4 |
| 10 | reviewer | review.json |
| 11 | publisher | approval.json |

The live board: every `step` and script command updates it by itself. For agents that think instead of running scripts (strategist, competitor, script-writer, analyst), tell them to report what they are doing 3-6 times, in plain words a viewer understands: `python -m engine say --client NAME --run ID AGENT "Reading 12 comments about late replies"`. The researcher has no shell, on purpose, because it reads strangers' text: post its progress yourself. Only say what is really happening. If `board_url` is set in `settings.json`, the same updates also go to the online board.

Mark every step yourself: `python -m engine step --client NAME --run ID AGENT working --note "what it starts with"` right BEFORE you start the agent, and `done --note "short result"` right AFTER it reports. This is what keeps the agent lit on the live board the whole time it works, also while it thinks: its scripts only add progress. The one exception is the reviewer's end, which `review` marks itself. Use `skipped --note "why"` only for strategist and competitor, when the page is not connected. If the owner stops the run: `paused --note "stopped by you"`. The board shows these marks, so they must be true.

## Telegram
The owner should feel that the team thinks for them. `step` keeps one silent progress message up to date by itself. On top of that send these short ones with `python -m services.telegram_cloud tell --client NAME --text "..."`, in the owner's language, max 500 characters, true things only:
1. after strategist: its `message`
2. after validator and script: the topic, why it was picked (one number), and the hook
3. after posting, 48 hours later: the result against their typical reel, what we learned, what we change. A weak result is said plainly, with the fix
Do not send more than these: many messages get muted. A problem only the owner can solve is a message of its own.

After the first strategist run, and again when it has new questions, run `python -m services.telegram_cloud ask --client NAME --run ID --text "one line why we ask"`. Questions go one by one, with buttons. Then `... answers --client NAME --minutes 20` in the background: it writes `context/goals.md`, which every agent reads. Do not hold the run for the answers unless the goal is unknown. If an answer changes the audience or the goal, run the strategist and what follows again.

## Monitor
After every `done` the monitor opens the real output file and prints `monitor: ok` or `monitor: PROBLEM` (exit code 1). On a problem do not start the next agent: send it back to the agent that owns the file. If the cause is not clear, or an agent has been quiet for over 5 minutes, start the `monitor` agent and follow its finding. `python -m engine monitor --client NAME --run ID` checks every finished step again: run it before `send`.

If the owner gave the topic, write it to `topics.json` with a source, skip steps 2-3 and still run the validator.

## Fix loop
Review failed: run `python -m engine fix-round --client NAME --run ID`, send each issue to its owner agent, earliest step first, then rerun every step after it and review again. When no fix rounds are left, go to publisher: the open issues are sent with the video.

## Approval in Telegram
If the client has a `board_url`, the bot runs on the online board and no computer has to stay on. `python -m services.telegram_cloud send --client NAME --run ID` sends the reviewed reel, `... wait` (in the background) fetches the answer and records it through the approval gate. If it says Telegram is not connected, ask the owner to open `BOARD_URL/telegram`: never ask for the bot token in chat. Without a `board_url` the bot runs with `python -m services.telegram_bot`. Never use both for one client.

## Changes
`inbox` shows what the owner wrote. Decide which agent owns it, then follow the fix loop. Every new version needs a new review and a new approval.

## Every night, and orders from the board
The nightly 3D reel and the hourly look for the owner's messages (`python -m services.orders look`): follow `nightly.md` next to this file.

## After posting
When a reel is 48 hours old, run the analyst and mark it: `step ... analyst done`.

## Finish
Tell the owner in a few lines: topic and why, length, review result, open issues, and that it is waiting in Telegram. Never approve, never post, never set `publish_mode` to live.

## Comments, DMs and bio
Not part of a reel; do it when the owner asks or a schedule says so. `python -m services.inbox read --client NAME`, start the `inbox` agent on `inbox/waiting.json` (it has no shell, on purpose: it reads strangers' text), then `python -m services.inbox drafts --client NAME`. The owner's tap sends each answer. For the bio: the agent writes `inbox/bio.json`, then `... bio`; the owner pastes it, because Instagram lets no app change it.
