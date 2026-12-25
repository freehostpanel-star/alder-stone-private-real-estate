// Where the online board keeps its data. Fast copy: Vercel Runtime Cache. Lasting copy: _drive.js, written only
// when a run stops for the owner, ends, or 30 minutes have passed, because free plans allow few writes there.
const { getCache } = require('@vercel/functions'), drive = require('./_drive.js');
const TTL = 60 * 60 * 24 * 30, cache = () => getCache({ namespace: 'board' }), file = c => `boards/${c}.json`, ready = drive.ready;

async function versions() {
  let v = await cache().get('versions'); if (v) return v;
  v = {}; for (const n of await drive.names('boards/')) v[n.slice(7, -5)] = 'b' + Date.now();
  await cache().set('versions', v, { ttl: TTL }); return v;
}
async function load(client) {
  let s = await cache().get('state:' + client); if (s) return s;
  const b = await drive.get(file(client)); s = b && b.toString('utf8'); if (s) await cache().set('state:' + client, s, { ttl: TTL }); return s;
}
async function save(client, text, version, resting) {
  const all = { ...await versions(), [client]: version }, last = await cache().get('saved:' + client);
  await cache().set('state:' + client, text, { ttl: TTL }); await cache().set('versions', all, { ttl: TTL });
  if (!resting && last && Date.now() - last < 18e5) return;
  await drive.put(file(client), text, 'application/json');
  await cache().set('saved:' + client, Date.now(), { ttl: TTL });
}
/* the small video of the reel being made: the cache is enough while it grows, the lasting copy is written when it is whole */
async function saveClip(client, bytes, keep) { await cache().set('clip:' + client, bytes.toString('base64'), { ttl: TTL }); if (keep) await drive.put(`clips/${client}.mp4`, bytes, 'video/mp4'); }
async function loadClip(client) { const s = await cache().get('clip:' + client); return s ? Buffer.from(s, 'base64') : drive.get(`clips/${client}.mp4`); }
async function tries(who) { const n = (await cache().get('tries:' + who) || 0) + 1; await cache().set('tries:' + who, n, { ttl: 900 }); return n; }
const forget = who => cache().delete('tries:' + who);
// Small private files for Telegram approval. Always read fresh: a decision must never come from an old copy.
const readBytes = drive.get, writeBytes = drive.put, names = drive.names, remove = drive.del;
const readJson = async n => { const b = await readBytes(n); return b ? JSON.parse(b.toString('utf8')) : null; }, writeJson = (n, o) => writeBytes(n, JSON.stringify(o), 'application/json');
const claim = drive.first;      // true only for the first caller of this name, also when two ask at the same moment
const readAll = async prefix => (await Promise.all((await names(prefix)).map(readJson))).filter(Boolean);
async function dropBoard(client) { const all = { ...await versions() }; delete all[client]; await remove([file(client), `clips/${client}.mp4`]); await cache().delete('state:' + client); await cache().delete('clip:' + client); await cache().set('versions', all, { ttl: TTL }); }
module.exports = { used: () => drive.used(), tally: n => drive.tally(n), tallied: n => drive.tallied(n), claim, saveClip, loadClip, readBytes, writeBytes, readJson, writeJson, readAll, remove, names, dropBoard, ready, versions, load, save, tries, forget };
