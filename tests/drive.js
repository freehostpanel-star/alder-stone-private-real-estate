// The board's storage on a pretend Upstash. Called by test_board.py.
const http = require('http'), assert = require('assert'), M = new Map(), Mod = require('module'), load = Mod._load, C = new Map(); let down = false, calls = 0;
Mod._load = function (n, ...a) { return n === '@vercel/functions' ? { getCache: () => ({ get: async k => C.get(k), set: async (k, v) => { C.set(k, v); }, delete: async k => { C.delete(k); } }) } : n === '@vercel/blob' ? assert.fail('blob must not be used') : load.call(this, n, ...a); };
const does = { GET: k => M.get(k) ?? null, SET: (k, v, ...o) => { const old = M.get(k) ?? null; if (o.includes('NX') && old !== null) return null; M.set(k, v); return o.includes('GET') ? old : 'OK'; }, DEL: (...k) => k.filter(x => M.delete(x)).length, INCR: k => { const n = +(M.get(k) || 0) + 1; M.set(k, String(n)); return n; }, EXPIRE: () => 1, GETDEL: k => { const v = M.get(k) ?? null; M.delete(k); return v; },
  SCAN: (at, _, m) => { const p = m.slice(0, -1).replace(/\\(.)/g, '$1'), all = [...M.keys()], i = +at; return [i + 2 >= all.length ? '0' : String(i + 2), all.slice(i, i + 2).filter(k => k.startsWith(p))]; } };
const srv = http.createServer((q, r) => { let t = ''; q.on('data', x => t += x); q.on('end', () => { calls++; const say = (c, d) => { r.statusCode = c; r.end(JSON.stringify(d)); }; if (down) return say(400, { error: 'ERR max requests limit exceeded' }); if (q.headers.authorization !== 'Bearer tok') return say(401, { error: 'no' }); assert.ok(t.length < 5e6, 'a request too big for the free plan'); const [c, ...a] = JSON.parse(t); say(200, { result: does[c](...a) }); }); });
srv.listen(0, async () => {
  try {
    const s = require('../api/_store.js'); for (const k of Object.keys(process.env)) if (/^(KV_|BLOB_|UPSTASH_)/.test(k)) delete process.env[k]; assert.equal(s.ready(), false);
    process.env.KV_REST_API_URL = 'http://127.0.0.1:' + srv.address().port; process.env.KV_REST_API_TOKEN = 'tok'; assert.equal(s.ready(), true);
    assert.equal(await s.readJson('a/x.json'), null); await s.writeJson('a/x.json', { t: 'नमस्ते ✅' }); assert.deepEqual(await s.readJson('a/x.json'), { t: 'नमस्ते ✅' });
    const film = require('crypto').randomBytes(8e6 + 5), again = require('crypto').randomBytes(4e6), pieces = () => [...M.keys()].filter(k => k[0] === 'c').length;
    await s.writeBytes('post/a.mp4', film); assert.ok(film.equals(await s.readBytes('post/a.mp4'))); assert.equal(pieces(), 3); await s.writeBytes('post/a.mp4', again); assert.ok(again.equals(await s.readBytes('post/a.mp4'))); assert.equal(pieces(), 2);
    assert.deepEqual((await Promise.all([1, 2, 3].map(() => s.claim('post/a/try1')))).sort(), [false, false, true]);          // only one may post
    for (const n of ['q-1', 'q-2', 'q-3']) await s.writeJson('ask/' + n, { n }); assert.deepEqual((await s.readAll('ask/q-')).map(x => x.n), ['q-1', 'q-2', 'q-3']); assert.deepEqual(await s.names('ask*'), []);
    M.delete([...M.keys()].find(k => k[0] === 'c')); await assert.rejects(s.readBytes('post/a.mp4'), /missing/);          // never half a video
    await s.remove(['post/a.mp4', 'ask/q-1', 'not-there']); assert.equal(pieces(), 0); assert.equal((await s.names('ask/')).length, 2);
    await s.save('acme', '{"a":1}', 'v1', true); C.clear(); assert.deepEqual(Object.keys(await s.versions()), ['acme']); assert.equal(await s.load('acme'), '{"a":1}'); await s.dropBoard('acme'); C.clear(); assert.deepEqual(await s.versions(), {});
    await s.tally('x'); await s.tally('x'); assert.equal(await s.tallied('x'), 2); assert.equal(await s.tallied('y'), 0);
    down = true; await assert.rejects(s.claim('post/b/try1'), /limit/); await assert.rejects(s.readJson('ask/q-2'), /limit/);          // out of quota is an error, never "nothing there"
    await s.tally('x');          // a counter never stops the real work
    console.log('ok'); process.exit(0);
  } catch (e) { console.error(e); process.exit(1); }
});
