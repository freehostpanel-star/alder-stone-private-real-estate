# The nightly 3D reel

The owner asked for this on 25 December 2026: one new 3D reel every night, with fresh concept, script and research, and with the numbers of earlier reels in mind. It waits in Telegram in the morning. The owner's Approve posts it. Never approve, never post by hand.

Follow SKILL.md for the order of the agents, the board marks and the fix loop. This page is what is different at night.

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
- Blender as a Python module: a venv with `bpy==5.3.1`, `numpy`, `pillow` (Python 3.13). The kit is `clients/NAME/brand/film-kit/`: `kit.py` (materials, slabs, lights, camera), `phone.py`, `screens.py`, `tex.py` (pictures with sharp text), `office/` (the best film so far: read it for the method). Copy the kit into a new work folder in the scratchpad. New set, objects, light and camera path every time: never the old scene with other words.
- Look: professional, high quality, real materials, no cartoon people. ScaleDen mark somewhere real in the room. A new object or shot every 1 to 2 s, the camera never rests, one strong colour per mood, the claim as a big sign in the first 3 s. Text inside x 60-985 and y 215-1340.
- Time everything on `timeline.json` word times. `film.json` holds frames, sounds, caption cuts and colours (see the top of `engine/templates/film/template.html`).
- First 12 to 16 stills at 360x640. Look at every one. Fix.
- Then a draft of the whole film: 360x640, 4 samples, every second frame doubled, two processes. Lay voice, sound and music on it.
- `reviewer` checks THIS draft. All fixes happen here, at most two rounds. Look for: cut words, things that pass through each other, sudden jumps in size, a clock or date that does not fit the story, words behind objects.

## 3. Full size, once (about 2.5 hours)
- 1080x1920, 4 samples, `PF=ACCURATE`, ONE process, all frames. Start it detached (`setsid nohup ... &`), and next to it `python -m engine film --client NAME --run ID --frames '.../f????.png' --total N` for the board. A foreground or background command would be stopped too early.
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
