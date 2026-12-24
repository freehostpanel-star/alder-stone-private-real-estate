// Where the online board keeps its data. Fast copy: Vercel Runtime Cache. Lasting copy: Vercel Blob (private), written only
// when a run stops for the owner, ends, or 30 minutes have passed, because the free plan allows few writes there.
const { getCache } = require('@vercel/functions'), blob = require('@vercel/blob');
const TTL = 60 * 60 * 24 * 30, cache = () => getCache({ namespace: 'board' }), file = c => `boards/${c}.json`;
const ready = () => !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);

async function fromBlob(client) {
  const r = await blob.get(file(client), { access: 'private', useCache: false });
  return r && r.stream ? new Response(r.stream).text() : null;
}
async function versions() {
  let v = await cache().get('versions'); if (v) return v;
  v = {}; for (const b of (await blob.list({ prefix: 'boards/' })).blobs) v[b.pathname.slice(7, -5)] = 'b' + new Date(b.uploadedAt).getTime();
  await cache().set('versions', v, { ttl: TTL }); return v;
}
async function load(client) {
  let s = await cache().get('state:' + client); if (s) return s;
  s = await fromBlob(client); if (s) await cache().set('state:' + client, s, { ttl: TTL }); return s;
}
async function save(client, text, version, resting) {
  const all = { ...await versions(), [client]: version }, last = await cache().get('saved:' + client);
  await cache().set('state:' + client, text, { ttl: TTL }); await cache().set('versions', all, { ttl: TTL });
  if (!resting && last && Date.now() - last < 18e5) return;
  await blob.put(file(client), text, { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json' });
  await cache().set('saved:' + client, Date.now(), { ttl: TTL });
}
/* the small video of the reel being made: the cache is enough while it grows, the lasting copy is written when it is whole */
async function saveClip(client, bytes, keep) { await cache().set('clip:' + client, bytes.toString('base64'), { ttl: TTL }); if (keep) await blob.put(`clips/${client}.mp4`, bytes, { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'video/mp4' }); }
async function loadClip(client) { const s = await cache().get('clip:' + client); return s ? Buffer.from(s, 'base64') : readBytes(`clips/${client}.mp4`); }
async function tries(who) { const n = (await cache().get('tries:' + who) || 0) + 1; await cache().set('tries:' + who, n, { ttl: 900 }); return n; }
const forget = who => cache().delete('tries:' + who);
// Small private files for Telegram approval. Always read fresh: a decision must never come from an old copy.
const readBytes = async n => { const r = await blob.get(n, { access: 'private', useCache: false }); return r && r.stream ? Buffer.from(await new Response(r.stream).arrayBuffer()) : null; };
const writeBytes = (n, b, type = 'application/octet-stream') => blob.put(n, b, { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: type });
const readJson = async n => { const b = await readBytes(n); return b ? JSON.parse(b.toString('utf8')) : null; }, writeJson = (n, o) => writeBytes(n, JSON.stringify(o), 'application/json');
// true only for the first caller of this name, also when two ask at the same moment
const claim = async n => { try { await blob.put(n, String(Date.now()), { access: 'private', allowOverwrite: false, addRandomSuffix: false, contentType: 'text/plain' }); return true; } catch (e) { if (/exist/i.test(e.message)) return false; throw e; } };
const readAll = async prefix => (await Promise.all((await blob.list({ prefix })).blobs.map(b => readJson(b.pathname)))).filter(Boolean), remove = names => blob.del(names), names = async prefix => (await blob.list({ prefix })).blobs.map(b => b.pathname);
async function dropBoard(client) { const all = { ...await versions() }; delete all[client]; await blob.del([file(client), `clips/${client}.mp4`]); await cache().delete('state:' + client); await cache().delete('clip:' + client); await cache().set('versions', all, { ttl: TTL }); }
module.exports = { claim, saveClip, loadClip, readBytes, writeBytes, readJson, writeJson, readAll, remove, names, dropBoard, ready, versions, load, save, tries, forget };
