// Runs the online board's code against a pretend database. Called by test_board.py.
const http = require('http'), assert = require('assert'), path = require.resolve('../api/_store.js');
const H = {}, V = {}, T = {}; let ready = false, resting;
require.cache[path] = { id: path, filename: path, loaded: true, exports: { ready: () => ready, versions: async () => V, load: async c => H[c], save: async (c, s, v, r) => { H[c] = s; V[c] = v; resting = r; }, tries: async w => T[w] = (T[w] || 0) + 1, forget: async w => { delete T[w]; } } };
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
    process.env.BOARD_PASSWORD = 'a new password'; assert.equal((await go('/api/state', { headers: { cookie } })).status, 401);  // changing it signs everyone out
    let last; for (let i = 0; i < 11; i++) last = await login('guess' + i); assert.equal(last.status, 429);
    console.log('ok'); process.exit(0);
  } catch (e) { console.error(e); process.exit(1); }
});
