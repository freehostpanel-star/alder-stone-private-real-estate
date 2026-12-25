// "Comment TEAM" gifts. The owner sees every text once in Telegram; one tap switches it on, and only those exact texts go out, to people
// who asked with the word. Instagram allows ONE message for a comment (within 7 days). The next one may only answer their own message.
// What strangers wrote is only compared with the words, never used for anything else.
const crypto = require('crypto'), kv = require('./_store.js'), ig = require('./_instagram.js'), V = require('./_vault.js').vault('gift');
const file = c => `gift/${c}/plan.json`, once = (c, w, who) => `gift/${c}/${w}-${crypto.createHash('sha256').update(String(who).toLowerCase()).digest('hex').slice(0, 20)}`, DAY = 864e5, QUIET = { link_preview_options: { is_disabled: true } };
const cut = (s, n) => String(s == null ? '' : s).replace(/\r/g, '').trim().slice(0, n), when = t => Date.parse(String(t).replace(/\+0000$/, 'Z')) || 0, same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase(), SLUG = /^[a-z0-9][a-z0-9-]{0,40}$/;
/* a short text that has the word on its own: "TEAM", "team please", not "what a great team you all are" */
const asks = (text, word) => { const w = (String(text || '').normalize('NFKC').replace(/@[\w.]+/g, ' ').match(/[\p{L}\p{N}]+/gu) || []).map(x => x.toLowerCase()); return (w.length > 0 && w.length <= 4 && w.includes(word.toLowerCase())) || (w.length <= 12 && w[0] === word.toLowerCase()); };          // also "TEAM, does it work on Android?"
/* Instagram counts our calls for an hour. When it says "enough", nobody is lost: they get their message at a later look. */
const LIMIT = /request limit|rate limit|too many (calls|actions)/i, seenFile = c => `gift/${c}/seen-2.json`, waitFile = c => `gift/${c}/wait.json`, holdFile = c => `gift/${c}/hold.json`, REST = 15 * 6e4;

const card = p => `🎁 "${p.word}" comment karne walon ke liye\n\nCOMMENT KE NEECHE (inmein se ek):\n${p.public.map(x => '• ' + x).join('\n')}\n\nDM 1, turant:\n${p.first}\n\n${p.next.map(n => `Jab woh DM mein ${n.word} likhe:\n${n.text}`).join('\n\n')}`;
const keys = p => ({ inline_keyboard: [p.status === 'on' ? [{ text: '⏸ Band karo', callback_data: 'gf:' + p.token + ':n' }] : [{ text: '✅ Chalu karo', callback_data: 'gf:' + p.token + ':y' }, { text: '🚫 Nahi', callback_data: 'gf:' + p.token + ':n' }]] });
const HOW = { asked: '\n\nChalu karoge toh yahi message apne aap jaayenge, sirf unko jo yeh shabd likhenge. Kabhi bhi band kar sakte ho.', on: '\n\n✅ Chalu hai. Yahi message apne aap ja rahe hain.', off: '\n\n🚫 Band hai. Kuch nahi jaayega.' };

/* the engine hands in the texts; nothing is on before the tap */
async function propose(tg, to, d) {
  const word = cut(d.word, 20), next = (Array.isArray(d.next) ? d.next : []).slice(0, 3).map(n => ({ word: cut(n.word, 20), text: cut(n.text, 1000), tell: !!n.tell })), pub = (Array.isArray(d.public) ? d.public : []).slice(0, 4).map(x => cut(x, 200)).filter(Boolean), first = cut(d.first, 1000), long = t => !t || Buffer.byteLength(t) > 950;
  if (!/^[\p{L}\p{N}]{2,20}$/u.test(word) || !pub.length || long(first) || next.some(n => !/^[\p{L}\p{N}]{2,20}$/u.test(n.word) || long(n.text))) return { code: 400, error: 'a text is missing or too long' };
  const old = await kv.readJson(file(d.client)), p = { client: d.client, word, public: pub, first, next, token: crypto.randomBytes(9).toString('base64url'), status: 'asked', chat: to.chat, user: to.user };
  const text = card(p) + HOW.asked; if (text.length > 4000) return { code: 400, error: 'all texts together are too long' };
  const m = await tg('sendMessage', { chat_id: to.chat, text, reply_markup: keys(p), ...QUIET }); p.message_id = m.message_id; await kv.writeJson(file(d.client), p);
  if (old && old.message_id) try { await tg('editMessageReplyMarkup', { chat_id: old.chat, message_id: old.message_id }); } catch { } return { code: 200, message_id: m.message_id };
}
async function tap(tg, q, from, chat) {
  const [act, token, what] = String(q.data || '').split(':'); if (act !== 'gf') return false; const say = text => tg('answerCallbackQuery', { callback_query_id: q.id, text, show_alert: true });
  const p = (await Promise.all((await kv.names('gift/')).filter(n => n.endsWith('/plan.json')).map(kv.readJson))).find(x => x && x.token === token); if (!p || p.user !== from || p.chat !== chat || p.message_id !== q.message.message_id || p.status === 'off') { await say('Yeh ab band hai. Naya message aayega toh wahan dabana.'); return true; }
  if (what === 'y' && p.status === 'asked') Object.assign(p, { status: 'on', since: Date.now(), until: Date.now() + 60 * DAY }); else if (what === 'n') p.status = 'off'; else { await say('Pehle se chalu hai.'); return true; }
  await kv.writeJson(file(p.client), p); await say(p.status === 'on' ? 'Chalu ho gaya ✅' : 'Band kar diya.');
  try { await tg('editMessageText', { chat_id: chat, message_id: p.message_id, text: card(p) + HOW[p.status], ...(p.status === 'on' ? { reply_markup: keys(p) } : {}), ...QUIET }); } catch { } return true;
}

/* look once: who asked and has no answer yet */
async function sweep(c, tell = async () => { }, force = false) {
  let all = false;
  const p = await kv.readJson(file(c)); if (!p || p.status !== 'on' || Date.now() > p.until) return { on: false };
  const hold = await kv.readJson(holdFile(c)); if (!force && hold && hold.until > Date.now()) return { on: true, resting: new Date(hold.until).toISOString() };
  for (const n of (await kv.names(`gift/${c}/bad-`))) if (LIMIT.test(((await kv.readJson(n)) || {}).why || '')) { await kv.remove([n, n.replace('/bad-', '/one-')]); all = true; }          // stopped by the limit before: they are asked for again
  const me = await ig.reader(c), w = await ig.writer(c, 'instagram_manage_comments'), acc = await ig.get(c), out = { on: true, sent: 0, answered: 0, failed: 0 }; if (!me || !w || !me.may.includes('instagram_manage_messages')) return { on: true, error: 'Instagram has not given the permission' };
  const still = async () => { const x = await kv.readJson(file(c)); return x && x.token === p.token && x.status === 'on'; };          // switched off while we work
  const fail = async (who, e) => { out.failed++; await kv.writeJson(once(c, 'bad', who), { at: Date.now(), who: cut(who, 40), why: cut(e.message, 200) }); if (await kv.claim(`gift/${c}/told-${p.token}`)) await tell(`"${p.word}" ka message nahi gaya: ${cut(e.message, 200)}\n\nComment karne walon ko aap Instagram app se bhi bhej sakte ho.`); };
  const rest = async (e, claim, at = 'reading') => { if (!LIMIT.test(e.message)) return false; if (claim) await kv.remove([claim]); await kv.writeJson(holdFile(c), { until: Date.now() + REST, at, code: e.code || '', why: cut(e.message, 200), usage: e.usage || '' }); out.resting = true; return true; };
  const seen = all ? {} : await kv.readJson(seenFile(c)) || {}, now = {}; let list = [], posts;
  try { posts = ((await me('/media', { fields: 'id,timestamp,comments_count', limit: 25 })).data || []).filter(x => x.comments_count > 0).slice(0, 12); } catch (e) { if (await rest(e)) return out; throw e; }
  const found = (await kv.readJson(waitFile(c)) || []).filter(x => x.at >= p.since && Date.now() - x.at < 7 * DAY), had = found.length; for (const m of posts) now[m.id] = m.comments_count;
  try { for (const m of posts.filter(x => seen[x.id] !== x.comments_count)) for (let after = '', n = 0; n < 6; n++) {
    const r = await me.of(m.id + '/comments', { fields: 'id,text,timestamp,username,from,replies{username}', limit: 50, ...(after && { after }) });
    for (const x of r.data || []) { const by = x.username || (x.from || {}).username || '', at = when(x.timestamp); if (at < p.since || Date.now() - at > 7 * DAY || same(by, acc.username) || !asks(x.text, p.word) || ((x.replies || {}).data || []).some(y => same(y.username, acc.username))) continue; if (!found.some(y => y.id === String(x.id))) found.push({ id: String(x.id), by, at }); }
    after = r.paging && r.paging.next && (r.paging.cursors || {}).after; if (!after) break;
  } } catch (e) { if (await rest(e)) return out; throw e; }
  /* who still waits is written down before we call the posts read: a stop in the middle loses nobody, and the next look needs only a few calls */
  let kept = had; const left = async a => { if (a.length || kept) { kept = a.length; await kv.writeJson(waitFile(c), a); } }; await left(found); await kv.writeJson(seenFile(c), now);
  try { list = (await me('/conversations', { platform: 'instagram', fields: 'id,participants,messages.limit(8){id,created_time,from,message}', limit: 30 })).data || []; } catch (e) { if (await rest(e)) return out; out.chats = cut(e.message, 120); }
  /* the owner may have written to somebody by hand: whoever has a message from us since their comment gets no second one */
  const wrote = x => list.some(t => ((t.participants || {}).data || []).some(y => same(y.username, x.by)) && ((t.messages || {}).data || []).some(m => m.from && (same(m.from.username, acc.username) || String(m.from.id) === String(me.user)) && when(m.created_time) >= x.at));
  for (const [i, x] of found.slice(0, 40).entries()) {
    const key = once(c, 'one', x.by || x.id); if (!await still()) return out; if (!await kv.claim(key)) continue;                                  // one gift for one person, also after a crash
    if (x.by && wrote(x)) { out.byHand = (out.byHand || 0) + 1; continue; }
    try { await w.post(w.user + '/messages', { recipient: { comment_id: x.id }, message: { text: p.first } }); out.sent++; } catch (e) { if (await rest(e, key, 'message to a comment')) { await kv.writeJson(waitFile(c), found.slice(i)); out.waiting = found.length - i; return out; } await fail(x.by || x.id, e); continue; }
    try { await w.post(x.id + '/replies', { message: p.public[parseInt(once(c, '', x.id).slice(-4), 16) % p.public.length] }); } catch (e) { out.reply = cut(e.message, 120); }                       // it says "look at your messages", so only after the message really went
  }
  await left(found.slice(40));
  for (const t of list) {
    const m = ((t.messages || {}).data || [])[0], f = m && m.from; if (!f || same(f.username, acc.username) || String(f.id) === String(me.user) || when(m.created_time) < p.since || Date.now() - when(m.created_time) > DAY) continue;
    const n = p.next.find(k => asks(m.message, k.word)); if (!n || !await still()) continue; const key = once(c, 'next-' + n.word.toLowerCase(), f.id); if (!await kv.claim(key)) continue;
    try { await w.post(w.user + '/messages', { recipient: { id: String(f.id) }, message: { text: n.text } }); out.answered++; if (n.tell) await tell(`🔔 @${cut(f.username, 40)} ne ${n.word} likha. Unse Instagram DM mein baat karo.`); } catch (e) { if (await rest(e, key, 'answer in a chat')) return out; await fail(f.id, e); }
  }
  return out;
}
/* every page that has a gift switched on; never twice within `gap` from one machine */
let last = 0; async function round(tell, gap = 2e4, force = false) { if (gap && Date.now() - last < gap) return; last = Date.now(); const out = {}; for (const n of (await kv.names('gift/')).filter(x => x.endsWith('/plan.json'))) { const c = n.split('/')[1]; try { out[c] = await sweep(c, tell, force); } catch (e) { out[c] = { error: cut(e.message, 200) }; } } return out; }
async function status(c) { const p = await kv.readJson(file(c)), n = await kv.names(`gift/${c}/`), k = w => n.filter(x => x.startsWith(`gift/${c}/${w}-`)).length; const h = await kv.readJson(holdFile(c)), q = await kv.readJson(waitFile(c)) || []; return { ...(q.length && { waiting: q.map(x => x.by) }), ...(h && h.until > Date.now() && { resting: { ...h, until: new Date(h.until).toISOString() } }), status: p ? p.status : null, word: p && p.word, sent: k('one') - k('bad'), failed: k('bad'), why: (await kv.readAll(`gift/${c}/bad-`)).map(x => ({ at: new Date(x.at).toISOString(), why: x.why, who: x.who || '' })), answers: p ? Object.fromEntries(p.next.map(x => [x.word, k('next-' + x.word.toLowerCase())])) : {} }; }

/* Meta knocks here when somebody comments. The knock itself is only a signal: we look for ourselves, so a false one can do nothing. */
/* Many knocks in one minute become one look at its end, so a busy reel does not use up the hour's calls. Our own answers knock too: those need no look. */
async function knock(raw, tell, wait = 6e4) {
  let d = {}; try { d = JSON.parse(raw.toString()); } catch { } const ours = (d.entry || []).length && d.entry.every(e => (e.changes || []).length && !e.messaging && e.changes.every(x => x.field === 'comments' && String(((x.value || {}).from || {}).id || '-') === String(e.id))); if (ours) return;
  const n = Math.floor(Date.now() / wait), key = `gift-tick-${n}`; if (!await kv.claim(key)) return; await new Promise(r => setTimeout(r, (n + 1) * wait - Date.now() + 50)); await kv.remove([key]); await round(tell, 0);
}
const word = () => V.sign('hook'); const greet = (q, eq) => q.get('hub.mode') === 'subscribe' && eq(q.get('hub.verify_token') || '', word()) ? q.get('hub.challenge') || '' : null;
const listen = host => ig.listen(`https://${host}/instagram/hook`, word());
module.exports = { propose, tap, sweep, round, knock, status, greet, listen, asks, SLUG };
