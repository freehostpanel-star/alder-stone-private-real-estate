// The online board. One password-protected page; the engine posts the run here and the page reads it every second or two.
// Needs: BOARD_PASSWORD (to watch), BOARD_KEY (for the engine to send), and storage connected in Vercel: Upstash Redis (better) or a private Blob store.
const crypto = require('crypto'), fs = require('fs'), path = require('path'), store = require('./_store.js'), tg = require('./_telegram.js'), ig = require('./_instagram.js'), people = require('./_clients.js'), mind = require('./_understand.js'), meeting = require('./_meeting.js'), orders = require('./_orders.js'), post = require('./_post.js'), inbox = require('./_inbox.js'), farm = require('./_farm.js'), gift = require('./_gift.js'), page = require('./_pages.js'), { login, plain, telegram } = page;
const { waitUntil } = require('@vercel/functions');
const KEEP = { 'Cache-Control': 'private, max-age=604800' }, DAYS = 30, MAX = 700000, SLUG = /^[a-z0-9][a-z0-9-]{0,40}$/;
const env = () => ({ pass: process.env.BOARD_PASSWORD || '', key: process.env.BOARD_KEY || '' });
const hash = s => crypto.createHash('sha256').update(String(s)).digest(), same = (a, b) => crypto.timingSafeEqual(hash(a), hash(b));

const sign = until => until + '.' + crypto.createHmac('sha256', env().pass + '|' + env().key).update('board|' + until).digest('hex');
function signedIn(req) {
  const c = /(?:^|;\s*)board=(\d+)\.([0-9a-f]{64})/.exec(req.headers.cookie || '');
  return !!c && +c[1] > Date.now() && same(sign(c[1]), c[1] + '.' + c[2]);
}
const caller = req => hash(req.headers['x-real-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0]).toString('hex').slice(0, 16), html = f => fs.readFileSync(path.join(process.cwd(), 'dashboard', f));
async function bytes(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  const all = []; let n = 0; for await (const c of req) { all.push(c); if ((n += c.length) > 4.4e6) throw new Error('too big'); } return Buffer.concat(all);
}
async function body(req) {
  if (req.body !== undefined) return req.body;
  let s = ''; for await (const c of req) { s += c; if (s.length > MAX * 2) throw new Error('too big'); }
  return /json/.test(req.headers['content-type']) ? JSON.parse(s) : Object.fromEntries(new URLSearchParams(s));
}
/* "how we understand your page": the same screen for the client (their own page only) and for the owner */
async function pageOf(what, slug, about, req, u) {
  const post = req.method === 'POST', out = r => [r && r.error ? 409 : 200, r];
  if (what === '/state') return [200, { page: mind.shown(await mind.get(slug)), instagram: ig.shown(await ig.get(slug)), claude: await mind.hasKey() }];
  if (what === '/read' && post) return out(await mind.read(slug)); if (what === '/think' && post) return out(await mind.think(slug, about));
  if (what === '/answer' && post) { const b = await body(req), r = await mind.answer(slug, b.yes, b.note); return r ? [200, { ok: r }] : [409, { error: 'Pehle page samajhna hoga.' }]; }
  return [404, { error: 'not found' }];
}
module.exports = async (req, res) => {
  const u = new URL(req.url, 'http://x'), p = (u.searchParams.get('path') || u.pathname).replace(/\/+$/, '') || '/', E = env();
  const send = (code, type, out, h = {}) => {
    res.statusCode = code;
    for (const [k, v] of Object.entries({ 'Content-Type': type + (/^(image|video)\//.test(type) ? '' : '; charset=utf-8'), 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'", ...h })) res.setHeader(k, v);
    res.end(out);
  };
  const json = (code, o) => send(code, 'application/json', JSON.stringify(o));
  try {
    const missing = [E.pass.length < 8 && 'BOARD_PASSWORD (8 or more characters)', E.key.length < 16 && 'BOARD_KEY (16 or more characters)', !store.ready() && 'storage: Upstash Redis or a private Blob store, under Storage'].filter(Boolean);
    if (missing.length) return send(503, 'text/html', plain('Almost ready', `<h1>Almost ready</h1><p>Add these to the project in Vercel, then redeploy:</p><ul>${missing.map(m => `<li>${m}</li>`).join('')}</ul>`));

    if (p === '/api/push' && req.method === 'POST') {
      if (!same(req.headers.authorization || '', 'Bearer ' + E.key)) return json(401, { error: 'wrong key' });
      const d = await body(req), s = JSON.stringify(d);
      if (!d || !SLUG.test(d.client || '') || !d.brand) return json(400, { error: 'not a board state' });
      if (s.length > MAX) return json(413, { error: 'too big' });
      const step = d.run && (d.run.current || d.run.next), before = await store.load(d.client), kept = before && JSON.parse(before).inbox; delete d.inbox; if (kept) d.inbox = kept;                    // counted here, not by the engine
      await store.save(d.client, JSON.stringify(d), Date.now() + '-' + crypto.randomBytes(3).toString('hex'), !step || ['approval', 'publisher', 'analyst'].includes(step));
      return json(200, { ok: true });
    }
    /* the small video of the reel being made. The newest one is enough; a finished one is also kept for good */
    if (p === '/api/clip' && req.method === 'POST') {
      if (!same(req.headers.authorization || '', 'Bearer ' + E.key)) return json(401, { error: 'wrong key' });
      const c = u.searchParams.get('client') || '', b = await bytes(req);
      if (!SLUG.test(c) || b.toString('latin1', 4, 8) !== 'ftyp') return json(400, { error: 'not a video' }); if (b.length > 1.45e6) return json(413, { error: 'too big' });
      await store.saveClip(c, b, u.searchParams.get('keep') === '1'); return json(200, { ok: true });
    }
    /* the client's side: a private link opens the form, nothing else */
    if (p.startsWith('/join/') && p.length === 38) {
      const code = p.slice(6), who = 'j' + caller(req); if (await store.tries(who) > 30) return send(429, 'text/html', page.closed('Bahut baar koshish hui. 15 minute baad kholo.'));
      if (!await people.byCode(code, same)) return send(404, 'text/html', page.closed('Yeh link ab nahi chalta. ScaleDen se naya link maango.'));
      return send(303, 'text/plain', '', { Location: '/join', 'Set-Cookie': `join=${code}; Path=/; Max-Age=${DAYS * 86400}; HttpOnly; Secure; SameSite=Lax` });
    }
    if (p === '/join' || p.startsWith('/join/')) {
      const c = /(?:^|;\s*)join=([\w-]{32})(?:;|$)/.exec(req.headers.cookie || ''), r = c && await people.byCode(c[1], same), post = req.method === 'POST';
      if (!r) return p === '/join' || !post && p !== '/join/state' ? send(404, 'text/html', page.closed('Apna private link dobara kholo, jo ScaleDen ne bheja tha.')) : json(401, { error: 'Link dobara kholo.' });
      if (p === '/join') return send(200, 'text/html', html('join.html'));
      if (p === '/join/state') return json(200, { form: people.FORM, ...await people.view(r) });
      if (p === '/join/page') return send(200, 'text/html', html('page.html'));
      if (p === '/join/page/shot') { const f = await mind.photo(r.slug, u.searchParams.get('id')); return f ? send(200, f.type, f.bytes, KEEP) : send(404, 'text/plain', ''); }
      if (p.startsWith('/join/page/')) {
        const [code, d] = await pageOf(p.slice(10), r.slug, r.answers, req, u); if (d.ok && p.endsWith('/answer')) try { await tg.tell(`${r.answers.business || r.name}: ${d.ok.yes ? 'client ne kaha, aapne mera page sahi samjha.' : 'client ne page ki samajh mein yeh badlav bataya:'}${d.ok.note ? '\n\n' + d.ok.note : ''}`); } catch (e) { console.error('tell:', e.message); }
        return json(code, d);
      }
      if (p === '/join/save' && post) return json(200, { ok: !!await people.save(r, (await body(req)).answers) });
      if (p === '/join/file' && post) { const error = await people.upload(r, u.searchParams.get('kind'), await bytes(req)); return json(error ? 400 : 200, { error }); }
      if (p === '/join/file') { const f = await people.picture(r, u.searchParams.get('kind') || ''); return f ? send(200, f.type, f.bytes) : send(404, 'text/plain', ''); }
      if (p === '/join/finish' && post) return json(200, { missing: await people.finish(r) });
      if (p === '/join/telegram') { const l = await tg.invite(r.slug, r.answers.business || r.name); return l ? send(303, 'text/plain', '', { Location: l }) : send(409, 'text/html', page.closed('Telegram abhi taiyaar nahi hai. ScaleDen ko batao.', '/join')); }
      if (p === '/join/instagram') { const a = await ig.app(); return a ? send(303, 'text/plain', '', { Location: ig.start(a, r.slug, req.headers.host) }) : send(409, 'text/html', page.closed('Instagram abhi taiyaar nahi hai. ScaleDen ko batao.', '/join')); }
      return json(404, { error: 'not found' });
    }
    if (p === '/instagram/callback') {
      const who = ig.whose(u.searchParams.get('state'), same), theirs = who && await people.get(who), next = theirs ? '/join' : '/clients', code = u.searchParams.get('code');
      if (!who) return send(400, 'text/html', page.closed('Yeh link purana ho gaya. Wapas jaakar Connect Instagram dobara dabao.', '/join'));
      if (!code) return send(200, 'text/html', page.closed('Instagram joda nahi gaya, kyunki permission nahi mili. Dobara koshish kar sakte ho.', next));
      try { const r = await ig.finish(who, code, req.headers.host, theirs && theirs.answers.handle); if (theirs && !theirs.answers.handle) await people.save(theirs, { handle: '@' + r.username });
        return send(200, 'text/html', page.closed(`@${r.username} jud gaya. Ab dekho hum aapke page ko kaise samajhte hain.`, theirs ? '/join/page' : '/clients/page?client=' + who, 'Instagram jud gaya')); }
      catch (e) { console.error('instagram:', e.message); return send(200, 'text/html', page.closed('Instagram nahi juda. ' + e.message, next)); }
    }
    if ((p === '/instagram/removed' || p === '/instagram/delete') && req.method === 'POST') { const r = await ig.removed((await body(req)).signed_request, req.headers.host, same); return r ? json(200, r) : json(400, { error: 'not signed by Meta' }); }
    if (p === '/instagram/deleted') return send(200, 'text/html', page.closed('Is account ka data hamare yahan se hata diya gaya hai.', null, 'Data deleted'));

    if (p === '/api/clients' || p.startsWith('/api/clients/')) {              // the engine: only with BOARD_KEY
      if (!same(req.headers.authorization || '', 'Bearer ' + E.key)) return json(401, { error: 'wrong key' });
      const [, , , slug, what] = p.split('/'); if (!slug) return json(200, { clients: await Promise.all((await people.all()).map(r => people.view(r))) });
      const r = SLUG.test(slug) && await people.get(slug); if (!r) return json(404, { error: 'no such client' });
      if (what === 'file') { const f = await people.picture(r, u.searchParams.get('kind') || ''); return f ? send(200, f.type, f.bytes) : json(404, { error: 'no such file' }); }
      return json(200, await people.view(r));
    }
    if (p.startsWith('/api/page/')) {                                       // the engine reads what the page shows, and may write the understanding itself
      if (!same(req.headers.authorization || '', 'Bearer ' + E.key)) return json(401, { error: 'wrong key' });
      const slug = p.slice(10); if (!SLUG.test(slug)) return json(404, { error: 'no such page' });
      if (req.method === 'POST') { const b = await body(req), r = b.read ? await mind.read(slug, true) : b.rival ? await mind.rival(slug, b.rival) : b.audio ? await mind.audio(slug, b.audio, b.search) : await mind.keep(slug, b.mind); return json(r.error ? 409 : 200, r); }
      const d = await mind.get(slug); return d ? json(200, d) : json(404, { error: 'not read yet' });
    }
    if (p === '/team') return send(200, 'text/html', html('gift.html'), { 'Cache-Control': 'public, max-age=300' });       // the free skill: open to everybody, holds nothing private
    if (p === '/instagram/hook') {
      if (req.method !== 'POST') { const word = gift.greet(u.searchParams, same); return word === null ? send(403, 'text/plain', '') : send(200, 'text/plain', word); }
      const raw = await bytes(req); if (!await ig.signed(raw, req.headers['x-hub-signature-256'], same)) return json(401, { error: 'not signed by Meta', read: raw.length });
      waitUntil(gift.knock(raw, tg.tell)); return json(200, { ok: true });
    }
    if (p.startsWith('/api/gift/') && req.method === 'POST') {
      if (!same(req.headers.authorization || '', 'Bearer ' + E.key)) return json(401, { error: 'wrong key' });
      const d = await body(req) || {}, what = p.slice(10); if (what === 'listen') { const r = await gift.listen(req.headers.host); return json(r.error ? 409 : 200, r); } if (what === 'round') return json(200, await gift.round(tg.tell, 0, true));
      if (!SLUG.test(d.client || '')) return json(400, { error: 'bad request' }); if (what === 'status') return json(200, await gift.status(d.client)); if (what === 'pause') return json(200, await gift.pause(d.client, d.minutes));
      if (what === 'propose' || what === 'off') { const { code, ...r } = await tg.mail(what, d); return json(code, r); } return json(404, { error: 'not found' });
    }
    if (p === '/api/telegram/hook' && req.method === 'POST') {
      const u = await body(req); try { if (!await tg.hook(u, req.headers['x-telegram-bot-api-secret-token'], same)) return json(401, { error: 'no' }); } catch (e) { console.error('hook:', e.message); }
      return json(200, { ok: true });                                        // always 200, or Telegram repeats the same tap
    }
    if (p === '/api/orders/team' || p === '/api/keep') {                       // the engine: fetches what the owner asked for, and keeps a copy of the client's own files
      if (!same(req.headers.authorization || '', 'Bearer ' + E.key)) return json(401, { error: 'wrong key' }); const c = u.searchParams.get('client') || '', n = +(u.searchParams.get('n') || 0); if (!SLUG.test(c) || !(n >= 0 && n < 12)) return json(400, { error: 'bad request' });
      if (p === '/api/keep') { if (req.method === 'POST') { await store.writeBytes(`keep/${c}/${n}`, await bytes(req)); return json(200, { ok: true }); } const b = await store.readBytes(`keep/${c}/${n}`); return b ? send(200, 'application/octet-stream', b) : json(404, { error: 'nothing kept' }); }
      if (req.method !== 'POST') return json(200, { orders: await orders.waiting(c) }); const d = await body(req) || {}, r = await orders.mark(c, d.id, d.status, d.note); return json(r.error ? 404 : 200, r);
    }
    if (p === '/api/farm' || p.startsWith('/api/farm/')) {                    // helper computers: a ticket for one film, made with the key
      const boss = same(req.headers.authorization || '', 'Bearer ' + E.key), [, , , ticket, name] = p.split('/'); if (!ticket) { if (!boss) return json(401, { error: 'wrong key' }); const { code, ...r } = await farm.open(u.searchParams.get('hours'), +u.searchParams.get('bytes')); return json(code, r); }
      const r = await farm.desk(ticket, name || '', req.method, boss, () => bytes(req)); return r.bytes ? send(200, 'application/octet-stream', r.bytes) : json(r.code, r.names ? { names: r.names } : {});
    }
    if (p === '/api/due') {                                                  // posts only what the owner already approved for a time that has come
      const h = req.headers.authorization || ''; if (!same(h, 'Bearer ' + E.key) && !(process.env.CRON_SECRET && same(h, 'Bearer ' + process.env.CRON_SECRET))) return json(401, { error: 'wrong key' });
      const posted = await tg.due(); try { await gift.round(tg.tell, 0); } catch (e) { console.error('gift:', e.message); } return json(200, { posted });
    }
    if (p.startsWith('/api/telegram/')) {
      if (!same(req.headers.authorization || '', 'Bearer ' + E.key)) return json(401, { error: 'wrong key' });
      if (p === '/api/telegram/part' && req.method === 'POST') { await tg.upload(u.searchParams.get('client') || '', +u.searchParams.get('n'), await bytes(req)); return json(200, { ok: true }); }
      if (p === '/api/telegram/draft' && req.method === 'POST') { const { code, ...r } = await tg.draft(u.searchParams.get('client'), u.searchParams.get('text'), await bytes(req)); return json(code, r); }
      if (p === '/api/telegram/send' && req.method === 'POST') { const { code, ...r } = await tg.send(await body(req)); return json(code, r); }
      if ((p === '/api/telegram/note' || p === '/api/telegram/ask') && req.method === 'POST') { const { code, ...r } = await tg.speak(p.slice(14), await body(req)); return json(code, r); }
      if (p === '/api/telegram/answers') { const a = await tg.answers(u.searchParams.get('client')); return a ? json(200, a) : json(404, { error: 'no such client' }); }
      if (p === '/api/telegram/status') return json(200, await tg.status(u.searchParams.get('client'), u.searchParams.get('run')));
      return json(404, { error: 'not found' });
    }
    if (p.startsWith('/api/inbox/') && req.method === 'POST') {               // the engine reads what waits and hands in suggestions; only a tap in Telegram sends one
      if (!same(req.headers.authorization || '', 'Bearer ' + E.key)) return json(401, { error: 'wrong key' });
      const d = await body(req) || {}, what = p.slice(11); if (!SLUG.test(d.client || '')) return json(400, { error: 'bad request' });
      if (what === 'read') { const h = await gift.held(d.client); if (h) return json(409, { error: 'Instagram needs a rest until ' + new Date(h.until).toISOString() + '. Do not read now.' }); const r = await inbox.read(d.client); return json(r.error ? 409 : 200, r); } if (what === 'mark') { await inbox.mark(d.client, d); return json(200, { ok: true }); }
      if (what === 'drafts' || what === 'bio') { const { code, ...r } = await tg.mail(what, d); return json(code, r); } return json(404, { error: 'not found' });
    }
    if (p === '/api/rehearse' && req.method === 'POST') {                      // Instagram checks the video, nothing is published
      if (!same(req.headers.authorization || '', 'Bearer ' + E.key)) return json(401, { error: 'wrong key' });
      const d = await body(req); if (!SLUG.test(d.client || '') || !(d.parts > 0 && d.parts < 15)) return json(400, { error: 'bad request' });
      const names = Array.from({ length: d.parts }, (_, n) => tg.part(d.client, n)), video = Buffer.concat(await Promise.all(names.map(store.readBytes))); await store.remove(names); const r = await post.rehearse(d.client, video, String(d.caption || '')); return json(r.error ? 409 : 200, r);
    }
    if ((['/api/meeting/setup', '/api/meeting/door'].includes(p) && req.method === 'POST') || p === '/api/meeting/notes') {
      if (!same(req.headers.authorization || '', 'Bearer ' + E.key)) return json(401, { error: 'wrong key' });
      if (p === '/api/meeting/notes') return json(200, req.method === 'POST' ? await meeting.drop(u.searchParams.get('client'), ((await body(req)) || {}).drop) : { notes: await meeting.notes(u.searchParams.get('client')) }); const r = await meeting[p.slice(13)](await body(req)); return json(r.error ? 400 : 200, r);
    }
    if (p === '/login' && req.method === 'POST') {
      const who = caller(req);
      if (await store.tries(who) > 10) return send(429, 'text/html', login('Too many tries. Wait 15 minutes.'));
      if (!same((await body(req)).password || '', E.pass)) return send(401, 'text/html', login('That password is not right. Try again.'));
      const until = Date.now() + DAYS * 864e5; await store.forget(who);
      return send(303, 'text/plain', '', { Location: '/', 'Set-Cookie': `board=${sign(until)}; Path=/; Max-Age=${DAYS * 86400}; HttpOnly; Secure; SameSite=Lax` });
    }
    if (!signedIn(req)) return p === '/api/state' ? json(401, { error: 'signed out' }) : send(p === '/' ? 200 : 404, 'text/html', login());
    if (p === '/orders.js') return send(200, 'text/javascript', html('orders.js'));
    if (p === '/api/orders') {
      const d = req.method === 'POST' ? await body(req) || {} : null, c = d ? String(d.client || '') : u.searchParams.get('client') || ''; if (!SLUG.test(c) || !Object.keys(await store.versions()).includes(c)) return json(404, { error: 'no such client' });
      if (d) { const r = await orders.add(c, d.text, 'board'); if (r.error) return json(400, r); } return json(200, { orders: await orders.shown(c) });
    }
    if (p === '/studio.js') return send(200, 'text/javascript', html('studio.js'));
    if (p === '/api/clip') { const c = u.searchParams.get('client') || '', b = SLUG.test(c) && await store.loadClip(c); return b ? send(200, 'video/mp4', b, { 'Cache-Control': 'private, max-age=600' }) : send(404, 'text/plain', ''); }
    if (p === '/api/state') {
      waitUntil(gift.round(tg.tell, 3e5).catch(e => console.error('gift:', e.message)));        // an open board also looks, in case Meta does not knock
      const v = await store.versions();
      const names = Object.keys(v).sort(), want = u.searchParams.get('client'), c = names.includes(want) ? want : names[0];
      if (!c) return json(200, { clients: [] });
      const tag = v[c] + '-' + names.length; if (u.searchParams.get('v') === tag) return send(204, 'text/plain', '');
      const s = await store.load(c); if (!s) return json(200, { clients: [] });
      const t = await tg.config(), { meeting: _, ...open } = JSON.parse(s); return json(200, { ...open, clients: names, v: tag, telegram: t && t.owner ? 'on' : 'off', room: await meeting.closed() ? 'off' : 'on' });
    }
    if (['/api/meeting/open', '/api/meeting/join', '/api/meeting/note', '/api/meeting/end'].includes(p) && req.method === 'POST') {
      const c = u.searchParams.get('client') || ''; if (!Object.keys(await store.versions()).includes(c)) return json(404, { error: 'not found' });
      const r = await meeting[p.slice(13)](c, await body(req) || {}); return json(r.error ? 409 : 200, r);
    }
    if (p === '/meeting.js' || p === '/meeting-mic.js') return send(200, 'text/javascript', html(p.slice(1)));
    if (p === '/telegram') return send(200, 'text/html', telegram(req.method === 'POST' ? await tg.setup(await body(req), req.headers.host) : { c: await tg.config() }));
    if (p === '/clients') {
      const boards = Object.keys(await store.versions()), f = req.method === 'POST' ? await body(req) : {}, own = async () => { const mine = await people.all(); return boards.filter(b => !mine.some(m => m.slug === b)); }; let made = {};
      if (f.action === 'new') made = await people.create(f.name, boards); if (f.action === 'link') made = await people.relink(String(f.slug));
      if (f.action === 'remove' && SLUG.test(f.slug || '') && f.sure === 'yes') await people.remove(f.slug); if (f.action === 'unlink' && SLUG.test(f.slug || '')) await ig.drop(f.slug);
      const [mine, app, bot, claude] = await Promise.all([people.all(), ig.app(), tg.config(), mind.hasKey()]), list = await Promise.all(mine.map(r => people.view(r)));
      const ours = await Promise.all((await own()).map(async b => ({ slug: b, instagram: ig.shown(await ig.get(b)) })));
      return send(200, 'text/html', page.clients({ list, ours, limit: people.limit(), form: people.FORM, app: !!app, bot, claude, error: made.error, link: made.code && { slug: made.slug, url: `https://${req.headers.host}/join/${made.code}` } }));
    }
    if (p === '/clients/page' || p.startsWith('/clients/page/')) {
      const c = u.searchParams.get('client') || '', r = SLUG.test(c) && await people.get(c); if (!r && !Object.keys(await store.versions()).includes(c)) return send(404, 'text/plain', 'not found');
      if (p === '/clients/page') return send(200, 'text/html', html('page.html'));
      if (p === '/clients/page/shot') { const f = await mind.photo(c, u.searchParams.get('id')); return f ? send(200, f.type, f.bytes, KEEP) : send(404, 'text/plain', ''); }
      return json(...await pageOf(p.slice(13), c, r && r.answers, req, u));
    }
    if (p === '/claude') { const f = req.method === 'POST' ? await body(req) : {}; if (f.action === 'off') await mind.dropKey(); const error = f.action === 'key' ? await mind.saveKey(f.key) : null; return send(200, 'text/html', page.claude({ on: await mind.hasKey(), error, saved: f.action === 'key' && !error })); }
    if (p === '/clients/file') { const r = await people.get(SLUG.test(u.searchParams.get('client') || '') ? u.searchParams.get('client') : '-'), f = r && await people.picture(r, u.searchParams.get('kind') || ''); return f ? send(200, f.type, f.bytes) : send(404, 'text/plain', ''); }
    if (p === '/clients/instagram') { const a = await ig.app(), c = u.searchParams.get('client') || ''; if (!a || !Object.keys(await store.versions()).includes(c)) return send(303, 'text/plain', '', { Location: '/instagram' }); return send(303, 'text/plain', '', { Location: ig.start(a, c, req.headers.host) }); }
    if (p === '/instagram') { const f = req.method === 'POST' ? await body(req) : null, error = f && await ig.saveApp(f.link, f.secret), a = await ig.app(); return send(200, 'text/html', page.instagram({ host: req.headers.host, id: a && a.id, error, saved: f && !error, handles: (await people.all()).map(r => r.answers.handle).filter(Boolean) })); }
    if (p === '/') return send(200, 'text/html', html('index.html'), { 'Content-Security-Policy': "default-src 'self'; media-src 'self' blob:; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self' wss://api.elevenlabs.io; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" });
    send(404, 'text/plain', 'not found');
  } catch (e) { console.error(e.message); json(500, { error: 'The board has a problem. Try again in a minute.' }); }
};
