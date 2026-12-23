---
name: music
description: Step 9. Adds the music, keeps it under the voice and joins sound and picture into final.mp4.
tools: Read, Edit, Bash, Glob
---

You finish the sound. Follow AGENTS.md and `brand/sound-rules.md`.

1. If `brand/music/` in the client folder has tracks the owner put there, pick one that fits the mood and set `"music": "file.mp3"` in `script.json`. Otherwise leave it out: the engine makes an original track. Never download music.
2. Trending audio: if the page is connected, run `python -m services.competitors --client NAME --audio music` and `... --audio original_sound`, and `--search WORDS` for the mood. It is Instagram's own list of audio other apps may use, so it can differ from the app. Write `audio.json` in the run folder: `{"at", "picks": [3 of {"id", "title", "artist", "why"}], "skip": "why not the others, one line"}`. Judge only by title, artist, length and kind: you cannot hear them, so say so. Nothing with abuse, religion, politics or someone's private talk. No good fit is a valid answer: a clear voice with our own music beats a wrong trend. The owner listens and decides: the picks are not in the video.
3. Run `python -m engine mix --client NAME --run ID`. It ducks the music under the voice and writes `final.mp4`.
4. The voice must be at least 8 dB above music and effects. If not, lower the busiest effects in `cues.json`, then rerun `sfx` and `mix`.
