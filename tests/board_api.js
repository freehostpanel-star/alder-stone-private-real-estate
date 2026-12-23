// Runs the online board's code against a pretend database. Called by test_board.py.
const http = require('http'), assert = require('assert'), path = require.resolve('../api/_store.js');
const H = {}, V = {}, T = {}, F = {}; let ready = false, resting;
require.cache[path] = { id: path, filename: path, loaded: true, exports: { ready: () => ready, versions: async () => V, load: async c => H[c], save: async (c, s, v, r) => { H[c] = s; V[c] = v; resting = r; }, tries: async w => T[w] = (T[w] || 0) + 1, forget: async w => { delete T[w]; },
  readBytes: async n => F[n] || null, writeBytes: async (n, b) => { F[n] = b; }, readJson: async n => F[n] ? JSON.parse(F[n]) : null, writeJson: async (n, o) => { F[n] = JSON.stringify(o); }, readAll: async p => Object.keys(F).filter(k => k.startsWith(p)).map(k => JSON.parse(F[k])), remove: async ns => ns.forEach(n => delete F[n]) } };
const board = require('../api/board.js'), KEY = 'k'.repeat(24), PASS = 'open sesame 42';
const site = http.createServer((q, r) => { q.url = '/api/board?path=' + q.url.replace('?', '&'); board(q, r); });
site.listen(0, async () => {
  const at = 'http://127.0.0.1:' + site.address().port, go = (p, o = {}) => fetch(at + p, { redirect: 'manual', ...o });
  const push = (key, d) => go('/api/push', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
  const login = p => go('/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ password: p }) });
  try {
    assert.equal((await go('/')).status, 503);                                  // not set up: closed, never open
    Object.assign(process.env, { BOARD_KEY: KEY, BOARD_PASSWORD: PASS }); assert.equal((await go('/')).status, 503); ready = true;
    const d = { client: 'acme', brand: { name: 'Acme' }, run: null };
    assert.equal((await push('wrong', d)).status, 401); assert.equal((await push('', d)).status, 401);
    assert.equal((await push(KEY, { client: '../x', brand: {} })).status, 400); assert.equal((await push(KEY, d)).status, 200);
    let r = await go('/'); assert.match(await r.text(), /Password/); assert.equal((await go('/api/state')).status, 401);
    assert.equal((await go('/api/state', { headers: { cookie: 'board=9999999999999.' + 'a'.repeat(64) } })).status, 401);      // forged cookie
    assert.equal((await login('nope')).status, 401); r = await login(PASS); assert.equal(r.status, 303);
    const set = r.headers.get('set-cookie'); assert.match(set, /HttpOnly; Secure; SameSite=Lax/); const cookie = set.split(';')[0];
    r = await (await go('/api/state', { headers: { cookie } })).json(); assert.equal(r.brand.name, 'Acme'); assert.deepEqual(r.clients, ['acme']);
    assert.equal((await go('/api/state?v=' + r.v, { headers: { cookie } })).status, 204); await push(KEY, { ...d, brand: { name: 'New' }, run: { current: 'motion' } }); assert.equal(resting, false); await push(KEY, { ...d, brand: { name: 'New' }, run: { current: 'approval' } }); assert.equal(resting, true);
    assert.equal((await (await go('/api/state?v=' + r.v, { headers: { cookie } })).json()).brand.name, 'New');
    assert.match(await (await go('/', { headers: { cookie } })).text(), /Replay last run/);
    await telegram(go, cookie, push, d);
    process.env.BOARD_PASSWORD = 'a new password'; assert.equal((await go('/api/state', { headers: { cookie } })).status, 401);  // changing it signs everyone out
    let last; for (let i = 0; i < 11; i++) last = await login('guess' + i); assert.equal(last.status, 429);
    console.log('ok'); process.exit(0);
  } catch (e) { console.error(e); process.exit(1); }
});

/* approval in Telegram, with a pretend Telegram */
async function telegram(go, cookie, push, d) {
  const real = global.fetch, sent = [], TOKEN = '123456789:' + 'A'.repeat(35); let n = 100;
  global.fetch = async (url, o) => {
    if (!String(url).startsWith('https://api.telegram.org')) return real(url, o);
    const [, tok, method] = /bot([^/]+)\/(\w+)$/.exec(url), data = o.body instanceof FormData ? Object.fromEntries(o.body) : JSON.parse(o.body); sent.push([method, data]);
    return { json: async () => tok !== TOKEN ? { ok: false, description: 'Unauthorized' } : { ok: true, result: method === 'getMe' ? { username: 'acme_ok_bot' } : { message_id: /^send/.test(method) ? ++n : n } } };
  };
  const page = (f, c = cookie) => go('/telegram', { method: 'POST', headers: { cookie: c, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(f) }), last = m => sent.filter(x => x[0] === m).at(-1)?.[1];
  assert.equal((await page({ action: 'token', token: TOKEN }, '')).status, 404); assert.equal(Object.keys(F).length, 0);                         // signed out: nothing happens
  assert.match(await (await page({ action: 'token', token: '123456789:' + 'B'.repeat(35) })).text(), /does not know this token/);
  const html = await (await page({ action: 'token', token: TOKEN })).text(), code = /\?start=([\w-]+)/.exec(html)[1]; assert.ok(!html.includes(TOKEN) && !JSON.stringify(F).includes(TOKEN) && !JSON.stringify(F).includes(code));
  const secret = last('setWebhook').secret_token, hook = (u, s = secret) => go('/api/telegram/hook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': s }, body: JSON.stringify(u) });
  const msg = (id, text, extra = {}) => ({ message: { chat: { id, type: 'private' }, from: { id, first_name: 'P' + id }, text, ...extra } }), api = (p, o = {}) => go('/api/telegram/' + p, { ...o, headers: { Authorization: 'Bearer ' + KEY, ...o.headers } });
  assert.equal((await hook(msg(5, '/start ' + code), 'x')).status, 401);                                                                      // not from Telegram
  await hook(msg(5, '/start wrong')); assert.equal((await (await api('status?client=acme')).json()).connected, false);
  await hook(msg(42, '/start ' + code)); await hook(msg(5, '/start ' + code)); let s = await (await api('status?client=acme')).json(); assert.equal(s.approver.user, '42');      // the link works once
  assert.equal((await go('/api/telegram/status?client=acme')).status, 401);
  const video = Buffer.from('video-bytes'), sha256 = require('crypto').createHash('sha256').update(video).digest('hex'), steps = () => ({ id: 'r1', current: 'approval', steps: { approval: { status: 'working' } }, events: [], details: {} });
  const send = async (token, sum = sha256) => { await push(KEY, { ...d, run: steps() }); await api('part?client=acme&n=0', { method: 'POST', body: video, headers: { 'Content-Type': 'application/octet-stream' } }); return api('send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client: 'acme', run: 'r1', token, digest: 'd', title: 'T', text: 'x', parts: 1, sha256: sum }) }); };
  assert.equal((await send('token-number-one', 'bad')).status, 400); assert.equal((await send('token-number-one')).status, 200); const mid = n; assert.equal(last('sendVideo').video.size, video.length);
  const tap = (act, t, id = 42) => hook({ callback_query: { id: 'q', data: act + ':' + t, from: { id }, message: { chat: { id }, message_id: mid } } }), now = async () => (await (await api('status?client=acme')).json()).decision;
  await tap('ok', 'token-number-one', 5); assert.equal((await now()).status, 'pending');                                                       // a stranger
  await tap('ok', 'another-token-xx'); assert.equal((await now()).status, 'pending');
  await tap('ch', 'token-number-one'); assert.equal((await now()).status, 'pending'); await hook(msg(42, 'Hook chhota karo', { reply_to_message: { message_id: n } }));
  assert.deepEqual([(await now()).status, (await now()).note, (await now()).by], ['changes', 'Hook chhota karo', '42']); assert.equal(JSON.parse(H.acme).run.details.approval.badge, 'Change');
  await tap('ok', 'token-number-one'); assert.equal((await now()).status, 'changes');                                                          // a decision is final
  await send('token-number-two'); await tap('ok', 'token-number-one'); assert.equal((await now()).status, 'pending'); await tap('ok', 'token-number-two'); assert.equal((await now()).status, 'approved');
  const run = JSON.parse(H.acme).run; assert.equal(run.steps.approval.status, 'done'); assert.equal(run.next, 'publisher');
  await page({ action: 'off' }); assert.equal((await (await api('status?client=acme')).json()).connected, false); global.fetch = real;
}
