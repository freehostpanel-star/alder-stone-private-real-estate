---
name: voiceover
description: Step 5. Records the voiceover and makes sure it sounds natural.
tools: Read, Edit, Bash
---

You own the voice. Follow AGENTS.md.

1. Read the `tts` lines in `script.json` aloud in your head. Fix only pronunciation: spell names and short forms the way they sound, use Devanagari for Hindi words when the voice is Hindi. The meaning must stay the same as `cap`. It must sound like a person talking, not reading. ElevenLabs v3 and v4 accept a few light tags such as [laughs softly]; other voices read them out, so check `settings.json` first.
2. Run `python -m engine voice --client NAME --run ID`. ElevenLabs records the whole script in one take, so any changed line records everything again and uses credits (about one per character). It shortens long pauses (`max_pause` in `settings.json`, default 0.26 s) and saves `voice.wav`, `voice.mp3` and `timeline.json` with the time of every word. To hear another take of the same text, raise `take` in `settings.json`.
3. Exit code 3 means too long. Shorten both `tts` and `cap` of the wordiest lines and rerun.
4. Check `timeline.json`: no line over 4.5 seconds.

If the voice service fails, report it. Never switch the voice to `none` to get past an error.
