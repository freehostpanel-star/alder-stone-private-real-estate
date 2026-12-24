"""Motion: draws the reel frame by frame in Chromium, several parts at once, and checks nothing is cut off."""
import concurrent.futures as cf, json, multiprocessing as mp, os, pathlib, subprocess
from .config import ROOT, read_json, write_json
from .making import EVERY, folder, shrink
from .media import FPS, H, W, envelope, ff, load

LAYOUT_JS = """(i)=>{const out=[];const scene=document.querySelectorAll('.scene')[i];const cap=document.getElementById('cap');
 const zone={l:60,r:985,t:215,b:1340};const seen=new Set();
 const w=document.createTreeWalker(scene,NodeFilter.SHOW_TEXT);let n;
 while(n=w.nextNode()){if(!n.textContent.trim())continue;const p=n.parentElement;if(!p.checkVisibility({checkOpacity:true}))continue;
  const r=document.createRange();r.selectNodeContents(n);const b=r.getBoundingClientRect();if(!b.width||b.right<0||b.left>1080||b.bottom<0||b.top>1920)continue;
  if(b.left<zone.l||b.right>zone.r||b.top<zone.t||b.bottom>zone.b){const s=n.textContent.trim().slice(0,40);if(!seen.has(s)){seen.add(s);
   out.push(`"${s}" is outside the safe area (${Math.round(b.left)},${Math.round(b.top)} to ${Math.round(b.right)},${Math.round(b.bottom)})`)}}
  let q=p;while(q&&q!==scene){const c=q.getBoundingClientRect();if(b.right>c.right+3&&getComputedStyle(q).overflow==='hidden'){out.push(`"${n.textContent.trim().slice(0,40)}" is cut off by its box`);break}q=q.parentElement}}
 return out}"""


# soft light on black shows steps when it is squeezed: more bits, and a little grain that hides them
def film_x264(seconds):
    """As good as possible, but the whole file stays near 45 MB: Telegram's bots refuse anything over 50."""
    rate = int(min(14_000, 320_000 / max(1, seconds)))
    return ["-vf", "noise=c0s=2:c0f=t", "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-maxrate", f"{rate}k", "-bufsize", f"{rate}k"]


def _page(p, init, template):
    exe = os.environ.get("REEL_CHROMIUM")
    br = p.chromium.launch(**({"executable_path": exe} if exe else {}))
    pg = br.new_page(viewport={"width": W, "height": H}); pg.add_init_script(init)
    pg.goto((ROOT / "engine" / "templates" / template / "template.html").as_uri())
    pg.evaluate("window.READY"); pg.wait_for_timeout(300)
    return br, pg


def _part(args):
    init, template, first, last, out, small, seconds = args
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        br, pg = _page(p, init, template)
        proc = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "image2pipe", "-framerate", str(FPS), "-c:v", "mjpeg", "-i", "-",
                                 *(film_x264(seconds) if template == "film" else ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-maxrate", "6M", "-bufsize", "12M"]), "-profile:v", "high",
                                 "-pix_fmt", "yuv420p", "-g", "60", "-threads", "1", str(out), *shrink(first), str(pathlib.Path(small) / "%04d.jpg")], stdin=subprocess.PIPE)
        for f in range(first, last):
            if (f - first) % 15 == 0: pathlib.Path(f"{out}.n").write_text(str(f - first))
            pg.evaluate(f"window.setTime({f / FPS})"); proc.stdin.write(pg.screenshot(type="jpeg", quality=97 if template == "film" else 92))
        proc.stdin.close(); code = proc.wait(); br.close()
    if code: raise RuntimeError("ffmpeg failed while rendering")
    return out


def add_images(run, tl):
    """Chat photos come only from this client's own brand/images folder."""
    for m in (m for sc in tl["scenes"] for m in sc.get("messages", []) if m.get("image")):
        p = run.client.dir / "brand" / "images" / pathlib.PurePath(m["image"]).name
        if not p.is_file(): raise FileNotFoundError(f"chat photo not found: {p}")
        m["image"] = p.resolve().as_uri()
    return tl


def own_scene(run):
    """A reel can bring its own drawn story (scene.js, see templates/story). Without it the card template is used."""
    p = run.path("scene.js"); return p.read_text(encoding="utf-8") if p.exists() else ""


def film(run):
    """A reel can also bring a rendered film: numbered frames and film.json (see templates/film)."""
    f = read_json(run.path("film.json"))
    if not f: return None
    n = len(list(run.dir.glob(f["frames"].replace("%04d", "????")))); need = int(round(read_json(run.path("timeline.json"))["duration"] * FPS))
    if n < need: raise RuntimeError(f"the film has {n} frames, the voice needs {need}")
    return {**f, "count": n, "base": run.dir.resolve().as_uri() + "/"}


def template(run):
    return "film" if run.path("film.json").exists() else "story" if own_scene(run) else run.client.settings.get("template", "reel")


def _init(run):
    tl = add_images(run, read_json(run.path("timeline.json")))
    env = envelope(load(run.path("voice.wav")), tl["duration"])
    js = lambda v: json.dumps(v, ensure_ascii=False)
    return tl, f"window.BRAND={js(run.client.brand_for_render())};window.TIMELINE={js(tl)};window.ENVELOPE={js(env)};" + (f"window.SCENE_JS={js(own_scene(run))};" if own_scene(run) else "") + (f"window.FILM={js(film(run))};" if film(run) else "")


def make_stills(run):
    """One still per scene plus a layout report. Always look at these before the full render."""
    from playwright.sync_api import sync_playwright
    tl, init = _init(run); tpl = template(run); d = run.path("stills"); d.mkdir(exist_ok=True)
    for old in d.glob("*.jpg"): old.unlink()
    problems, files = [], []
    with sync_playwright() as p:
        br, pg = _page(p, init, tpl)
        for i, sc in enumerate(tl["scenes"]):
            pg.evaluate(f"window.setTime({max(sc['start'], sc['end'] - .25)})")
            problems += [f"scene {i+1}: {x}" for x in pg.evaluate(LAYOUT_JS, i)]
            f = d / f"scene{i+1}.jpg"; pg.screenshot(path=str(f), type="jpeg", quality=85); files.append(f)
        if tpl in ("story", "film"): write_json(run.path("moves.json"), pg.evaluate("window.CUES"))
        for l in tl["lines"]:
            pg.evaluate(f"window.setTime({(l['start'] + l['end']) / 2})")
            b = pg.evaluate("(()=>{const r=document.getElementById('capIn').getBoundingClientRect();return [r.left,r.right,r.bottom]})()")
            if b[0] < 60 or b[1] > 985 or b[2] > 1580:
                problems.append(f"caption \"{l['cap'][:40]}\" is too long for its space")
        br.close()
    write_json(run.path("layout.json"), {"problems": problems})
    return files, problems


def make_video(run):
    run.progress("motion", "Building the scenes and checking that no text is cut off"); files, problems = make_stills(run)
    tl, init = _init(run); tpl = template(run); total = int(round(tl["duration"] * FPS))
    n = max(1, min(4, (os.cpu_count() or 2))); cuts = [*(round(total * i / n / EVERY) * EVERY for i in range(n)), total]
    folder(run).mkdir(exist_ok=True)
    if tpl != "film":                                   # a film was already watched while it was drawn: its frames now get their captions
        for old in folder(run).glob("*.jpg"): old.unlink()
    parts = [run.path(f"part{i}.mp4") for i in range(n)]
    with cf.ProcessPoolExecutor(n, mp_context=mp.get_context("spawn")) as ex:
        jobs = [ex.submit(_part, (init, tpl, cuts[i], cuts[i + 1], parts[i], str(folder(run)), (cuts[-1] - cuts[0]) / FPS)) for i in range(n)]
        run.progress("motion", f"Drawing {total} frames of {len(tl['scenes'])} scenes", 0)
        while cf.wait(jobs, timeout=1.5, return_when=cf.FIRST_EXCEPTION).not_done and not any(j.done() and j.exception() for j in jobs):
            got = sum(int(q.read_text() or 0) for i in range(n) if (q := pathlib.Path(f"{parts[i]}.n")).exists())
            run.progress("motion", f"Drawing frame {got} of {total}", 100 * got / total, log=False)
        for j in jobs: j.result()
    run.progress("motion", "Joining the parts into one video")
    lst = run.path("parts.txt"); lst.write_text("".join(f"file '{p.name}'\n" for p in parts), encoding="utf-8")
    ff("-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", "-movflags", "+faststart", run.path("reel.mp4"))
    for p in [*parts, lst, *run.dir.glob("part*.n")]: p.unlink()
    ff("-ss", max(.5, tl["scenes"][0]["end"] - .3), "-i", run.path("reel.mp4"), "-frames:v", "1", "-vf", "scale=540:-1", run.path("cover.jpg"))
    return problems
