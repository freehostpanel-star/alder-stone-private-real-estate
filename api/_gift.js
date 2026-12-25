// "Comment TEAM" gifts. The owner sees every text once in Telegram; one tap switches it on, and only those exact texts go out, to people
// who asked with the word. Instagram allows ONE message for a comment (within 7 days). The next one may only answer their own message.
// What strangers wrote is only compared with the words, never used for anything else.
const crypto = require('crypto'), kv = require('./_store.js'), ig = require('./_instagram.js'), V = require('./_vault.js').vault('gift');
const file = c => `gift/${c}/plan.json`, once = (c, w, who) => `gift/${c}/${w}-${crypto.createHash('sha256').update(String(who).toLowerCase()).digest('hex').slice(0, 20)}`, DAY = 864e5, QUIET = { link_preview_options: { is_disabled: true } };
const cut = (s, n) => String(s == null ? '' : s).replace(/\r/g, '').trim().slice(0, n), when = t => Date.parse(String(t).replace(/\+0000$/, 'Z')) || 0, same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase(), SLUG = /^[a-z0-9][a-z0-9-]{0,40}$/;
/* a short text that has the word on its own: "TEAM", "team please", not "what a great team you all are" */
const asks = (text, word) => { const w = (String(text || '').normalize('NFKC').replace(/@[\w.]+/g, ' ').match(/[\p{L}\p{N}]+/gu) || []).map(x => x.toLowerCase()); return (w.length > 0 && w.length <= 4 && w.includes(word.toLowerCase())) || (w.length <= 12 && w[0] === word.toLowerCase()); };          // also "TEAM, does it work on Android?"
/* Instagram counts our calls for an hour. When it says "enough", nobody is lost: they get their message at a later look. */
const LIMIT = ig.LIMIT, seenFile = c => `gift/${c}/seen-2.json`, waitFile = c => `gift/${c}/wait.json`, lookFile = c => `gift/${c}/look.json`, holdFile = c => `gift/${c}/hold.json`, REST = 40 * 6e4;

const card = p => `🎁 "${p.word}" comment karne walon ke liye\n\nCOMMENT KE NEECHE (inmein se ek):\n${p.public.map(x => '• ' + x).join('\n')}\n\nDM 1, turant:\n${p.first}\n\n${p.next.map(n => `Jab woh DM mein ${n.word} likhe:\n${n.text}`).join('\n\n')}`;
const keys = p => ({ inline_keyboard: [p.status === 'on' ? [{ text: '⏸ Band karo', callback_data: 'gf:' + p.token + ':n' }] : [{ text: '✅ Chalu karo', callback_data: 'gf:' + p.token + ':y' }, { text: '🚫 Nahi', callback_data: 'gf:' + p.token + ':n' }]] });
const HOW = { asked: '\n\nChalu karoge toh yahi message apne aap jaayenge, sirf unko jo yeh shabd likhenge. Kabhi bhi band kar sakte ho.', on: '\n\n✅ Chalu hai. Yahi message apne aap ja rahe hain.', off: '\n\n🚫 Band hai. Kuch nahi jaayega.', rest: '\n\n⏸ Abhi band hai. Kuch apne aap nahi jaayega. Chalu karoge toh sirf uske baad wale comments par message jaayega.' };

/* the engine hands in the texts; nothing is on before the tap */
async function propose(tg, to, d) {
  const word = cut(d.word, 20), next = (Array.isArray(d.next) ? d.next : []).slice(0, 3).map(n => ({ word: cut(n.word, 20), text: cut(n.text, 1000), tell: !!n.tell })), pub = (Array.isArray(d.public) ? d.public : []).slice(0, 4).map(x => cut(x, 200)).filter(Boolean), first = cut(d.first, 1000), long = t => !t || Buffer.byteLength(t) > 950;
  if (!/^[\p{L}\p{N}]{2,20}$/u.test(word) || !pub.length || long(first) || next.some(n => !/^[\p{L}\p{N}]{2,20}$/u.test(n.word) || long(n.text))) return { code: 400, error: 'a text is missing or too long' };
  const old = await kv.readJson(file(d.client)), p = { client: d.client, word, public: pub, first, next, token: crypto.randomBytes(9).toString('base64url'), status: 'asked', chat: to.chat, user: to.user };
  const text = card(p) + HOW.asked; if (text.length > 4000) return { code: 400, error: 'all texts together are too long' };
  const m = await tg('sendMessage', { chat_id: to.chat, text, reply_markup: keys(p), ...QUIET }); p.message_id = m.message_id; await kv.writeJson(file(d.client), p);
  if (old && old.message_id) try { await tg('editMessageReplyMarkup', { chat_id: old.chat, message_id: old.message_id }); } catch { } return { code: 200, message_id: m.message_id };
}
/* switched off for a while because the owner said so in the chat. Only the owner's tap switches it on again, and then only for new comments. */
async function off(tg, to, d) {
  const p = await kv.readJson(file(d.client)); if (!p || p.status === 'off') return { code: 409, error: 'nothing is switched on' }; p.status = 'asked'; await kv.writeJson(file(d.client), p);
  try { await tg('editMessageText', { chat_id: p.chat, message_id: p.message_id, text: card(p) + HOW.rest, reply_markup: keys(p), ...QUIET }); } catch { } return { code: 200, status: 'off until the tap' };
}
async function tap(tg, q, from, chat) {
  const [act, token, what] = String(q.data || '').split(':'); if (act !== 'gf') return false; const say = text => tg('answerCallbackQuery', { callback_query_id: q.id, text, show_alert: true });
  const p = (await Promise.all((await kv.names('gift/')).filter(n => n.endsWith('/plan.json')).map(kv.readJson))).find(x => x && x.token === token); if (!p || p.user !== from || p.chat !== chat || p.message_id !== q.message.message_id || p.status === 'off') { await say('Yeh ab band hai. Naya message aayega toh wahan dabana.'); return true; }
  if (what === 'y' && p.status === 'asked') Object.assign(p, { status: 'on', since: Date.now(), until: Date.now() + 60 * DAY }); else if (what === 'n') p.status = 'off'; else { await say('Pehle se chalu hai.'); return true; }
  await kv.writeJson(file(p.client), p); await say(p.status === 'on' ? 'Chalu ho gaya ✅' : 'Band kar diya.');
  try { await tg('editMessageText', { chat_id: chat, message_id: p.message_id, text: card(p) + HOW[p.status], ...(p.status === 'on' ? { reply_markup: keys(p) } : {}), ...QUIET }); } catch { } return true;
}

/* Two ways to the same small steps. knock(): Meta sends us the comment itself, so an answer costs two calls and nothing is read.
   sweep(): a slow look for what no knock told us about. Meta counts our calls over one hour, and calling on when it says "enough" makes the wait longer. */
const LOOK = 10 * 6e4, FULL = 60, held = async c => { const h = await kv.readJson(holdFile(c)); return h && h.until > Date.now() ? h : null; };
const rest = async (c, out, e, at) => { if (!LIMIT.test(e.message)) return false; await kv.writeJson(holdFile(c), { until: Date.now() + REST, at, code: e.code || '', why: cut(e.message, 200), usage: e.usage || '' }); out.resting = true; return true; };
const failed = async (c, p, out, who, e, tell) => { out.failed++; await kv.writeJson(once(c, 'bad', who), { at: Date.now(), who: cut(who, 40), why: cut(e.message, 200) }); if (await kv.claim(`gift/${c}/told-${p.token}`)) await tell(`"${p.word}" ka message nahi gaya: ${cut(e.message, 200)}\n\nComment karne walon ko aap Instagram app se bhi bhej sakte ho.`); };
const still = async (c, p) => { const x = await kv.readJson(file(c)); return !!x && x.token === p.token && x.status === 'on'; };          // switched off while we work
const door = async c => { const me = await ig.reader(c), w = await ig.writer(c, 'instagram_manage_comments'), acc = await ig.get(c); return me && w && me.may.includes('instagram_manage_messages') ? { me, w, acc } : null; };
/* one person who asked: the message, then the short public answer. One gift for one person, also after a crash. Says true when Meta wants us to stop. */
async function give(c, p, w, x, out, tell, had = false) {
  const key = once(c, 'one', x.by || x.id); if (!await kv.claim(key)) return false; if (had) { out.byHand = (out.byHand || 0) + 1; return false; }
  try { await w.post(w.user + '/messages', { recipient: { comment_id: x.id }, message: { text: p.first } }); out.sent++; } catch (e) { if (LIMIT.test(e.message)) await kv.remove([key]); if (await rest(c, out, e, 'message to a comment')) return true; await failed(c, p, out, x.by || x.id, e, tell); return false; }
  try { await w.post(x.id + '/replies', { message: p.public[parseInt(once(c, '', x.id).slice(-4), 16) % p.public.length] }); } catch (e) { out.reply = cut(e.message, 120); await rest(c, out, e, 'public answer'); }          // it says "look at your messages", so only after the message really went
  return false;
}
/* their own next word (SETUP, CONNECT) in the chat */
async function next(c, p, w, f, text, out, tell) {
  const n = p.next.find(k => asks(text, k.word)); if (!n) return false; const key = once(c, 'next-' + n.word.toLowerCase(), f.id); if (!await kv.claim(key)) return false;
  try { await w.post(w.user + '/messages', { recipient: { id: String(f.id) }, message: { text: n.text } }); out.answered++; } catch (e) { if (LIMIT.test(e.message)) await kv.remove([key]); if (await rest(c, out, e, 'answer in a chat')) return true; await failed(c, p, out, f.id, e, tell); return false; }
  if (n.tell) { let by = f.username; if (!by && f.name) try { by = await f.name(); } catch { } await tell(`🔔 ${by ? '@' + cut(by, 40) : 'Kisi'} ne ${n.word} likha. Unse Instagram DM mein baat karo.`); } return false;
}
const fresh = (p, x) => x.at >= p.since && Date.now() - x.at < 7 * DAY;

async function sweep(c, tell = async () => { }, force = false) {
  const p = await kv.readJson(file(c)); if (!p || p.status !== 'on' || Date.now() > p.until) return { on: false };
  const h = await held(c); if (h) return { on: true, resting: new Date(h.until).toISOString() };
  const looked = await kv.readJson(lookFile(c)); if (!force && looked && Date.now() - looked.at < LOOK) return { on: true, early: true }; await kv.writeJson(lookFile(c), { at: Date.now() });
  const d = await door(c), out = { on: true, sent: 0, answered: 0, failed: 0 }; if (!d) return { on: true, error: 'Instagram has not given the permission' }; const { me, w, acc } = d;
  const seen = await kv.readJson(seenFile(c)) || {}, now = {}, found = (await kv.readJson(waitFile(c)) || []).filter(x => fresh(p, x)); let list = [];
  try {
    const posts = ((await me('/media', { fields: 'id,timestamp,comments_count', limit: 25 })).data || []).filter(x => x.comments_count > 0).slice(0, 12); for (const m of posts) now[m.id] = m.comments_count;
    for (const m of posts.filter(x => seen[x.id] !== x.comments_count)) for (let after = '', n = 0; n < 6; n++) {          // only posts with something new
      if (ig.load() > FULL) { delete now[m.id]; break; }                                                                    // the hour is nearly full: what is left is for answers and posting
      const r = await me.of(m.id + '/comments', { fields: 'id,text,timestamp,username,from,replies{username}', limit: 50, ...(after && { after }) });
      for (const x of r.data || []) { const by = x.username || (x.from || {}).username || '', at = when(x.timestamp); if (!fresh(p, { at }) || same(by, acc.username) || !asks(x.text, p.word) || ((x.replies || {}).data || []).some(y => same(y.username, acc.username))) continue; if (!found.some(y => y.id === String(x.id))) found.push({ id: String(x.id), by, at }); }
      after = r.paging && r.paging.next && (r.paging.cursors || {}).after; if (!after) break;
    }
  } catch (e) { if (await rest(c, out, e, 'reading')) return out; throw e; }
  await kv.writeJson(waitFile(c), found); await kv.writeJson(seenFile(c), now);          // written down first: a stop in the middle loses nobody
  try { list = (await me('/conversations', { platform: 'instagram', fields: 'id,participants,messages.limit(8){id,created_time,from,message}', limit: 30 })).data || []; } catch (e) { if (await rest(c, out, e, 'reading')) return out; out.chats = cut(e.message, 120); }
  /* the owner may have written to somebody by hand: whoever has a message from us since their comment gets no second one */
  const wrote = x => !!x.by && list.some(t => ((t.participants || {}).data || []).some(y => same(y.username, x.by)) && ((t.messages || {}).data || []).some(m => m.from && (same(m.from.username, acc.username) || String(m.from.id) === String(me.user)) && when(m.created_time) >= x.at));
  for (const [i, x] of found.slice(0, 40).entries()) { if (!await still(c, p)) return out; if (await give(c, p, w, x, out, tell, wrote(x))) { await kv.writeJson(waitFile(c), found.slice(i)); out.waiting = found.length - i; return out; } if (out.resting) { await kv.writeJson(waitFile(c), found.slice(i + 1)); return out; } }
  await kv.writeJson(waitFile(c), found.slice(40));
  for (const t of list) {
    const m = ((t.messages || {}).data || [])[0], f = m && m.from; if (!f || same(f.username, acc.username) || String(f.id) === String(me.user) || when(m.created_time) < p.since || Date.now() - when(m.created_time) > DAY) continue;
    if (!await still(c, p)) return out; if (await next(c, p, w, f, m.message, out, tell)) return out;
  }
  return out;
}
/* what Meta tells us, checked by its signature before. No text is kept; only how many knocks came, to see that they come at all. */
async function knock(raw, tell = async () => { }) {
  let d; try { d = JSON.parse(raw.toString()); } catch { return; } const all = {};
  for (const e of Array.isArray(d && d.entry) ? d.entry : []) {
    const c = await ig.client(e.id), p = c && await kv.readJson(file(c)); if (!p || p.status !== 'on' || Date.now() > p.until) continue; const out = all[c] = { sent: 0, answered: 0, failed: 0 }; let open = null;
    const go = async () => open = open || await door(c), t = e.time > 1e12 ? e.time : (e.time || 0) * 1000, at = Math.min(t || Date.now(), Date.now());
    for (const x of e.changes || []) {
      const v = x.value || {}, id = String(v.comment_id || v.id || ''), by = (v.from || {}).username || ''; if (x.field !== 'comments' || !/^\w{5,60}$/.test(id) || !v.text) continue; await count(c, 'comments'); if (String((v.from || {}).id) === String(e.id) || !fresh(p, { at }) || !asks(v.text, p.word) || !await go() || same(by, open.acc.username)) continue;
      if (await held(c) || await give(c, p, open.w, { id, by, at }, out, tell)) { const q = await kv.readJson(waitFile(c)) || []; if (!q.some(y => y.id === id)) await kv.writeJson(waitFile(c), [...q, { id, by, at }]); }
    }
    for (const x of e.messaging || []) {
      const m = x.message || {}, from = String((x.sender || {}).id || ''); if (!m.text || m.is_echo || !/^\d{5,30}$/.test(from) || from === String(e.id)) continue; await count(c, 'messages');
      if (!p.next.some(k => asks(m.text, k.word)) || await held(c) || !await go()) continue; await next(c, p, open.w, { id: from, name: async () => (await open.me.of(from, { fields: 'username' })).username }, m.text, out, tell);          // while we rest the slow look finds them
    }
  }
  return all;
}
const count = async (c, what) => { const k = await kv.readJson(`gift/${c}/knocks.json`) || {}; k[what] = { n: ((k[what] || {}).n || 0) + 1, last: new Date().toISOString() }; await kv.writeJson(`gift/${c}/knocks.json`, k); };
/* every page that has a gift switched on; never twice within `gap` from one machine */
let last = 0; async function round(tell, gap = 2e4, force = false) { if (gap && Date.now() - last < gap) return; last = Date.now(); const out = {}; for (const n of (await kv.names('gift/')).filter(x => x.endsWith('/plan.json'))) { const c = n.split('/')[1]; try { out[c] = await sweep(c, tell, force); } catch (e) { out[c] = { error: cut(e.message, 200) }; } } return out; }
/* no call to Instagram for this page until then */
async function pause(c, minutes) { const m = Math.min(Math.max(+minutes || 0, 0), 1440), until = Date.now() + m * 6e4; await kv.writeJson(holdFile(c), { until, at: 'pause' }); return { ok: true, until: new Date(until).toISOString() }; }
async function status(c) { const p = await kv.readJson(file(c)), n = await kv.names(`gift/${c}/`), k = w => n.filter(x => x.startsWith(`gift/${c}/${w}-`)).length; const h = await kv.readJson(holdFile(c)), q = await kv.readJson(waitFile(c)) || []; return { knocks: await kv.readJson(`gift/${c}/knocks.json`) || {}, used: ig.load(), ours: kv.tallied ? await kv.tallied('instagram') : null, ...(q.length && { waiting: q.map(x => x.by) }), ...(h && h.until > Date.now() && { resting: { ...h, until: new Date(h.until).toISOString() } }), status: p ? p.status : null, word: p && p.word, sent: k('one') - k('bad'), failed: k('bad'), why: (await kv.readAll(`gift/${c}/bad-`)).map(x => ({ at: new Date(x.at).toISOString(), why: x.why, who: x.who || '' })), answers: p ? Object.fromEntries(p.next.map(x => [x.word, k('next-' + x.word.toLowerCase())])) : {} }; }

const word = () => V.sign('hook'); const greet = (q, eq) => q.get('hub.mode') === 'subscribe' && eq(q.get('hub.verify_token') || '', word()) ? q.get('hub.challenge') || '' : null;
const listen = host => ig.listen(`https://${host}/instagram/hook`, word());
module.exports = { propose, off, tap, sweep, round, knock, held, pause, status, greet, listen, asks, SLUG };
