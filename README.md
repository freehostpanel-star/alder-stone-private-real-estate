# Content engine

12 AI agents study the page and take one idea to a finished Instagram reel. Neha (Team Lead) checks every handover, and Meera (Comments and DMs) answers people after your tap. Names and roles are in `engine/team.json`. You watch it once in Telegram and say yes. Works for any number of clients. Built by ScaleDen Media.

| Stage | Agents |
|---|---|
| 1 Find the idea | research, competitor, validator |
| 2 Make the reel | script, voiceover, motion |
| 3 Add sound, check | sound effects, music, reviewer |
| 4 Approve and post | **you**, upload, analytics |

## Set up (once)
1. Install Python 3.11+, ffmpeg and Claude Code.
2. `pip install -r requirements.txt` then `python -m playwright install chromium`
3. In Claude Code, in this folder: `/new-client` and answer the questions.
4. In `clients/NAME/`, copy `.env.example` to `.env` and fill it in yourself.

## Every day
- Make a reel: `/run-reel` in Claude Code
- Approvals and posting (keep running): `python -m services.telegram_bot`
- Live board: `python -m services.board`, then open http://127.0.0.1:8765. Online board: `vercel.json` and `api/board.js` deploy it on Vercel. It needs `BOARD_PASSWORD` (to watch), `BOARD_KEY` (to send) and storage there: Upstash Redis (free plan is enough) or a private Blob store (its free plan stops after 10,000 reads a month). Put the same `BOARD_KEY` in the client's `.env` and the address in `settings.json` as `board_url`.
- Give the team work: "Message the team" on the online board, or a plain message to the bot. `python -m services.orders look --client NAME` fetches it. A copy of the client's private folder, without keys and videos: `python -m services.keep save --client NAME`.

## Going live
Every client starts in **test mode**: approving posts nothing. When a test reel looks right, set `"publish_mode": "live"` in `clients/NAME/settings.json`. Approved reels are then posted at `post_time`.

## What protects you
- Nothing is posted unless a person on the approver list approved that exact video and caption. Any later edit cancels the approval.
- A crash while posting never causes a second post.
- Each client has its own keys, data and approval chat. Client folders are never committed.

## Good to know
- **Posting from Telegram:** in live mode the reel arrives with a "✅ Post karo" button. That tap posts exactly that video and caption, once. Only the approver's tap counts; a changed video or caption is refused. If Instagram gives no clear answer the board says so and never tries again by itself. `python -m services.telegram_cloud rehearse --client NAME` uploads a reel for Instagram to check and publishes nothing. With `send --at "2026-12-25 13:00"` the tap approves now and the board posts at that time; until then the same chat has buttons to post at once or stop it.
- **Comments, DMs and bio:** `python -m services.inbox read --client NAME` collects what waits, the `inbox` agent writes answers, `... drafts` puts each one in Telegram, and only a tap sends it. DMs can be answered for 24 hours after their last message, and a commenter can get one DM within 7 days. Instagram lets no app change a bio, so the new text comes with a copy button.
- **The reel, while it is made:** the tab "The reel" on the online board plays the frames drawn so far and fills one track per agent: script, voice, picture, effects, music. "Replay last run" shows it again, labelled as a replay.
- **Meeting room:** "Meet the team" on the online board opens a voice talk with the agents you pick. Two kinds: a **team meeting** (ask, give changes) and a **growth meeting**, where every agent brings an idea from its own craft, they discuss it, and the ideas are pinned on a board where you choose. Bring people in or let them go while it runs, tap two agents to hear them talk it out, and Neha answers for her team when something went wrong. Set it up once with `python -m services.meeting setup` (needs ElevenLabs). It speaks inside the board; for Google Meet, share the board's tab with sound. Google has no way to let an AI join and speak in Meet.
- The voice is ElevenLabs when its key is set, otherwise Microsoft's free voice. Pick the person with `voice_id` in the client's `settings.json`.
- Competitor lookup on Instagram needs a Facebook-login token and only sees public professional accounts.
- Tests: `python -m pytest -q`
- Fonts: SIL Open Font License. Template and music generator from Reel Engine by ScaleDen Media.
