"""Ranks topics. The validator agent gives the scores and reasons; the maths and the repeat check are done here."""
import difflib
from .config import read_json


def past_topics(client, skip=None):
    out = []
    for p in sorted(client.runs.glob("*/script.json")) if client.runs.exists() else []:
        if p.parent.name != skip: out.append(read_json(p).get("title", ""))
    return [t for t in out if t]


def rank(client, topics, skip=None):
    w, past, rows = client.settings["topic_weights"], past_topics(client, skip), []
    for t in topics:
        why = []
        if not t.get("sources"): why.append("no source link")
        s = t.get("scores", {})
        miss = [k for k in w if not isinstance(s.get(k), (int, float)) or not 0 <= s[k] <= 10]
        if miss: why.append("missing scores: " + ", ".join(miss))
        same = next((p for p in past if difflib.SequenceMatcher(None, p.lower(), t["topic"].lower()).ratio() > .75), None)
        if same: why.append(f"too close to a past reel: {same}")
        rows.append({**t, "total": 0 if miss else round(sum(w[k] * s[k] for k in w) / sum(w.values()), 2), "blocked": why})
    return sorted(rows, key=lambda r: (bool(r["blocked"]), -r["total"]))


def pick(run):
    rows = rank(run.client, read_json(run.path("topics.json"), []), run.id); ok = [r for r in rows if not r["blocked"]]
    if not ok: raise ValueError("no usable topic: " + "; ".join(f"{r['topic']} ({', '.join(r['blocked'])})" for r in rows))
    b = ok[0]
    md = [f"# Next reel: {b['topic']}", "", f"- Score: {b['total']}/10", f"- Why now: {b.get('why_now', '')}", f"- Angle: {b.get('angle', '')}",
          f"- Format: {b.get('format', '')}", "- Sources: " + ", ".join(b["sources"]), "", "One pick. The others, for the record:", ""]
    md += [f"- {r['total']} {r['topic']}" + (f" (blocked: {', '.join(r['blocked'])})" if r["blocked"] else "") for r in rows if r is not b]
    run.path("next-reel.md").write_text("\n".join(md) + "\n", encoding="utf-8")
    return b, rows
