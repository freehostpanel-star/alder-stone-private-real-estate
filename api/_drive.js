// The lasting storage under _store.js: small private files by name. Two kinds, chosen by what is connected in Vercel:
//   Upstash Redis (KV_REST_API_URL, KV_REST_API_TOKEN), used first when it is there: its free plan allows far more reads.
//   Vercel Blob (BLOB_READ_WRITE_TOKEN): its free plan stops for weeks after 10,000 reads in a month.
const crypto = require('crypto');
const env = () => [process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN];
const redis = () => env().every(Boolean), ready = () => redis() || !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);

/* Redis: "f:<name>" holds the file as base64. A big one is cut: then "f:<name>" only says where its pieces are */
const SIZE = 3e6, KEEP = 40 * 86400, piece = (id, i) => `c:${id}:${i}`, plain = s => s.replace(/[\\*?[\]]/g, '\\$&');
async function ask(...cmd) {
  const [url, token] = env(), r = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(cmd) });
  const d = await r.json().catch(() => ({})); if (!r.ok || d.error) throw new Error('storage: ' + String(d.error || r.status).slice(0, 160)); return d.result;
}
const cut = v => { const m = /^big:([0-9a-f]+):(\d+)$/.exec(v || ''); return m ? Array.from({ length: +m[2] }, (_, i) => piece(m[1], i)) : []; };
const R = {
  async get(name) {
    const v = await ask('GET', 'f:' + name); if (v === null || v === undefined) return null; const keys = cut(v); if (!keys.length) return Buffer.from(v, 'base64');
    const all = []; for (const k of keys) { const x = await ask('GET', k); if (x === null) throw new Error('storage: a piece of ' + name + ' is missing'); all.push(Buffer.from(x, 'base64')); } return Buffer.concat(all);
  },
  async put(name, data) {
    const b = Buffer.from(data); let v = b.toString('base64');
    if (b.length > SIZE) { const id = crypto.randomBytes(9).toString('hex'), n = Math.ceil(b.length / SIZE); for (let i = 0; i < n; i++) await ask('SET', piece(id, i), b.subarray(i * SIZE, (i + 1) * SIZE).toString('base64'), 'EX', KEEP); v = `big:${id}:${n}`; }
    const old = cut(await ask('SET', 'f:' + name, v, 'GET')); if (old.length) await ask('DEL', ...old);          // the new file is whole before the old pieces go
  },
  first: async name => await ask('SET', 'f:' + name, Buffer.from(String(Date.now())).toString('base64'), 'NX') === 'OK',
  async names(prefix) {
    const out = new Set(); let at = '0'; do { const [next, keys] = await ask('SCAN', at, 'MATCH', 'f:' + plain(prefix) + '*', 'COUNT', 1000); at = String(next); keys.forEach(k => out.add(k.slice(2))); } while (at !== '0'); return [...out].sort();
  },
  async del(names) { for (const n of names) { const old = cut(await ask('GETDEL', 'f:' + n)); if (old.length) await ask('DEL', ...old); } },
};

const blob = () => require('@vercel/blob'), how = (type, over) => ({ access: 'private', allowOverwrite: over, addRandomSuffix: false, contentType: type });
const B = {
  async get(name) { const r = await blob().get(name, { access: 'private', useCache: false }); return r && r.stream ? Buffer.from(await new Response(r.stream).arrayBuffer()) : null; },
  put: (name, data, type = 'application/octet-stream') => blob().put(name, data, how(type, true)),
  async first(name) { try { await blob().put(name, String(Date.now()), how('text/plain', false)); return true; } catch (e) { if (/exist/i.test(e.message)) return false; throw e; } },
  names: async prefix => (await blob().list({ prefix })).blobs.map(b => b.pathname),
  del: names => blob().del(names),
};
const pick = f => (...a) => (redis() ? R : B)[f](...a);
/* a small counter in slots of ten minutes, kept for a day: how many calls we made ourselves. Without Redis there is none. */
const slot = t => String(Math.floor(t / 6e5)); async function tally(name) { if (redis()) try { const k = `t:${name}:${slot(Date.now())}`; await ask('INCR', k); await ask('EXPIRE', k, 86400); } catch { } }
async function tallied(name, slots = 7) { if (!redis()) return null; let n = 0; for (let i = 0; i < slots; i++) n += +(await ask('GET', `t:${name}:${slot(Date.now() - i * 6e5)}`)) || 0; return n; }
/* how many bytes lie there, because the free plan has a limit. null: not known */
async function used() { if (!redis()) return null; let at = '0', n = 0; do { const [next, keys] = await ask('SCAN', at, 'COUNT', 1000); at = String(next); for (let i = 0; i < keys.length; i += 40) n += (await Promise.all(keys.slice(i, i + 40).map(k => ask('STRLEN', k).catch(() => 0)))).reduce((a, b) => a + (+b || 0), 0); } while (at !== '0'); return n; }
module.exports = { used, tally, tallied, ready, get: pick('get'), put: pick('put'), first: pick('first'), names: pick('names'), del: pick('del') };
