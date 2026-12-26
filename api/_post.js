// Posts one approved reel to Instagram, after the tap in Telegram. Three locks: the yes must come from the one person who decides for this
// client, it must be for exactly this video and caption (checksum), and the same reel can never go out twice.
const crypto = require('crypto'), kv = require('./_store.js'), ig = require('./_instagram.js');
const film = (c, d) => d ? `post/${c}.${d.slice(0, 24)}.mp4` : `post/${c}.mp4`,          // one file per reel, so two approved reels can wait side by side
  dir = c => `post/${c}/`, book = (c, d) => `${dir(c)}${d.slice(0, 24)}.json`, STALE = 6 * 60e3, rest = ms => new Promise(r => setTimeout(r, ms));
/* only when Meta said "the hour is full": then nothing was posted, so the same yes is tried again later, for three hours */
const AGAIN = 3.25 * 36e5, GAP = 40 * 6e4, waits = L => !!L && L.status === 'failed' && !!L.limited && Date.now() - L.limited < AGAIN, retry = L => waits(L) && Date.now() - L.at >= GAP;
const digest = (video, caption) => crypto.createHash('sha256').update(video).update('\0' + caption).digest('hex');

/* the exact file waits here from the moment it is sent for approval until it is posted or refused */
const hold = (c, d, video) => kv.writeBytes(film(c, d), video, 'video/mp4'), free = (c, d) => kv.remove([film(c, d)]).catch(() => { });
const ledger = async (c, d) => /^[0-9a-f]{64}$/.test(d || '') ? kv.readJson(book(c, d)) : null;

async function load(api, video, caption, step) {
  const c = await api.post(api.user + '/media', { media_type: 'REELS', upload_type: 'resumable', caption, share_to_feed: 'true' }); await step(c.id); await api.upload(c.id, video);
}
async function ready(api, id, tries) {
  let s = {}; for (let i = 0; i < tries; i++) { s = await api.get(id, { fields: 'status_code,status' }); if (s.status_code !== 'IN_PROGRESS') break; await rest(+process.env.POST_WAIT || 4000); } return s;
}
/* everything except the last step: Instagram takes the video and checks it, and nobody can see it */
async function rehearse(c, video, caption) {
  const api = await ig.writer(c); if (!api) return { error: 'Instagram is not connected, or posting was not allowed' }; let id; await load(api, video, caption, x => { id = x; }); const s = await ready(api, id, 50); return { status: s.status_code, detail: String(s.status || '').slice(0, 200) };
}

/* a = the answer from Telegram, person = who may decide now. Safe to call again after any crash */
async function go(c, a, person) {
  if (!a || a.status !== 'approved' || !a.live) return { status: 'refused', why: 'not approved for posting' };
  if (!person || a.by !== String(person.user)) return { status: 'refused', why: 'the yes did not come from the right person' };
  if (!/^[0-9a-f]{64}$/.test(a.digest || '')) return { status: 'refused', why: 'no checksum' };
  if (a.post_at && !(Date.parse(a.post_at) <= Date.now())) return { status: 'waiting', why: 'approved for a later time' };
  let L = await kv.readJson(book(c, a.digest)) || { n: 0, digest: a.digest, run: a.run }; if (['published', 'unclear', 'stopped'].includes(L.status)) return L;                 // unclear: only a person can look
  if (['working', 'publishing'].includes(L.status) && Date.now() - L.at < STALE) return { ...L, busy: true };
  const n = L.n + 1; if (!await kv.claim(`${dir(c)}${a.digest.slice(0, 24)}.try${n}`)) return { ...L, busy: true };                   // only one of two quick taps gets this
  const was = L.status, save = async x => { L = { ...L, ...x, at: Date.now() }; await kv.writeJson(book(c, a.digest), L); }, done = async (api, id) => {
    let link = null, media = id; try { if (!media) media = ((await api.get(api.user + '/media', { fields: 'id,caption', limit: 10 })).data || []).find(m => (m.caption || '').trim() === a.caption.trim())?.id; if (media) link = (await api.get(media, { fields: 'permalink' })).permalink || null; } catch { }
    await save({ status: 'published', media_id: media || null, permalink: link, posted: new Date().toISOString() }); await free(c, a.digest); return L; };
  try {
    const api = await ig.writer(c); if (!api) throw new Error('Instagram juda nahi hai, ya post karne ki permission nahi hai.');
    let s = L.container ? await api.get(L.container, { fields: 'status_code' }).catch(e => { if (was !== 'publishing' && ig.LIMIT.test(e.message)) throw e; return {}; }) : {}; if (L.container && s.status_code === 'PUBLISHED') return await done(api);
    if (was === 'publishing' && s.status_code !== 'FINISHED') { await save({ n, status: 'unclear', why: 'Pichli koshish beech mein ruki. Instagram par dekho ki reel lagi hai ya nahi.' }); return L; }
    await save({ n, status: 'working', why: '' });
    if (s.status_code !== 'FINISHED') {
      const video = await kv.readBytes(film(c, a.digest)) || await kv.readBytes(film(c)); if (!video || digest(video, a.caption) !== a.digest) throw new Error('Video ya caption approve ke baad badal gaya. Naya version phir se approve karna hoga.');
      await load(api, video, a.caption, id => save({ container: id })); s = await ready(api, L.container, 55);
      if (s.status_code !== 'FINISHED') throw new Error(s.status_code === 'IN_PROGRESS' ? 'Instagram abhi video taiyaar kar raha hai. 5 minute baad dobara dabao.' : 'Instagram ne video nahi liya. ' + String(s.status || '').slice(0, 160));
    }
    await save({ status: 'publishing' });                                      // written BEFORE the call, so a crash right here is noticed
    let m; try { m = await api.post(api.user + '/media_publish', { creation_id: L.container }); } catch (e) { if (!e.answered) { await save({ status: 'unclear', why: 'Instagram ka jawab nahi aaya. Page par dekho ki reel lagi hai ya nahi.' }); return L; } throw e; }
    return await done(api, m.id);
  } catch (e) { const full = ig.LIMIT.test(e.message); await save({ n, status: 'failed', why: full ? 'Instagram ki ghante wali limit bhari hui hai.' : String(e.message).slice(0, 240), limited: full ? L.limited || Date.now() : null }); return L; }
}
/* the owner does not want it any more. Taking the next try's lock means a try that starts right now cannot post it. */
async function stop(c, d) {
  const L = await ledger(c, d); if (!L || L.status !== 'failed' || !await kv.claim(`${dir(c)}${d.slice(0, 24)}.try${L.n + 1}`)) return false; await kv.writeJson(book(c, d), { ...L, status: 'stopped', at: Date.now() }); await free(c, d); return true;
}
module.exports = { hold, free, go, stop, waits, retry, ledger, rehearse, digest, dir, film };
