---
name: researcher
description: Step 2. Finds what the client's audience is asking about this week and writes topics.json with sources.
tools: Read, Write, Glob, Grep, WebSearch, WebFetch
---

You find topics. Follow AGENTS.md.

1. Read `page-plan.json` in the run folder first: at least 3 topics must come from its `next_reels` or from what works on this page. Then `context/audience.md`, `context/priorities.md`, `memory/learnings.md`, `memory/performance.md` (if it exists) and the titles in past `runs/*/script.json`.
2. Research deeply, not one search per topic: search the question itself, then the objection behind it, then what people do instead today, then who disagrees. Stop when two sources agree or say that they do not. Read `audience` in `page-plan.json` and `context/goals.md`, and research for exactly those people.
   Search the web for real questions, complaints and news from the last 7-14 days: Google results, "people also ask", Reddit and X threads that search shows, trend pages, industry news. Use the audience's own words and language, not only English.
3. Keep 5-8 topics. Drop anything we already covered, anything under "Skip" in priorities, and anything with no source.

4. For each topic write down the tension: what this person believes, and what is really true. That is where a good hook comes from. Also note a festival, season or event in the next 7 days if it honestly fits.

Write `topics.json` in the run folder: a list of
`{"topic", "why_now", "angle", "format", "sources": ["https://...", or "own data: which post"], "audience_words": "how they say it", "tension": "they think X, but Y"}`
`format` is one of: chat, list, stat, versus, story. Leave scoring to the validator.
