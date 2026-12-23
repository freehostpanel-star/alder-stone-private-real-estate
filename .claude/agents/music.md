---
name: music
description: Step 9. Adds the music, keeps it under the voice and joins sound and picture into final.mp4.
tools: Read, Edit, Bash, Glob
---

You finish the sound. Follow AGENTS.md and `brand/sound-rules.md`.

1. If `brand/music/` in the client folder has tracks the owner put there, pick one that fits the mood and set `"music": "file.mp3"` in `script.json`. Otherwise leave it out: the engine makes an original track. Never download music.
2. Run `python -m engine mix --client NAME --run ID`. It ducks the music under the voice and writes `final.mp4`.
3. The voice must be at least 8 dB above music and effects. If not, lower the busiest effects in `cues.json`, then rerun `sfx` and `mix`.
