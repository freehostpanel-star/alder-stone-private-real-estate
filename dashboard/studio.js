/* "The reel": the video grows here while the agents make it, next to a time line with one track for each of them.
   The board calls Studio.draw(D, tools) every time something changes. */
window.Studio = (() => {
const css = `
#reel{display:grid;grid-template-columns:auto minmax(0,1fr);gap:20px 34px;padding:22px 24px;align-items:center}
#phone{width:292px;text-align:center}#phone .glass{position:relative;width:100%;aspect-ratio:9/16;border-radius:34px;padding:7px;background:linear-gradient(145deg,#4a525e,#1b1f25 38%,#2c323a);box-shadow:0 26px 70px #000a,inset 0 0 0 1px #ffffff1f}
#phone .in{position:relative;width:100%;height:100%;border-radius:28px;overflow:hidden;background:#090b0e;display:grid;place-items:center}#phone video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .4s}#phone.has video{opacity:1}
#phone .empty{padding:26px;display:grid;gap:14px;justify-items:center}#phone .empty svg{width:78px;height:78px}#phone .empty b{font:650 21px/1.25 Unbounded;text-wrap:balance}#phone.has .empty{visibility:hidden}
#phone .live{position:absolute;left:12px;top:12px;padding:4px 10px;border-radius:9px;background:#090b0ed9;font-size:13px;font-weight:700;display:flex;gap:7px;align-items:center}#phone .live i{width:8px;height:8px;border-radius:50%;background:var(--g)}#phone .live[hidden]{display:none}
#phone.busy .glass{box-shadow:0 0 0 2px var(--g),0 0 44px color-mix(in srgb,var(--g) 42%,transparent)}
#phone .keys{display:flex;gap:8px;justify-content:center;margin-top:14px}#phone .keys button{min-width:104px}#phone .keys [hidden]{display:none}
#cut{min-width:0}#cut .who{display:grid;grid-template-columns:58px minmax(0,1fr) auto;gap:0 15px;align-items:center;margin-bottom:18px}#cut .who svg{width:58px;height:58px;display:block}#cut .who .num{font-size:21px;line-height:1.25}#cut .who p{min-height:1.3em}#cut .pc{font:650 26px Unbounded;font-variant-numeric:tabular-nums}
#tracks{--p:0;position:relative;display:grid;gap:9px}.track{display:grid;grid-template-columns:158px minmax(0,1fr);gap:14px;align-items:center;--hue:var(--g)}.track .by{display:grid;grid-template-columns:36px minmax(0,1fr);gap:0 10px;align-items:center;line-height:1.2}.track .by svg{width:36px;height:36px;grid-row:1/3;display:block}.track .by b{font-size:15px}.track .by span{font-size:13px;color:var(--soft)}
.lane{position:relative;height:60px;border-radius:11px;background:#0d0f12;border:1px solid var(--line);cursor:pointer;overflow:hidden}.track.roll .lane{height:106px}.track.next .lane{border-style:dashed;cursor:default;display:grid;align-items:center;padding-left:14px;font-size:14px;color:#8a929d}.track.next .by{opacity:.6}
.track.working .lane{border-color:var(--g);box-shadow:0 0 22px color-mix(in srgb,var(--g) 34%,transparent)}.track.working:not(.some) .lane::after{content:'';position:absolute;inset:0 auto 0 0;width:32%;background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--g) 40%,transparent));border-right:2px solid var(--g);animation:pass 1.7s ease-in-out infinite alternate}@keyframes pass{from{left:-32%}to{left:100%}}
.lane .wv{position:absolute;inset:7px 0;display:flex;align-items:center;gap:1px}.lane .wv i{flex:1;border-radius:2px;background:var(--c);min-height:2px}
.lane .ws{position:absolute;top:8px;bottom:8px;border-radius:7px;background:color-mix(in srgb,var(--c) 24%,#12151a);border-left:3px solid var(--c);padding:0 7px;font-size:13px;line-height:42px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:background .2s}.lane .ws.on{background:color-mix(in srgb,var(--c) 62%,#12151a);color:#fff}
.lane .fr{position:absolute;top:0;bottom:0;background-size:auto 100%;background-repeat:no-repeat;border-right:1px solid #0b0d10}.lane .dr{position:absolute;bottom:0;height:4px;background:var(--g);box-shadow:0 0 10px var(--g)}
.lane .fx{position:absolute;top:50%;width:11px;height:11px;margin:-5.5px;border-radius:50%;background:var(--c);transition:transform .25s,box-shadow .25s}.lane .fx::before{content:'';position:absolute;left:5px;top:-14px;height:39px;width:1px;background:var(--c);opacity:.45}.lane .fx.on{transform:scale(1.7);box-shadow:0 0 16px var(--c)}
#head{position:absolute;top:0;bottom:0;left:172px;right:0;pointer-events:none}#head i{position:absolute;top:-4px;bottom:-4px;left:calc(var(--p)*100%);width:2px;margin-left:-1px;background:#fff;box-shadow:0 0 10px #fff9}#head[hidden]{display:none}
#ruler{margin:7px 0 0 172px;display:flex;justify-content:space-between;font-size:13px;color:#8a929d;font-variant-numeric:tabular-nums}#ends{margin:14px 0 0 172px;display:flex;gap:9px;flex-wrap:wrap;font-size:14px;color:var(--soft)}#ends span{padding:5px 11px;border-radius:9px;border:1px solid var(--line)}#ends .good{color:var(--ok);border-color:color-mix(in srgb,var(--ok) 45%,transparent)}#ends .due{color:var(--wait);border-color:color-mix(in srgb,var(--wait) 45%,transparent)}
@media(max-width:900px){#reel{grid-template-columns:minmax(0,1fr);padding:18px 16px;justify-items:center}#cut{width:100%}#phone{width:min(238px,70vw)}#cut .who{grid-template-columns:46px minmax(0,1fr) auto;gap:0 11px}#cut .who svg{width:46px;height:46px}#cut .who .num{font-size:17px}#cut .pc{font-size:19px}
.track{grid-template-columns:minmax(0,1fr);gap:5px}.track .by{grid-template-columns:26px auto 1fr;gap:0 8px}.track .by svg{width:26px;height:26px;grid-row:1}.track .by b{font-size:14px}#head{display:none}.track.some .lane::before{content:'';position:absolute;z-index:1;top:0;bottom:0;left:calc(var(--p)*100%);width:2px;background:#fff;box-shadow:0 0 8px #fff9}.track.some .lane{height:46px}.track.roll.some .lane{height:62px}#ruler,#ends{margin-left:0}.lane .ws{font-size:0;padding:0}}`;
const TR = [['script-writer', 'Script', 'words'], ['voiceover', 'Voice', 'voice'], ['motion', 'Picture', 'strip'], ['sfx', 'Effects', 'effects'], ['music', 'Music', 'music']];
const $ = i => document.getElementById(i), mmss = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
let T, S = null, run = null, src = '', url = '', V, small, quiet = false, replay = 0, part = 1;

/* the same character drawn a second time needs its own clip name */
const face = (i, x) => T.av(i).replaceAll('id="c-', `id="${x}c-`).replaceAll('#c-', `#${x}c-`);
function build() {
  const st = document.createElement('style'); st.textContent = css; document.head.append(st);
  $('reel').innerHTML = `<div id="phone"><div class="glass"><div class="in"><div class="empty"></div><video muted loop playsinline aria-label="The reel as far as it is made"></video><div class="live" hidden><i></i><span></span></div></div></div><div class="keys"><button data-k="play">Pause</button><button data-k="sound" hidden>Sound on</button></div></div>
<div id="cut"><div class="who"><div id="s-av"></div><div><div class="num" id="s-n"></div><p class="soft" id="s-d"></p></div><div class="pc" id="s-p"></div></div><div id="tracks">${TR.map(([i, n]) => `<div class="track" id="k-${i}"><div class="by">${face(i, 'k')}<b>${n}</b><span>${T.short(i)}</span></div><div class="lane"></div></div>`).join('')}<div id="head" hidden><i></i></div></div><div id="ruler"></div><div id="ends"></div></div>`;
  V = $('phone').querySelector('video'); small = $('shot').querySelector('video');
  $('phone').onclick = e => { const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return;
    if (k === 'play') { quiet = !V.paused; quiet ? V.pause() : V.play().catch(() => {}); }
    else { V.muted = !V.muted; if (!V.muted) { V.currentTime = 0; quiet = false; V.play().catch(() => {}); } } keys(); };
  $('tracks').onclick = e => { const l = e.target.closest('.lane'), b = l?.getBoundingClientRect(); if (!l || !S?.clip || !S.duration) return; V.currentTime = toClip((e.clientX - b.left) / b.width * S.duration); beat(); };
  V.onplay = V.onpause = keys; (function loop() { if (!document.hidden) beat(); requestAnimationFrame(loop); })();
}
const keys = () => { const [p, s] = $('phone').querySelectorAll('button'); p.textContent = V.paused ? 'Play' : 'Pause'; p.hidden = !S?.clip; s.hidden = !S?.clip?.sound || replay > 0; s.textContent = V.muted ? 'Sound on' : 'Sound off'; };
/* the clip holds only drawn parts, back to back: change its time into the reel's time, and the other way */
const toReel = t => { let last = 0; for (const [a, b] of S.clip.spans) { if (t < b - a) return a + t; t -= b - a; last = b; } return last; };
const toClip = r => { let t = 0; for (const [a, b] of S.clip.spans) { if (r < a) return t; if (r < b) return t + r - a; t += b - a; } return Math.max(0, t - .05); };
function beat() {
  if (!S?.clip || !S.duration) return; const r = toReel(V.currentTime);
  if (part < 1 && r > Math.max(.4, part * S.duration)) V.currentTime = 0;                       // a replay shows only what was drawn by then
  $('tracks').style.setProperty('--p', Math.min(1, r / S.duration));
  if ($('board').dataset.view !== 'reel') return;
  for (const w of document.querySelectorAll('#k-script-writer .ws')) w.classList.toggle('on', r >= +w.dataset.a && r < +w.dataset.b);
  for (const w of document.querySelectorAll('#k-sfx .fx')) w.classList.toggle('on', r >= +w.dataset.a && r < +w.dataset.a + .28);
}
async function load(v) {
  if (src === v) return; src = v; const q = T.client;
  try {
    const x = await fetch(`/api/clip?client=${encodeURIComponent(q)}&v=${encodeURIComponent(v)}`); if (!x.ok) throw 0; const b = await x.blob(); if (src !== v) return;
    const old = url, at = old && S?.clip ? toReel(V.currentTime) : 0, was = !V.paused || !old; url = URL.createObjectURL(b);
    for (const e of [V, small]) { e.src = url; e.onloadedmetadata = () => { if (at && S?.clip) e.currentTime = toClip(at); if (e === small || was && !quiet) e.play().catch(() => {}); }; }
    if (old) setTimeout(() => URL.revokeObjectURL(old), 4000); $('phone').classList.add('has'); keys();
  } catch { src = ''; }
}
function lane(i, k, mode) {
  const D = S.duration, pct = x => (x / D * 100).toFixed(2) + '%', bars = b => { const m = Math.max(...b) || 1; return `<div class="wv">${b.map(x => `<i style="height:${Math.max(4, x / m * 100).toFixed(0)}%"></i>`).join('')}</div>`; };
  if (k === 'words' && S.words) { let n = 0; const all = S.words.reduce((a, w) => a + w.cap.length, 0);
    return S.words.map(w => { const a = D ? w.start / D : n / all, b = D ? w.end / D : (n + w.cap.length) / all; n += w.cap.length; return `<div class="ws" data-a="${w.start ?? -1}" data-b="${w.end ?? -1}" title="${T.esc(w.cap)}" style="left:${(a * 100).toFixed(2)}%;width:calc(${((b - a) * 100).toFixed(2)}% - 3px)">${T.esc(w.cap)}</div>`; }).join(''); }
  if (!D) return '';
  if (k === 'voice' && S.voice || k === 'music' && S.music?.length) return bars(S[k]);
  if (k === 'effects' && S.effects) return S.effects.map(e => `<div class="fx" data-a="${e.t}" title="${T.esc(e.sound)}, ${mmss(e.t)}" style="left:${pct(e.t)}"></div>`).join('');
  if (k === 'strip' && S.strip) { const s = S.strip, w = 100 / s.of; return s.cells.map((c, n) => c / s.of >= part ? '' : `<div class="fr" style="left:${(c * w).toFixed(2)}%;width:${w.toFixed(2)}%;background-image:url(${s.image});background-size:${s.cells.length * 100}% auto;background-position:${s.cells.length > 1 ? (n / (s.cells.length - 1) * 100).toFixed(2) : 0}% 45%"></div>`).join('') + (mode === 'working' ? (part < 1 ? [[0, part * D]] : S.clip?.spans || []).map(([a, b]) => `<div class="dr" style="left:${pct(a)};width:${pct(b - a)}"></div>`).join('') : ''); }
  return '';
}
function draw(D, tools) {
  T = tools; run = D.run; replay = T.playing ? 1 : 0; if (!V) build();
  const st = run?.steps, full = run?.studio || null, ok = i => st && ['done', 'failed'].includes(st[i].status), cur = run && (run.current || run.next);
  part = T.playing && st?.motion.status === 'working' ? Math.min(1, (st.motion.pct ?? 0) / 100) : 1;
  S = full && { ...full };
  if (S && T.playing) { if (!ok('script-writer')) S = null; else { if (!ok('voiceover')) { S.voice = null; } if (!ok('motion') && st.motion.status !== 'working') { S.strip = null; S.clip = null; } if (!ok('sfx')) S.effects = null; if (!ok('music')) S.music = null; } }
  const has = !!S?.clip; $('phone').classList.toggle('has', has && !!url); $('phone').classList.toggle('busy', st?.motion.status === 'working'); if (has) load(S.clip.v); if ((!has || T.playing) && !V.muted) V.muted = true;
  const E = $('phone').querySelector('.empty'); T.put(E, run ? `${face(cur || 'motion', 'e')}<b>${T.esc(S?.hook || 'The reel will grow here')}</b><span class="soft">${S ? 'The hook is ready. The picture comes next.' : 'First the topic, then the words, then the picture.'}</span>` : '<b>No reel yet</b>');
  const L = $('phone').querySelector('.live'); L.hidden = !(has && st.motion.status === 'working'); T.text(L.lastChild, T.playing ? 'Replay' : 'Being drawn');
  const mk = cur && st[cur], on = mk?.status === 'working' && cur !== 'approval';
  T.put($('s-av'), face(cur || 'monitor', 's')); T.text($('s-n'), !run ? 'Ready' : !cur ? 'The reel is finished' : cur === 'approval' ? 'Your turn' : T.name(cur) + (on ? '' : mk.status === 'failed' ? ' found something to fix' : mk.status === 'paused' ? ' is paused' : ' is next'));
  T.text($('s-d'), !run ? 'Waiting for the first reel' : !cur ? 'Every step is done.' : cur === 'approval' ? 'Watch it once in Telegram and tap a button.' : on ? mk.doing || mk.note || T.what(cur) : T.what(cur)); T.text($('s-p'), on && mk.pct != null ? Math.round(mk.pct) + '%' : '');
  for (const [i, , k] of TR) {
    const s = st?.[i].status || 'next', w = s === 'working', h = S && (ok(i) || w && i === 'motion') ? lane(i, k, s) : '', el = $('k-' + i), t = h ? '' : w ? '' : s === 'skipped' ? 'Not in this reel' : ok(i) ? 'Done' : { 'script-writer': 'The words come here', voiceover: 'The voice comes here', motion: 'The picture comes here', sfx: 'A sound for every move', music: 'Music under the voice' }[i];
    el.className = 'track' + (i === 'motion' ? ' roll' : '') + (w ? ' working' : h ? ' done' : ' next') + (h ? ' some' : ''); el.style.setProperty('--c', T.V[i][0]); T.put(el.lastChild, h || t);
  }
  $('head').hidden = !(has && S.duration); T.put($('ruler'), S?.duration ? [0, 1, 2, 3, 4].map(n => `<span>${mmss(S.duration * n / 4)}</span>`).join('') : '');
  const rv = run?.details.reviewer, ap = run?.details.approval; T.put($('ends'), !run ? '' : `${S?.duration ? `<span>${S.duration.toFixed(0)} seconds</span>` : ''}${S?.effects ? `<span>${S.effects.length} sound effects</span>` : ''}${rv ? `<span class="${rv.good ? 'good' : 'due'}">Rajat: ${T.esc(rv.badge)}</span>` : ''}${ap ? `<span class="${ap.good ? 'good' : 'due'}">Owner: ${T.esc(ap.badge === 'Post it?' ? 'waiting for the answer' : ap.badge)}</span>` : ''}`);
  const f = $('shot'); f.hidden = !(has && ['motion', 'sfx', 'music', 'reviewer', 'approval', 'publisher'].includes(cur)); T.text(f.querySelector('figcaption'), cur === 'motion' ? 'Watch it grow' : 'Open the reel'); keys();
}
return { draw };
})();
