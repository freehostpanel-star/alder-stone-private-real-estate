// The online board. One password-protected page; the engine posts the run here and the page reads it every second or two.
// Needs: BOARD_PASSWORD (to watch), BOARD_KEY (for the engine to send), and an Upstash Redis store connected in Vercel.
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const DAYS = 30, MAX = 700000, SLUG = /^[a-z0-9][a-z0-9-]{0,40}$/;
const env = () => ({ url: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN, pass: process.env.BOARD_PASSWORD || '', key: process.env.BOARD_KEY || '' });
const hash = s => crypto.createHash('sha256').update(String(s)).digest(), same = (a, b) => crypto.timingSafeEqual(hash(a), hash(b));

async function redis(...cmds) {
  const { url, token } = env();
  const r = await fetch(url + '/pipeline', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: JSON.stringify(cmds) });
  if (!r.ok) throw new Error('store ' + r.status);
  return (await r.json()).map(x => { if (x.error) throw new Error('store error'); return x.result; });
}
const sign = until => until + '.' + crypto.createHmac('sha256', env().pass + '|' + env().key).update('board|' + until).digest('hex');
function signedIn(req) {
  const c = /(?:^|;\s*)board=(\d+)\.([0-9a-f]{64})/.exec(req.headers.cookie || '');
  return !!c && +c[1] > Date.now() && same(sign(c[1]), c[1] + '.' + c[2]);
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
    const missing = [E.pass.length < 8 && 'BOARD_PASSWORD (8 or more characters)', E.key.length < 16 && 'BOARD_KEY (16 or more characters)', !(E.url && E.token) && 'an Upstash Redis store, under Storage'].filter(Boolean);
    if (missing.length) return send(503, 'text/html', plain('Almost ready', `<h1>Almost ready</h1><p>Add these to the project in Vercel, then redeploy:</p><ul>${missing.map(m => `<li>${m}</li>`).join('')}</ul>`));

    if (p === '/api/push' && req.method === 'POST') {
      if (!same(req.headers.authorization || '', 'Bearer ' + E.key)) return json(401, { error: 'wrong key' });
      const d = await body(req), s = JSON.stringify(d);
      if (!d || !SLUG.test(d.client || '') || !d.brand) return json(400, { error: 'not a board state' });
      if (s.length > MAX) return json(413, { error: 'too big' });
      await redis(['HSET', 'board:states', d.client, s], ['HSET', 'board:versions', d.client, Date.now() + '-' + crypto.randomBytes(3).toString('hex')]);
      return json(200, { ok: true });
    }
    if (p === '/login' && req.method === 'POST') {
      const who = 'board:tries:' + hash(req.headers['x-real-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0]).toString('hex').slice(0, 16);
      const [, , tries] = await redis(['SET', who, 0, 'EX', 900, 'NX'], ['EXPIRE', who, 900, 'NX'], ['INCR', who]);
      if (tries > 10) return send(429, 'text/html', login('Too many tries. Wait 15 minutes.'));
      if (!same((await body(req)).password || '', E.pass)) return send(401, 'text/html', login('That password is not right. Try again.'));
      const until = Date.now() + DAYS * 864e5; await redis(['DEL', who]);
      return send(303, 'text/plain', '', { Location: '/', 'Set-Cookie': `board=${sign(until)}; Path=/; Max-Age=${DAYS * 86400}; HttpOnly; Secure; SameSite=Lax` });
    }
    if (!signedIn(req)) return p === '/api/state' ? json(401, { error: 'signed out' }) : send(p === '/' ? 200 : 404, 'text/html', login());
    if (p === '/api/state') {
      const [flat] = await redis(['HGETALL', 'board:versions']), v = {}; for (let i = 0; i < (flat || []).length; i += 2) v[flat[i]] = flat[i + 1];
      const names = Object.keys(v).sort(), want = u.searchParams.get('client'), c = names.includes(want) ? want : names[0];
      if (!c) return json(200, { clients: [] });
      const tag = v[c] + '-' + names.length; if (u.searchParams.get('v') === tag) return send(204, 'text/plain', '');
      const [s] = await redis(['HGET', 'board:states', c]);
      return json(200, { ...JSON.parse(s), clients: names, v: tag });
    }
    if (p === '/') return send(200, 'text/html', fs.readFileSync(path.join(process.cwd(), 'dashboard', 'index.html')));
    send(404, 'text/plain', 'not found');
  } catch (e) { console.error(e.message); json(500, { error: 'The board has a problem. Try again in a minute.' }); }
};
