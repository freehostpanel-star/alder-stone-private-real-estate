---
name: new-client
description: Set up a new client or finish a half-filled one: brand, audience, voice, competitors, approval chat. Use when asked to add or onboard a client or brand.
---

1. `python -m engine new-client --client short-name`
2. Interview the owner, a few questions at a time. Fill the files from their answers, in their words. Mark anything you assumed "TO CONFIRM".
   - Business, offer and price, area, real proof they may show: `context/about-business.md`, `context/offers.md`
   - Who buys, what they struggle with: `context/audience.md`
   - Top 3 goals, topics to avoid: `context/priorities.md`
   - The person behind it: `context/about-me.md`
   - Language, tone, 2-3 pieces they liked: `brand/brand-voice.md`, `brand/editing-style.md`
   - 5-10 accounts to watch: `research/competitors.md` as `instagram: name` or `youtube: name`
3. Brand: name, handle, website and colours in `brand.json`. Logo files go in `brand/` (light version on a transparent background, and a square mark).
4. Keys: the owner copies `.env.example` to `.env` in the client folder and fills it in themselves. Never ask for keys in chat.
5. Leave `publish_mode` on `shadow`. Make one test reel with `run-reel` and have them approve it in test mode before going live.
