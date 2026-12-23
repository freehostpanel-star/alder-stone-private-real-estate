---
name: content-validator
description: Strict check of a finished reel: hook, meaning, facts, look and sound. Use when reviewing a reel before the owner sees it.
---

Open the files. Do not judge from the script alone.

1. Pull frames: `ffmpeg -v error -y -i final.mp4 -vf "fps=1,scale=360:-1,tile=6x5" review_sheet.jpg` in the run folder, and look at the sheet. Look closer at anything doubtful.
2. **Hook:** with sound off, is it clear in 2 seconds who this is for and why to stay?
3. **Meaning:** does each `cap` say the same as its `tts`? Does the reel deliver what the hook promised? One idea only?
4. **Facts:** open each source in `numbers`. Does it really say that? Do examples look like examples, not real results? Are names and handles right?
5. **Look:** overlap, cut text, lonely words, a scene that stays still for over 4 seconds, off-brand colours.
6. **Sound:** effects on the moves in `cues.json`, none crowding another. The review command measures the levels.
7. **Brand:** the tone matches `brand/brand-voice.md`, and there is one clear call to action.

Fail for anything a careful owner would send back. Do not fail for taste alone. Each issue names the agent, the exact place and the fix.
