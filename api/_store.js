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
async function tries(who) { const n = (await cache().get('tries:' + who) || 0) + 1; await cache().set('tries:' + who, n, { ttl: 900 }); return n; }
const forget = who => cache().delete('tries:' + who);
module.exports = { ready, versions, load, save, tries, forget };
