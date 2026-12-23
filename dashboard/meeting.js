// The meeting room. Uses the avatars and helpers of index.html, and opens on top of it.
window.Room = (() => {
  const { av, ids, name, what } = window.Board;
  const box = document.createElement('dialog'), q = s => box.querySelector(s); box.id = 'room'; box.setAttribute('aria-label', 'Meeting with the agents'); document.body.append(box);
  document.head.insertAdjacentHTML('beforeend', `<style>
#room{width:min(1080px,100vw);max-width:none;height:min(860px,100dvh);max-height:none;margin:auto;padding:0;border:1px solid var(--line);border-radius:20px;background:var(--bg);color:var(--ink)}#room::backdrop{background:#000b}
#room>div{height:100%;display:flex;flex-direction:column;gap:16px;padding:22px;box-sizing:border-box;overflow:auto}#room h2{font:650 21px/1.25 Unbounded;margin:0}#room h3{font:600 14px/1.3 Urbanist;margin:0 0 8px;color:var(--soft)}#room p{margin:0}
#room .top{display:flex;gap:12px;align-items:center;justify-content:space-between}#room button,#room .go{font:600 15px Urbanist;min-height:44px;padding:0 17px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:var(--ink);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px;text-decoration:none}
#room button:hover,#room .go:hover{border-color:var(--soft)}#room :focus-visible{outline:2px solid var(--g);outline-offset:2px}#room .main{background:var(--ink);color:#0b0d10;border-color:var(--ink)}#room .off{border-color:var(--bad);color:var(--bad)}#room button:disabled{opacity:.5;cursor:default}
#room .seats{display:grid;grid-template-columns:repeat(auto-fill,minmax(124px,1fr));gap:10px}#room .seat{position:relative;flex-direction:column;gap:5px;padding:12px 8px 10px;height:auto;min-height:0;text-align:center;border-radius:15px;background:var(--panel)}
#room .seat svg{width:62px;height:62px;display:block}#room .seat small{font:500 12px/1.25 Urbanist;color:var(--soft)}#room .seat i{font:500 13px/1.2 Urbanist;color:var(--soft)}#room .lobby .seat[aria-pressed=false] svg{opacity:.4;filter:grayscale(.7)}#room .lobby .seat[aria-pressed=true]{border-color:var(--g);background:#121a28}
#room .talk .seats{grid-template-columns:repeat(auto-fit,minmax(118px,1fr))}#room .seat.on{border-color:var(--g);box-shadow:0 0 0 1px var(--g),0 0 calc(14px + var(--v,0)*46px) color-mix(in srgb,var(--g) 70%,transparent)}#room .seat.on svg{transform:scale(calc(1 + var(--v,0)*.09))}#room .seat.ask{background:#121a28}
#room .who{display:flex;gap:10px;flex-wrap:wrap}#room .who label{display:flex;gap:9px;align-items:center;padding:0 15px;min-height:44px;border:1px solid var(--line);border-radius:12px;cursor:pointer;font:600 15px Urbanist}#room .who label:has(:checked){border-color:var(--g);background:#121a28}#room input[type=radio]{accent-color:var(--g);width:17px;height:17px;margin:0}
#room .said{flex:1 1 150px;min-height:130px;overflow:auto;display:flex;flex-direction:column;gap:9px;border:1px solid var(--line);border-radius:15px;padding:15px;background:var(--panel);font-size:16px;line-height:1.4}#room .said b{color:var(--g)}#room .said .me b{color:var(--soft)}#room .said .memo{color:var(--ok);font-size:14.5px}
#room .bar{display:flex;gap:10px;flex-wrap:wrap}#room form{display:flex;gap:10px;flex:1 1 260px}#room form input{flex:1;min-width:0;min-height:44px;box-sizing:border-box;border-radius:12px;border:1px solid var(--line);background:var(--panel);color:var(--ink);font:500 16px Urbanist;padding:0 14px}
#room details{border:1px solid var(--line);border-radius:15px;padding:0 16px;background:var(--panel)}#room summary{cursor:pointer;font:600 15px/46px Urbanist}#room ol{margin:0 0 14px;padding-left:20px;display:grid;gap:7px;font-size:15px;line-height:1.4}#room .err{color:var(--bad)}#room [hidden]{display:none!important}
@media(max-width:600px){#room{border:0;border-radius:0;height:100dvh}#room>div{padding:16px}#room .seats,#room .talk .seats{grid-template-columns:repeat(3,1fr)}#room .lobby .seat small{display:none}#room .talk .seats{grid-template-columns:repeat(4,1fr)}#room .talk .seat svg{width:46px;height:46px}#room .talk .seat small{display:none}}
@media(prefers-reduced-motion:reduce){#room .seat.on svg{transform:none}}</style>`);
  const e = s => String(s ?? '').replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';'), team = ids.filter(i => i !== 'monitor'), label = i => name(i).replace(/ \(.*/, ''), role = i => (/\((.*)\)/.exec(name(i)) || [])[1] || '', who = i => `<b>${label(i)}<br><i>(${role(i)})</i></b>`;
  const api = (p, b) => fetch('/api/meeting/' + p + '?client=' + encodeURIComponent(Board.now().client), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json());
  let S = null, chosen = new Set(['strategist', 'competitor', 'script-writer']), guest = false;

  const meet = `<details><summary>Use it in Google Meet</summary><ol><li>Open Google Meet on this computer, in Chrome, and send its link to your client. <a href="https://meet.google.com/new" target="_blank" rel="noopener" style="color:var(--g)">Get a new Meet link</a></li><li>In Meet choose Present, then A tab, pick this board, and keep "Also share tab audio" on. Now everyone sees and hears the agents.</li><li>In the room press "Hear Google Meet" and pick the Meet tab with its audio on. Now the agents hear your client too. Use earphones.</li></ol></details>`;
  function lobby(msg) {
    box.innerHTML = `<div class="lobby"><div class="top"><h2>Meet the agents</h2><button data-x>Close</button></div><p class="soft">Neha speaks for the whole team. Call anyone by name and they answer in their own voice.</p>
<div><h3>Who should join?</h3><div class="seats"><button class="seat" aria-pressed="true" disabled style="opacity:1">${av('monitor')}${who('monitor')}<small>always there</small></button>${team.map(i => `<button class="seat" data-i="${i}" aria-pressed="${chosen.has(i)}">${av(i)}${who(i)}<small>${e(what(i))}</small></button>`).join('')}</div></div>
<div><h3>Who is listening?</h3><div class="who"><label><input type="radio" name="g" value="" ${guest ? '' : 'checked'}>Only me</label><label><input type="radio" name="g" value="1" ${guest ? 'checked' : ''}>A client is with me, keep my private notes out</label></div></div>${meet}
<div class="bar"><button class="main" data-start>Start meeting</button><p class="soft" style="align-self:center">Uses your ElevenLabs credits while it is open.</p></div><p class="err" role="alert">${e(msg || '')}</p></div>`;
    q('[data-x]').onclick = () => box.close(); q('[data-start]').onclick = start;
    box.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { const i = b.dataset.i, on = !chosen.has(i); on ? chosen.add(i) : chosen.delete(i); b.setAttribute('aria-pressed', on); });
    box.querySelectorAll('[name=g]').forEach(r => r.onchange = () => guest = !!r.value);
  }
  function talk() {
    box.innerHTML = `<div class="talk"><div class="top"><div><h2 data-state>Joining</h2><p class="soft" data-time>0:00</p></div><button class="off" data-end>End meeting</button></div>
<div class="seats">${Object.keys(S.team).map(i => `<button class="seat" data-i="${i}" title="Ask ${label(i)} directly">${av(i)}${who(i)}<small>${i === 'monitor' ? 'speaks for all' : 'tap to ask'}</small></button>`).join('')}</div>
<div class="said" aria-live="polite"></div><div class="bar"><button data-mute aria-pressed="false">Mute me</button>${navigator.mediaDevices?.getDisplayMedia ? '<button data-meet>Hear Google Meet</button>' : ''}<form><input aria-label="Type a question" placeholder="Or type your question" maxlength="500" autocomplete="off"><button>Send</button></form></div>${meet}</div>`;
    q('[data-end]').onclick = () => finish(); q('[data-mute]').onclick = ev => { S.muted = !S.muted; if (S.mic) S.mic.gain.value = S.muted ? 0 : 1; ev.target.textContent = S.muted ? 'Unmute me' : 'Mute me'; ev.target.setAttribute('aria-pressed', S.muted); };
    q('form').onsubmit = ev => { ev.preventDefault(); const t = q('form input').value.trim(); if (!t || !S.live) return; tx({ type: 'user_message', text: t }); hush(); say('me', t); q('form input').value = ''; };
    if (q('[data-meet]')) q('[data-meet]').onclick = hearMeet;
    box.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { const i = b.dataset.i; S.ask = i; box.querySelectorAll('.seat').forEach(x => x.classList.toggle('ask', x === b && i !== 'monitor')); state();
      tx({ type: 'contextual_update', text: i === 'monitor' ? 'The person turned back to Neha. Neha speaks for everyone again.' : `The person turned to ${S.team[i].label}. From now on ${S.team[i].label} answers personally, inside its tag, until the person turns to someone else.` }); });
  }
  const tx = o => { if (S && S.ws.readyState === 1) S.ws.send(JSON.stringify(o)); };
  const say = (who, t, kind) => { const p = document.createElement('p'), b = document.createElement('b'); p.className = kind || (who === 'me' ? 'me' : ''); b.textContent = (who === 'me' ? 'You' : who) + ': '; p.append(b, t); const s = q('.said'); s.append(p); s.scrollTop = 1e9; return p; };
  const state = t => { const h = q('[data-state]'); if (h) h.textContent = t || (S.speaker ? label(S.speaker) + ' is speaking' : S.ask && S.ask !== 'monitor' ? 'Ask ' + label(S.ask) : 'Listening'); };
  /* "<Riya>Kyunki...</Riya> Aur ..." -> who said what; without a tag it is Neha */
  function parts(t) { const out = [], names = Object.fromEntries(Object.entries(S.team).map(([i, x]) => [x.label.toLowerCase(), i])); let last = 0; const re = /<(\w+)>([\s\S]*?)(?:<\/\1>|$)/g; for (let m; (m = re.exec(t));) { out.push(['monitor', t.slice(last, m.index)], [names[m[1].toLowerCase()] || 'monitor', m[2]]); last = re.lastIndex; } out.push(['monitor', t.slice(last)]); return out.map(([i, x]) => [i, x.replace(/<\/?\w+>|\[[^\]]*\]/g, '').trim()]).filter(x => x[1]); }
  function hush() { for (const s of S.queue) try { s.stop(); } catch {} S.queue = []; S.marks = []; S.at = 0; }
  function play(b64) {
    const raw = atob(b64), n = raw.length >> 1, buf = S.ctx.createBuffer(1, n, S.rate), d = buf.getChannelData(0); for (let i = 0; i < n; i++) { let v = raw.charCodeAt(2 * i) | raw.charCodeAt(2 * i + 1) << 8; d[i] = (v > 32767 ? v - 65536 : v) / 32768; }
    const s = S.ctx.createBufferSource(); s.buffer = buf; s.connect(S.out); S.at = Math.max(S.at, S.ctx.currentTime + .06); s.start(S.at); S.marks.push([S.at, S.at + buf.duration, S.voice]); S.at += buf.duration; S.queue.push(s); s.onended = () => { if (S) S.queue = S.queue.filter(x => x !== s); };
  }
  function heard(m) {
    const T = m.type;
    if (T === 'ping') tx({ type: 'pong', event_id: m.ping_event.event_id });
    else if (T === 'conversation_initiation_metadata') { S.rate = +/\d+/.exec(m.conversation_initiation_metadata_event.agent_output_audio_format || '')?.[0] || 16000; S.live = true; S.began = Date.now(); state(); }
    else if (T === 'agent_speaker') S.voice = Object.keys(S.team).find(i => S.team[i].voice === m.agent_speaker_event.voice_id) || 'monitor';
    else if (T === 'audio') { if (m.audio_event.audio_base_64) play(m.audio_event.audio_base_64); }
    else if (T === 'interruption') hush();
    else if (T === 'user_transcript') { const t = m.user_transcription_event.user_transcript.trim(); if (t && t !== '...') say('me', t); }
    else if (T === 'agent_response') for (const [i, t] of parts(m.agent_response_event.agent_response)) say(label(i), t);
    else if (T === 'client_tool_call' && m.client_tool_call.tool_name === 'note') { const p = m.client_tool_call.parameters || {}, n = { agent: String(p.agent || 'Neha'), text: String(p.text || '') }; const done = ok => tx({ type: 'client_tool_result', tool_call_id: m.client_tool_call.tool_call_id, result: ok ? 'saved' : 'not saved', is_error: !ok }); api('note', { ...n, guest }).then(r => { done(!!r.ok); if (r.ok) { S?.notes.push(n); if (S) say('Written down for ' + n.agent, n.text, 'memo'); } else if (S) say('Not saved', n.text, 'err'); }).catch(() => { done(false); S && say('Not saved', n.text, 'err'); }); }
  }
  async function hearMeet() {
    const b = q('[data-meet]'); if (S.tab) { S.tab.getTracks().forEach(t => t.stop()); S.tabIn.disconnect(); S.tab = null; b.textContent = 'Hear Google Meet'; return; }
    try { const st = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { suppressLocalAudioPlayback: false } }); if (!S) return st.getTracks().forEach(t => t.stop());
      if (!st.getAudioTracks().length) { st.getTracks().forEach(t => t.stop()); return say('Google Meet', 'No sound came with that tab. Pick the Meet tab again and switch its audio on.', 'err'); }
      S.tab = st; S.tabIn = S.ctx.createMediaStreamSource(new MediaStream(st.getAudioTracks())); S.tabIn.connect(S.ear); b.textContent = 'Stop hearing Meet'; st.getAudioTracks()[0].onended = () => { if (S && S.tab === st) hearMeet(); };
    } catch (x) { if (x.name !== 'NotAllowedError') say('Google Meet', 'This browser cannot share a tab with sound. Use Chrome on a computer.', 'err'); }
  }
  async function start() {
    const go = q('[data-start]'); go.disabled = true; go.textContent = 'Opening the room'; let mic = null, ctx = null;
    try {
      ctx = new AudioContext(); const [r] = await Promise.all([api('open', { who: [...chosen], guest }), ctx.audioWorklet.addModule('/meeting-mic.js'), ctx.resume()]); if (r.error) throw new Error(r.error);
      try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch {}
      const ws = new WebSocket('wss://api.elevenlabs.io/v1/convai/conversation?agent_id=' + r.agent_id); S = { ws, ctx, team: r.team, queue: [], marks: [], at: 0, voice: 'monitor', rate: 24000, notes: [], tracks: mic, seen: '' };
      S.out = ctx.createAnalyser(); S.out.fftSize = 512; S.out.connect(ctx.destination); S.ear = new AudioWorkletNode(ctx, 'mic', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
      if (mic) { S.mic = ctx.createGain(); ctx.createMediaStreamSource(mic).connect(S.mic).connect(S.ear); }
      S.ear.port.onmessage = m => { if (!S?.live) return; const u = new Uint8Array(m.data); let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); tx({ user_audio_chunk: btoa(s) }); };
      ws.onopen = () => ws.send(JSON.stringify({ type: 'conversation_initiation_client_data', dynamic_variables: r.vars })); ws.onmessage = m => { if (S?.ws === ws) heard(JSON.parse(m.data)); }; ws.onclose = c => { if (S?.ws === ws) finish(c.code === 1000 ? 'The meeting ended.' : 'The meeting stopped: ' + (c.reason || 'the connection was lost') + '.'); };
      talk(); if (!mic) { say('Microphone', 'Not allowed or not found. You can still type, or allow it next to the address bar and start again.', 'err'); q('[data-mute]').hidden = true; } S.timer = setInterval(beat, 60);
    } catch (x) { mic?.getTracks().forEach(t => t.stop()); ctx?.close(); S = null; lobby(x.message || 'The room could not open. Try again.'); }
  }
  function beat() {
    const now = S.ctx.currentTime, m = S.marks.find(x => x[0] <= now && now < x[1]), who = m ? m[2] : null; S.marks = S.marks.filter(x => x[1] > now);
    if (who !== S.speaker) { const gap = !who && S.marks.length; if (!gap) { S.speaker = who; box.querySelectorAll('.seat').forEach(b => b.classList.toggle('on', b.dataset.i === who)); if (S.live) state(); } }
    if (S.speaker) { const d = new Uint8Array(256); S.out.getByteTimeDomainData(d); let p = 0; for (const v of d) p = Math.max(p, Math.abs(v - 128) / 128); q('.seat.on')?.style.setProperty('--v', p.toFixed(2)); }
    if (S.live) { const s = Math.floor((Date.now() - S.began) / 1000), t = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'), el = q('[data-time]'); if (el.textContent !== t) el.textContent = t;
      const r = Board.now()?.run, w = r?.current && r.current + r.steps[r.current]?.status; if (w && w !== S.seen) { if (S.seen) tx({ type: 'contextual_update', text: `Live news from the board: ${A[r.current]?.[0] || r.current} is now ${r.steps[r.current].status}.` }); S.seen = w; } }
  }
  function finish(msg) {
    const s = S; if (!s) return; S = null; clearInterval(s.timer); for (const x of s.queue) try { x.stop(); } catch {} try { s.ws.close(1000); } catch {} [s.tracks, s.tab].forEach(t => t?.getTracks().forEach(k => k.stop())); s.ctx.close();
    if (s.notes.length) api('end', { minutes: (Date.now() - s.began) / 6e4, notes: s.notes }).catch(() => {}); lobby(msg === undefined ? '' : msg);
  }
  box.addEventListener('cancel', ev => { if (S) ev.preventDefault(); }); box.addEventListener('close', () => finish()); addEventListener('pagehide', () => finish());
  return { open() { lobby(); box.showModal(); }, get s() { return S; } };
})();
