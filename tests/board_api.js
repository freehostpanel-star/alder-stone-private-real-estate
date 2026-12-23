// Runs the online board's code against a pretend database. Called by test_board.py.
const http = require('http'), assert = require('assert'), board = require('../api/board.js');
const KEY = 'k'.repeat(24), PASS = 'open sesame 42', H = {}, K = {};
const run = ([c, k, a, b]) => c === 'HSET' ? ((H[k] ??= {})[a] = b, 1) : c === 'HGET' ? H[k]?.[a] ?? null : c === 'HGETALL' ? Object.entries(H[k] || {}).flat() : c === 'SET' ? (k in K ? null : (K[k] = a, 'OK')) : c === 'INCR' ? ++K[k] : c === 'DEL' ? (delete K[k], 1) : 1;
const store = http.createServer(async (q, r) => { let s = ''; for await (const c of q) s += c; r.end(JSON.stringify(JSON.parse(s).map(x => ({ result: run(x) })))); });
const site = http.createServer((q, r) => { q.url = '/api/board?path=' + q.url.replace('?', '&'); board(q, r); });
store.listen(0, () => site.listen(0, async () => {
  const at = 'http://127.0.0.1:' + site.address().port, go = (p, o = {}) => fetch(at + p, { redirect: 'manual', ...o });
  const push = (key, d) => go('/api/push', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
  const login = p => go('/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ password: p }) });
  try {
    assert.equal((await go('/')).status, 503);                                  // not set up: closed, never open
    Object.assign(process.env, { BOARD_KEY: KEY, BOARD_PASSWORD: PASS, KV_REST_API_URL: 'http://127.0.0.1:' + store.address().port, KV_REST_API_TOKEN: 't' });
    const d = { client: 'acme', brand: { name: 'Acme' }, run: null };
    assert.equal((await push('wrong', d)).status, 401); assert.equal((await push('', d)).status, 401);
    assert.equal((await push(KEY, { client: '../x', brand: {} })).status, 400); assert.equal((await push(KEY, d)).status, 200);
    let r = await go('/'); assert.match(await r.text(), /Password/); assert.equal((await go('/api/state')).status, 401);
    assert.equal((await go('/api/state', { headers: { cookie: 'board=9999999999999.' + 'a'.repeat(64) } })).status, 401);      // forged cookie
    assert.equal((await login('nope')).status, 401); r = await login(PASS); assert.equal(r.status, 303);
    const set = r.headers.get('set-cookie'); assert.match(set, /HttpOnly; Secure; SameSite=Lax/); const cookie = set.split(';')[0];
    r = await (await go('/api/state', { headers: { cookie } })).json(); assert.equal(r.brand.name, 'Acme'); assert.deepEqual(r.clients, ['acme']);
    assert.equal((await go('/api/state?v=' + r.v, { headers: { cookie } })).status, 204); await push(KEY, { ...d, brand: { name: 'New' } });
    assert.equal((await (await go('/api/state?v=' + r.v, { headers: { cookie } })).json()).brand.name, 'New');
    assert.match(await (await go('/', { headers: { cookie } })).text(), /Replay last run/);
    process.env.BOARD_PASSWORD = 'a new password'; assert.equal((await go('/api/state', { headers: { cookie } })).status, 401);  // changing it signs everyone out
    let last; for (let i = 0; i < 11; i++) last = await login('guess' + i); assert.equal(last.status, 429);
    console.log('ok'); process.exit(0);
  } catch (e) { console.error(e); process.exit(1); }
}));
