// A short-lived desk where the main computer leaves the pieces of one film and helper computers bring back their frames. The ticket opens
// only this one job, for a few hours: with it one can read what was laid out and hand in results, nothing else on the board.
const crypto = require('crypto'), kv = require('./_store.js'), hash = t => crypto.createHash('sha256').update('farm|' + t).digest('hex').slice(0, 32);
const TICKET = /^[A-Za-z0-9_-]{32}$/, IN = /^in-[0-9]{1,2}$|^job$/, OUT = /^out-[0-9]-[a-z0-9]{1,12}$/, PIECE = 3e6, FULL = 190e6, dir = h => `farm/${h}/`;
async function open(hours, need) {
  for (const n of await kv.names('farm/')) if (n.endsWith('/until.json')) { const u = await kv.readJson(n); if (!u || u.at < Date.now()) await wipe(n.split('/')[1]); }          // what an old job left behind
  const used = kv.used ? await kv.used() : 0; if (!(+need > 0) || used + need * 4 / 3 > FULL) return { code: 507, error: 'the storage has no room for this', used };
  const ticket = crypto.randomBytes(24).toString('base64url'); await kv.writeJson(dir(hash(ticket)) + 'until.json', { at: Date.now() + Math.min(Math.max(+hours || 1, .1), 12) * 36e5 }); return { code: 200, ticket, used };
}
const wipe = async h => kv.remove(await kv.names(dir(h)));
/* boss: came with the board's own key. Returns what to answer. */
async function desk(ticket, name, method, boss, body) {
  if (!TICKET.test(ticket)) return { code: 404 }; const h = hash(ticket), u = await kv.readJson(dir(h) + 'until.json'); if (!u || u.at < Date.now()) return { code: 404 };
  if (!name) { if (!boss) return { code: 404 }; if (method === 'DELETE') { await wipe(h); return { code: 200 }; } return { code: 200, names: (await kv.names(dir(h))).map(n => n.split('/')[2]) }; }
  if (method === 'POST') {
    if (!(OUT.test(name) || boss && IN.test(name))) return { code: 403 }; const b = await body(); if (!b.length || b.length > PIECE) return { code: 413 };
    await kv.writeBytes(dir(h) + name, b); return { code: 200 };
  }
  if (method === 'DELETE') { if (!boss) return { code: 403 }; await kv.remove([dir(h) + name]); return { code: 200 }; }
  if (!(IN.test(name) || boss && OUT.test(name))) return { code: 403 }; const b = await kv.readBytes(dir(h) + name); return b ? { code: 200, bytes: b } : { code: 404 };
}
module.exports = { open, desk };
