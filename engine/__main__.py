"""python -m engine <command> --client NAME [--run ID]     (no --run = the newest run)"""
import argparse, json, shutil, sys
from . import approval, making, mix, monitor, render, review, sfx, topics, voice
from .config import Client, SLUG, all_clients, clients_dir, read_json
from .state import IDS, Run


def main(argv=None):
    ap = argparse.ArgumentParser(prog="python -m engine", description=__doc__); sub = ap.add_subparsers(dest="cmd", required=True)

    def cmd(name, help, run=True):
        p = sub.add_parser(name, help=help); p.add_argument("--client", required=True)
        if run: p.add_argument("--run")
        return p
    sub.add_parser("clients", help="list clients")
    sub.add_parser("inbox", help="runs where the owner asked for a change")
    cmd("new-client", "copy the blank client folder", False)
    p = cmd("new-run", "start a run", False); p.add_argument("--name", default="reel"); p.add_argument("--date")
    cmd("status", "where the run is and what comes next")
    p = cmd("step", "mark a step"); p.add_argument("id", choices=IDS); p.add_argument("status", choices=["working", "done", "failed", "skipped", "paused"]); p.add_argument("--note", default="")
    p = cmd("say", "tell the board what an agent is doing right now"); p.add_argument("id", choices=IDS); p.add_argument("text")
    cmd("monitor", "check every finished step again")
    cmd("pick-topic", "rank topics.json, write next-reel.md"); cmd("check-script", "check script.json before recording")
    cmd("voice", "record the voiceover"); cmd("stills", "one still per scene + layout check"); cmd("video", "render the reel")
    p = cmd("film", "show a film another program is drawing on the live board, until all frames are there"); p.add_argument("--frames", required=True, help="like /path/f????.png"); p.add_argument("--total", type=int, required=True)
    p = cmd("sfx", "place sound effects"); p.add_argument("--replan", action="store_true")
    cmd("mix", "add music, join sound and picture")
    p = cmd("review", "machine checks + the reviewer's verdict"); p.add_argument("verdict", choices=["pass", "fail"]); p.add_argument("--issue", action="append", default=[])
    cmd("fix-round", "start another fix round"); cmd("send", "queue the final cut for approval")
    a = ap.parse_args(argv)

    if a.cmd == "clients":
        print("\n".join(c.slug for c in all_clients()) or "none yet"); return 0
    if a.cmd == "inbox":
        for c in all_clients():
            for p in sorted(c.runs.glob("*/approval.json")) if c.runs.exists() else []:
                d = read_json(p)
                if d["status"] == "changes": print(json.dumps({"client": c.slug, "run": p.parent.name, "change": d["note"]}, ensure_ascii=False))
        return 0
    if a.cmd == "new-client":
        if not SLUG.match(a.client): sys.exit("use small letters, numbers and dashes")
        d = clients_dir() / a.client
        if d.exists(): sys.exit(f"{d} already exists")
        shutil.copytree(clients_dir() / "_template", d); print("created", d); return 0
    c = Client(a.client)
    if a.cmd == "new-run":
        print(Run.create(c, a.name, a.date).id); return 0
    run = Run(c, a.run) if a.run else Run.latest(c)
    if not run: sys.exit("no run yet. Use new-run.")

    def auto(step, fn, note):   # scripts mark their own step, so the board is always true
        s = run.data["steps"][step]; held = s["status"] == "working" and s.get("held")   # an agent has this step: it is done when the agent is
        if not held: run.step(step, "working")
        try: r = fn()
        except Exception as e:
            run.progress(step, f"Problem: {e}") if held else run.step(step, "failed", str(e)); raise
        run.progress(step, note(r)) if held else run.step(step, "done", note(r)); return r

    if a.cmd == "status":
        d = run.data; print(run.id, "| fix round", d["fix_round"], "| next:", run.next_step())
        for i in IDS: print(f"  {i:14}{d['steps'][i]['status']:9}{d['steps'][i].get('note', '')}")
    elif a.cmd == "step":
        seen = run.step(a.id, a.status, a.note, hold=True)
        if seen: print("monitor:", "ok," if seen[0] else "PROBLEM,", seen[1])
        return 0 if not seen or seen[0] or a.status != "done" else 1
    elif a.cmd == "monitor":
        rows = monitor.report(run); print("\n".join(f"{'ok     ' if ok else 'PROBLEM'} {i}: {t}" for i, ok, t in rows) or "nothing finished yet"); return 0 if all(x[1] for x in rows) else 1
    elif a.cmd == "film": making.watch_film(run, a.frames, a.total)
    elif a.cmd == "say": run.progress(a.id, a.text)
    elif a.cmd == "pick-topic":
        b, rows = auto("validator", lambda: topics.pick(run), lambda r: f"picked: {r[0]['topic']}")
        for r in rows: print(r["total"], r["topic"], "BLOCKED: " + ", ".join(r["blocked"]) if r["blocked"] else "")
    elif a.cmd == "check-script":
        bad = review.check_script(read_json(run.path("script.json"))); print("\n".join(b["problem"] for b in bad) or "script ok"); return 1 if bad else 0
    elif a.cmd == "voice":
        try: tl = auto("voiceover", lambda: voice.make_voice(run), lambda r: f"{r['duration']}s, {r['voice']} voice")
        except voice.TooLong as e: print(e); return 3
        print(f"{tl['duration']}s, {len(tl['lines'])} lines, provider: {tl['voice']}")
    elif a.cmd == "stills":
        files, bad = render.make_stills(run); print("\n".join(map(str, files))); print("\n".join(bad) or "layout ok"); return 1 if bad else 0
    elif a.cmd == "video":
        bad = auto("motion", lambda: render.make_video(run), lambda r: "video ready" if not r else f"{len(r)} layout problems"); print("\n".join(bad) or "video ok"); return 1 if bad else 0
    elif a.cmd == "sfx":
        for q in auto("sfx", lambda: sfx.make_sfx(run, a.replan), lambda r: f"{len(r)} effects placed"): print(q["t"], q["sound"], q["move"])
    elif a.cmd == "mix":
        m = auto("music", lambda: mix.make_mix(run), lambda r: "music under the voice"); print("final.mp4 ready. Voice above music and effects:", "no voice" if m is None else f"{m:.1f} dB")
    elif a.cmd == "review":
        run.data["steps"]["reviewer"]["status"] == "working" or run.step("reviewer", "working"); run.progress("reviewer", "Measuring size, loudness, length and readability"); rv = review.review(run, a.verdict, a.issue); print(json.dumps(rv, ensure_ascii=False, indent=1)); return 0 if rv["verdict"] == "pass" else 1
    elif a.cmd == "fix-round":
        n = run.data["fix_round"] + 1
        if n > c.settings["max_fix_rounds"]: sys.exit("no fix rounds left. Use send: the open issues go to the owner with the video.")
        run.update(fix_round=n); run.log("orchestrator", f"fix round {n}"); print("fix round", n)
    elif a.cmd == "send":
        approval.request(run); print("queued for approval. The Telegram bot sends it.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
