// The online board. One password-protected page; the engine posts the run here and the page reads it every second or two.
// Needs: BOARD_PASSWORD (to watch), BOARD_KEY (for the engine to send), and a private Blob store connected in Vercel.
const crypto = require('crypto'), fs = require('fs'), path = require('path'), store = require('./_store.js'), tg = require('./_telegram.js');
const DAYS = 30, MAX = 700000, SLUG = /^[a-z0-9][a-z0-9-]{0,40}$/;
const env = () => ({ pass: process.env.BOARD_PASSWORD || '', key: process.env.BOARD_KEY || '' });
const hash = s => crypto.createHash('sha256').update(String(s)).digest(), same = (a, b) => crypto.timingSafeEqual(hash(a), hash(b));

const sign = until => until + '.' + crypto.createHmac('sha256', env().pass + '|' + env().key).update('board|' + until).digest('hex');
function signedIn(req) {
  const c = /(?:^|;\s*)board=(\d+)\.([0-9a-f]{64})/.exec(req.headers.cookie || '');
  return !!c && +c[1] > Date.now() && same(sign(c[1]), c[1] + '.' + c[2]);
}
async function bytes(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  const all = []; let n = 0; for await (const c of req) { all.push(c); if ((n += c.length) > 4.4e6) throw new Error('too big'); } return Buffer.concat(all);
}
async function body(req) {
  if (req.body !== undefined) return req.body;
  let s = ''; for await (const c of req) { s += c; if (s.length > MAX * 2) throw new Error('too big'); }
  return /json/.test(req.headers['content-type']) ? JSON.parse(s) : Object.fromEntries(new URLSearchParams(s));
}
const plain = (title, inner) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>
@font-face{font-family:Urbanist;src:url(/fonts/Urbanist-Variable.ttf);font-weight:100 900}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0b0d;color:#eceef1;font:500 17px/1.5 Urbanist,system-ui,sans-serif;padding:20px}
main{width:min(400px,100%);background:#121418;border:1px solid #262a31;border-radius:18px;padding:28px}h1{font-size:24px;margin:0 0 6px}p{color:#9aa1ab;margin:0 0 18px}label{display:block;margin-bottom:6px}
input,button{width:100%;min-height:48px;border-radius:11px;font:600 17px Urbanist,system-ui;padding:0 14px}input{background:#0a0b0d;color:#fff;border:1px solid #343a43;margin-bottom:14px}button{border:0;background:#eceef1;color:#0a0b0d;cursor:pointer}
:focus-visible{outline:2px solid #5c9cff;outline-offset:2px}.bad{color:#ff8a8a}li{margin:6px 0}code{color:#fff}</style><main>${inner}</main></html>`;
const login = msg => plain('Agent board', `<h1>Agent board</h1><p class="${msg ? 'bad' : ''}">${msg || 'Enter the password to watch the agents work.'}</p><form method="post" action="/login"><label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required autofocus><button>Open board</button></form>`);

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const form = (action, label, extra = '', style = '') => `<form method="post" action="/telegram" style="margin-top:12px"><input type="hidden" name="action" value="${action}">${extra}<button style="${style}">${label}</button></form>`, quiet = 'background:#1b1e24;color:#eceef1';
function telegram({ c, link, error, note }) {
  const say = error ? `<p class="bad">${esc(error)}</p>` : note ? `<p>${esc(note)}</p>` : '', back = '<p style="margin:20px 0 0"><a style="color:#9cc3ff" href="/">Back to the board</a></p>';
  if (c && c.owner) return plain('Telegram', `<h1>Telegram is connected</h1><p>@${esc(c.bot)} sends every finished reel to ${esc(c.owner.name) || 'you'}. Only this person can approve.</p>${say}${form('test', 'Send a test message')}${form('off', 'Disconnect', '', quiet)}${back}`);
  if (link) return plain('Telegram', `<h1>One last tap</h1><p>Open your bot and press <b>Start</b>. That makes you the only person who can approve. The link works once, for 1 hour. Do not share it.</p><a style="display:grid;place-items:center;min-height:48px;border-radius:11px;background:#eceef1;color:#0a0b0d;font-weight:600;text-decoration:none" href="${esc(link)}" target="_blank" rel="noopener">Open @${esc(c.bot)}</a>${back}`);
  const add = form('token', 'Connect', '<label for="t">Bot token</label><input id="t" name="token" type="password" autocomplete="off" placeholder="123456789:AA..." required>');
  if (c) return plain('Telegram', `<h1>Almost connected</h1><p>@${esc(c.bot)} is ready. Now it needs to know who you are.</p>${say}${form('link', 'Make my link')}<p style="margin:22px 0 0">Or use another bot:</p>${add}${back}`);
  return plain('Telegram', `<h1>Connect Telegram</h1><ol style="padding-left:20px;margin:0 0 6px;color:#c5cad2"><li>In Telegram open <a style="color:#9cc3ff" href="https://t.me/BotFather" target="_blank" rel="noopener">@BotFather</a> and send <code>/newbot</code></li><li>Give it a name, then a username that ends in <code>bot</code></li><li>Copy the token it sends and paste it here</li></ol><p>Use a new bot, not one that another program already uses.</p>${say}${add}${back}`);
}

module.exports = async (req, res) => {
  const u = new URL(req.url, 'http://x'), p = (u.searchParams.get('path') || u.pathname).replace(/\/+$/, '') || '/', E = env();
  const send = (code, type, out, h = {}) => {
    res.statusCode = code;
    for (const [k, v] of Object.entries({ 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'", ...h })) res.setHeader(k, v);
    res.end(out);
  };
  const json = (code, o) => send(code, 'application/json', JSON.stringify(o));
  try {
    const missing = [E.pass.length < 8 && 'BOARD_PASSWORD (8 or more characters)', E.key.length < 16 && 'BOARD_KEY (16 or more characters)', !store.ready() && 'a private Blob store, under Storage'].filter(Boolean);
    if (missing.length) return send(503, 'text/html', plain('Almost ready', `<h1>Almost ready</h1><p>Add these to the project in Vercel, then redeploy:</p><ul>${missing.map(m => `<li>${m}</li>`).join('')}</ul>`));

    if (p === '/api/push' && req.method === 'POST') {
      if (!same(req.headers.authorization || '', 'Bearer ' + E.key)) return json(401, { error: 'wrong key' });
      const d = await body(req), s = JSON.stringify(d);
      if (!d || !SLUG.test(d.client || '') || !d.brand) return json(400, { error: 'not a board state' });
      if (s.length > MAX) return json(413, { error: 'too big' });
      const step = d.run && (d.run.current || d.run.next);
      await store.save(d.client, s, Date.now() + '-' + crypto.randomBytes(3).toString('hex'), !step || ['approval', 'publisher', 'analyst'].includes(step));
      return json(200, { ok: true });
    }
    if (p === '/api/telegram/hook' && req.method === 'POST') {
      const u = await body(req); try { if (!await tg.hook(u, req.headers['x-telegram-bot-api-secret-token'], same)) return json(401, { error: 'no' }); } catch (e) { console.error('hook:', e.message); }
      return json(200, { ok: true });                                        // always 200, or Telegram repeats the same tap
    }
    if (p.startsWith('/api/telegram/')) {
      if (!same(req.headers.authorization || '', 'Bearer ' + E.key)) return json(401, { error: 'wrong key' });
      if (p === '/api/telegram/part' && req.method === 'POST') { await tg.upload(u.searchParams.get('client') || '', +u.searchParams.get('n'), await bytes(req)); return json(200, { ok: true }); }
      if (p === '/api/telegram/send' && req.method === 'POST') { const { code, ...r } = await tg.send(await body(req)); return json(code, r); }
      if (p === '/api/telegram/status') return json(200, await tg.status(u.searchParams.get('client')));
      return json(404, { error: 'not found' });
    }
    if (p === '/login' && req.method === 'POST') {
      const who = hash(req.headers['x-real-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0]).toString('hex').slice(0, 16);
      if (await store.tries(who) > 10) return send(429, 'text/html', login('Too many tries. Wait 15 minutes.'));
      if (!same((await body(req)).password || '', E.pass)) return send(401, 'text/html', login('That password is not right. Try again.'));
      const until = Date.now() + DAYS * 864e5; await store.forget(who);
      return send(303, 'text/plain', '', { Location: '/', 'Set-Cookie': `board=${sign(until)}; Path=/; Max-Age=${DAYS * 86400}; HttpOnly; Secure; SameSite=Lax` });
    }
    if (!signedIn(req)) return p === '/api/state' ? json(401, { error: 'signed out' }) : send(p === '/' ? 200 : 404, 'text/html', login());
    if (p === '/api/state') {
      const v = await store.versions();
      const names = Object.keys(v).sort(), want = u.searchParams.get('client'), c = names.includes(want) ? want : names[0];
      if (!c) return json(200, { clients: [] });
      const tag = v[c] + '-' + names.length; if (u.searchParams.get('v') === tag) return send(204, 'text/plain', '');
      const s = await store.load(c); if (!s) return json(200, { clients: [] });
      const t = await tg.config(); return json(200, { ...JSON.parse(s), clients: names, v: tag, telegram: t && t.owner ? 'on' : 'off' });
    }
    if (p === '/telegram') return send(200, 'text/html', telegram(req.method === 'POST' ? await tg.setup(await body(req), req.headers.host) : { c: await tg.config() }));
    if (p === '/') return send(200, 'text/html', fs.readFileSync(path.join(process.cwd(), 'dashboard', 'index.html')));
    send(404, 'text/plain', 'not found');
  } catch (e) { console.error(e.message); json(500, { error: 'The board has a problem. Try again in a minute.' }); }
};
