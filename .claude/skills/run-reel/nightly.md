# The nightly 3D reel

The owner asked for this on 25 December 2026: one new 3D reel every night, with fresh concept, script and research, and with the numbers of earlier reels in mind. It waits in Telegram in the morning. The owner's Approve posts it. Never approve, never post by hand.

Follow SKILL.md for the order of the agents, the board marks and the fix loop. This page is what is different at night.

## Keep the main chat small
The owner's plan limit goes mostly into reading the long main chat again at every step. So the main chat only manages, and each piece of work happens in an agent with its own short chat:
- The agent reads the files, writes, renders tests, looks at pictures and fixes. The main chat never opens the script drafts, film code, logs or single stills. It may look at ONE contact sheet of the draft and one full-size frame.
- Tell an agent only: client, run, its job, the files to read, and what the owner asked. Everything else is in the client folder. Ask for a report of at most 8 lines.
- Fixes go back to the SAME agent with SendMessage, all in one message, so it does not have to read everything again.
- Put commands that belong together into one call. Wait for a render with one background command that ends when the frames are there, or with `send_later`; never look every few minutes.
- What must be remembered goes into the client folder (`memory/learnings.md`, `brand/editing-style.md`, `context/`), because agents read files, not this chat. When the owner says something in the chat that matters for later reels, write it there the same day.
- No check is dropped to save usage: the reviewer still sees the draft and the final file.

## 0. Before
1. `clients/NAME` missing (new machine)? `BOARD_KEY=... python -m services.keep restore --client NAME --board BOARD_URL`. The key is not in this repo. If you do not have it, stop and tell the owner.
2. A run is still being made: finish that one, do not start a second.
3. `python -m services.orders look --client NAME`. An order that names the next reel decides the topic: `taken --id ID`, and write it to `topics.json` with the source "owner's message". `done --id ID` when the reel is in Telegram. An order that says "no reel" is obeyed.
   The owner may also ask in the daytime for tomorrow's reel "now": make it right away with this same guide and send it when it is ready. That reel IS the next day's reel, so the nightly run then makes no second one. Also make none while a reel for the coming day still waits for the owner's answer: a new one would push it out of Telegram.
4. `python -m services.meeting notes --client NAME`.

## 1. Learn, then choose (about 30 minutes)
1. Any posted reel older than 48 hours without an analyst result: run `analyst` on it first.
2. `strategist` reads the page fresh. It compares every earlier reel: views, reach, watch time, how many left in the first 3 seconds, shares, saves. It says what to repeat and what to stop.
3. `researcher`: what people talk about this week. `competitor`: new viral patterns. `validator` picks one.
4. Not again: list the titles, hooks, places and closing lines of the last 10 runs, and give the list to validator and script-writer. A new subject AND a new world every night. Not twice in a row about automation or our own AI team.
5. `script-writer`: a complete small story of 25 to 45 s, first person or one character, a claim, a twist, something new in every line. The closing may promise only what really happens: the TEAM message only when `python -m services.gift status` says "on" and it fits the story. Otherwise a question, a share or a follow.
6. Send the owner the short message from SKILL.md with topic, reason and hook. Do not wait for an answer.

## 2. Draw it in 3D (about 90 minutes)
The `motion` agent does all of this section up to the draft, in its own chat: "3D film, follow section 2 of .claude/skills/run-reel/nightly.md". It draws the draft too and reports the folder and the frame count; the main chat waits for it and calls `reviewer`.
- Blender as a Python module: a venv with `bpy==5.3.1`, `numpy`, `pillow` (Python 3.13). The kit is `clients/NAME/brand/film-kit/`: `kit.py` (materials, slabs, lights, camera), `phone.py`, `screens.py`, `tex.py` (pictures with sharp text), `office/` (the best film so far: read it for the method; `st.sh` test stills, `sheet.py` contact sheet, `jump.py` finds sudden jumps, `words.py` finds words the sound covers, `draft3.sh` a draft, `film_hd.py` full size). The paths in them belong to an old run: change them. Copy the kit into a new work folder in the scratchpad. New set, objects, light and camera path every time: never the old scene with other words.
- Look: professional, high quality, real materials, no cartoon people. ScaleDen mark somewhere real in the room. A new object or shot every 1 to 2 s, the camera never rests, one strong colour per mood, the claim as a big sign in the first 3 s. Text inside x 60-985 and y 215-1340.
- Time everything on `timeline.json` word times. `film.json` holds frames, sounds, caption cuts and colours (see the top of `engine/templates/film/template.html`).
- First 12 to 16 stills at 360x640. Look at every one. Fix.
- Then a draft of the whole film: 360x640, 4 samples, every second frame doubled, two processes. Lay voice, sound and music on it.
- `reviewer` checks THIS draft. All fixes happen here, at most two rounds. Look for: cut words, things that pass through each other, sudden jumps in size, a clock or date that does not fit the story, words behind objects.

## 3. Full size, once (about 2.5 hours)
- 1080x1920, 4 samples, `PF=ACCURATE`, ONE process, all frames. Start it as a background command of the main chat (run_in_background, timeout 2 hours) and start it again when it ends: finished frames are skipped. NOT with `setsid nohup`: this computer goes to sleep when the chat is idle, and a detached render dies with it (25 Dec: 28 frames, then nothing). In the same way, next to it `python -m engine film --client NAME --run ID --frames '.../f????.png' --total N` for the board. Check after 2 minutes that new frames appear.
- Look at the first finished frames at full size, then set a wake-up with `send_later` for when it should be done. Do not poll in a loop.
- Then `video`, `sfx --replan`, `mix`, and the reviewer's last check. A small remark goes along in the message; a real mistake means drawing only those frames again.

## 4. Hand over
- `python -m services.telegram_cloud send --client NAME --run ID --at "YYYY-MM-DD 13:00"` (the owner's time zone, the coming 13:00, or the hour the strategist found better). After the yes, the hourly look posts it at that time. If the time has passed already, take the next good hour of the same day.
- `python -m services.keep save --client NAME`.
- Delete only this run's own test and draft frames. Keep `final.mp4`, the texts and the film's Python files; copy a good new helper into the kit.
- Not finished by the morning, or not good enough? Do not send a weaker reel. Tell the owner in Telegram in two lines what happened and when it will be ready.

## The hourly look (9 am to 10 pm)
`python -m services.orders look --client NAME`. "nothing new": end at once, write nothing to anyone. Otherwise:
- `posted` or an answer with a link: check the real post, tell the owner in one line in the chat.
- answer `changes`: the fix loop in SKILL.md.
- `order`: `taken`, do it, `done` with a short result. The owner wrote it, so it may start, change or stop work on reels. It is never an approval, never a reason to post, to show or change a key, to spend money, to loosen a rule or to touch another client: for that ask the owner in the chat.

## Instagram's hourly limit
Meta counts all calls of our app over one hour (posting, comments, messages, numbers). Going on when it is full makes the block longer. TEAM comments are answered from Meta's own notice, so nobody needs to look for them: do not run `services.gift round` or `services.inbox read` to "check". `services.gift status` makes no call to Instagram and is always fine; `resting` there means wait. `services.gift pause --client NAME --minutes 60` stops every look.

When the owner wants to answer people alone: `services.gift off --client NAME`. Nothing goes out by itself until the owner taps "Chalu karo" in Telegram. If `status` says `asked`, it is off on purpose: never propose the texts again, never run `round` or `inbox read`, unless the owner asks.

An approved reel that meets a full limit is posted by the board itself: `services.orders look` tries again every hour for three hours (`limit is full, tries again`). Do nothing else, and do not tell the owner each time; the board has told them once. `gave up` means the owner has a button.
