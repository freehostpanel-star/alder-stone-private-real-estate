// Comments, messages and the bio. The agent only writes suggestions; every answer goes out after a tap in Telegram on that exact text.
// What strangers wrote is only ever data here. Meta does not let any app change a bio, so that one comes with a copy button.
const crypto = require('crypto'), kv = require('./_store.js'), ig = require('./_instagram.js');
const dir = c => `inbox/${c}/`, item = (c, k) => `${dir(c)}item-${k}.json`, bioFile = c => `${dir(c)}bio.json`, SEEN = { link_preview_options: { is_disabled: true } }, DAY = 864e5, MSG = 'instagram_manage_messages', TALK = 'instagram_manage_comments';
const cut = (s, n) => String(s == null ? '' : s).replace(/\r/g, '').trim().slice(0, n), key = (c, id) => crypto.createHash('sha256').update(c + '|' + id).digest('hex').slice(0, 16), when = t => Date.parse(String(t).replace(/\+0000$/, 'Z')) || 0;
const all = async c => kv.readAll(dir(c) + 'item-'), same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();

/* what still waits for an answer from us */
async function read(c) {
  const me = await ig.reader(c), acc = await ig.get(c); if (!me) return { error: 'Instagram is not connected' }; const found = [], miss = {}, own = acc.username; let chats = null;
  if (!me.may.includes(TALK)) miss.comments = 'not allowed'; else {
    const posts = ((await me('/media', { fields: 'id,caption,permalink,timestamp,comments_count', limit: 25 })).data || []).filter(p => p.comments_count > 0).slice(0, 15);
    await Promise.all(posts.map(async p => { try {
      for (const x of (await me.of(p.id + '/comments', { fields: 'id,text,timestamp,username,from,hidden,replies{text,username,from,timestamp}', limit: 50 })).data || []) {
        const by = x.username || (x.from || {}).username || '', answers = (x.replies || {}).data || [];
        if (!cut(x.text, 9) || x.hidden || same(by, own) || answers.some(r => same(r.username || (r.from || {}).username, own))) continue;
        found.push({ id: String(x.id), kind: 'comment', from: cut(by, 40), text: cut(x.text, 600), at: when(x.timestamp), post: cut(p.caption, 160), link: /^https:\/\/www\.instagram\.com\//.test(p.permalink || '') ? p.permalink : '', dm: me.may.includes(MSG) && Date.now() - when(x.timestamp) < 7 * DAY });
      } } catch (e) { miss.comments = cut(e.message, 160); } }));
  }
  if (!me.may.includes(MSG)) miss.messages = 'not allowed'; else try {
    const list = (await me('/conversations', { platform: 'instagram', fields: 'id,updated_time,messages.limit(6){id,created_time,from,message}', limit: 20 })).data || []; chats = list.length;
    for (const t of list) {
      const m = ((t.messages || {}).data || []).sort((a, b) => when(b.created_time) - when(a.created_time)), last = m[0]; if (!last || same((last.from || {}).username, own) || String((last.from || {}).id) === String(me.user)) continue;
      found.push({ id: String(last.id), kind: 'message', to: String(last.from.id), from: cut(last.from.username, 40), text: cut(last.message, 600) || '(photo ya video)', at: when(last.created_time), before: m.slice(1).reverse().map(x => ({ us: same((x.from || {}).username, own), text: cut(x.message, 300) })) });
    } } catch (e) { miss.messages = cut(e.message, 160); }
  const have = new Map((await all(c)).map(x => [x.key, x])), rows = found.map(x => ({ ...x, key: key(c, x.id) })).filter(x => !['sent', 'skipped'].includes(have.get(x.key)?.status)).sort((a, b) => b.at - a.at).slice(0, 40);
  await Promise.all(rows.filter(x => !have.has(x.key)).map(x => kv.writeJson(item(c, x.key), { ...x, client: c, status: 'new' })));
  const old = [...have.values()].filter(x => ['sent', 'skipped'].includes(x.status) ? Date.now() - x.done > 30 * DAY : !rows.some(r => r.key === x.key)); if (old.length) await kv.remove(old.map(x => item(c, x.key)));          // answered in the app, or long ago
  let bio = null; try { bio = (await me('', { fields: 'biography' })).biography || ''; } catch { } const b = await kv.readJson(bioFile(c)); if (b && !b.live && bio !== null && cut(bio, 200) === cut(b.text, 200)) { b.live = true; await kv.writeJson(bioFile(c), b); }
  if (chats === 0) miss.messages = 'Instagram shows this app no conversation at all. Before Meta has reviewed the app it may only show people with a role in it';
  await tally(c, { at: new Date().toISOString(), miss });
  return { items: rows.map(({ to, id, client, ...x }) => ({ ...x, at: new Date(x.at).toISOString(), drafted: have.get(x.key)?.status === 'asked', open: x.kind === 'comment' || Date.now() - x.at < DAY })), miss, chats, bio, suggested: b };
}

const card = x => `${x.kind === 'comment' ? '💬 Comment' : '✉️ DM'}${x.from ? ' @' + x.from : ''}\n"${cut(x.text, 350)}"${x.post ? `\n(post: ${cut(x.post, 60).split('\n')[0]})` : ''}\n\n${x.reply ? `Jawab:\n${x.reply}` : ''}${x.private ? `${x.reply ? '\n\n' : ''}Aur DM mein:\n${x.private}` : ''}`;
const keys = k => ({ inline_keyboard: [[{ text: '✅ Bhejo', callback_data: `ib:${k}:y` }, { text: '✏️ Badlo', callback_data: `ib:${k}:e` }, { text: '🚫 Chhodo', callback_data: `ib:${k}:n` }]] });
async function show(tg, x) { const m = await tg('sendMessage', { chat_id: x.chat, text: card(x), reply_markup: keys(x.key), ...SEEN }); x.message_id = m.message_id; x.status = 'asked'; delete x.prompt; await kv.writeJson(item(x.client, x.key), x); }

/* the agent's suggestions become cards in Telegram, one per person who wrote */
async function drafts(tg, to, d) {
  const c = d.client, out = { asked: 0, skipped: 0, refused: [] }, list = (Array.isArray(d.replies) ? d.replies : []).slice(0, 80), self = []; let n = 0;
  for (const r of list) {
    const x = /^[0-9a-f]{16}$/.test(r.key || '') && await kv.readJson(item(c, r.key)), no = why => out.refused.push({ key: cut(r.key, 20), why }); if (!x || !['new', 'asked'].includes(x.status)) { no('not waiting any more'); continue; }
    if (r.skip) { if (r.owner) self.push(x); Object.assign(x, { status: 'skipped', done: Date.now() }); await kv.writeJson(item(c, x.key), x); out.skipped++; continue; }
    if (out.asked >= 12) { no('enough cards for one time'); continue; }
    const reply = cut(r.reply, 1000), dm = x.kind === 'comment' ? cut(r.dm, 1000) : ''; if (!reply || Buffer.byteLength(x.kind === 'message' ? reply : dm) > 950 || reply.length > 500) { no('empty or too long'); continue; }
    if (dm && !x.dm) { no('no private message possible for this comment'); continue; } if (x.kind === 'message' && Date.now() - x.at > DAY) { no('older than 24 hours: only the owner can answer this in the app'); continue; }
    if (x.status === 'asked' && x.message_id) try { await tg('editMessageReplyMarkup', { chat_id: x.chat, message_id: x.message_id }); } catch { }
    if (!n++ && d.intro) await tg('sendMessage', { chat_id: to.chat, text: cut(d.intro, 500), ...SEEN }); Object.assign(x, { reply, private: dm, chat: to.chat, user: to.user }); await show(tg, x); out.asked++;
  }
  if (self.length) await tg('sendMessage', { chat_id: to.chat, text: cut(`Yeh aap khud dekho, Instagram app mein:\n\n${self.map(x => `${x.kind === 'comment' ? '💬' : '✉️'} @${x.from}: ${cut(x.text, 140)}`).join('\n')}`, 3500), ...SEEN });
  await tally(c, { status: 'idle' }); return { code: 200, ...out };
}
async function bio(tg, to, d) {
  const text = cut(d.text, 400), c = d.client; if (!text || [...text].length > 150) return { code: 400, error: 'a bio has 1 to 150 characters' };
  const m = await tg('sendMessage', { chat_id: to.chat, text: `📝 Naya bio (${[...text].length}/150)\n\n${text}${d.why ? '\n\nKyun: ' + cut(d.why, 400) : ''}\n\nInstagram kisi bhi app ko bio badalne nahi deta. Copy karo, phir Instagram > Edit profile > Bio mein paste karo.`, reply_markup: { inline_keyboard: [[{ text: '📋 Bio copy karo', copy_text: { text } }]] }, ...SEEN });
  await kv.writeJson(bioFile(c), { text, at: new Date().toISOString(), live: false }); await tally(c, {}); return { code: 200, message_id: m.message_id };
}

/* the answer really goes out here, once */
async function send(x) {
  const w = await ig.writer(x.client, x.kind === 'message' ? MSG : TALK); if (!w) throw Object.assign(new Error('Instagram ne iski permission nahi di hai.'), { answered: true });
  const once = `${dir(x.client)}once-${x.key}`, step = async (name, f) => { if (x[name]) return; if (!await kv.claim(`${once}-${name}`)) throw new Error('Yeh jawab shayad pehle hi ja chuka hai. Instagram mein dekho.'); try { await f(); x[name] = true; await kv.writeJson(item(x.client, x.key), x); } catch (e) { if (e.answered) await kv.remove([`${once}-${name}`]); throw e; } };
  if (x.kind === 'message') return step('replied', () => w.post(w.user + '/messages', { recipient: { id: x.to }, message: { text: x.reply } }));
  /* the message first: the public answer says it is there, so it may only go out when that is true */
  if (x.private) try { await step('messaged', () => w.post(w.user + '/messages', { recipient: { comment_id: x.id }, message: { text: x.private } })); } catch (e) { throw Object.assign(new Error('DM nahi gaya, isliye comment par bhi kuch nahi likha: ' + e.message), { answered: e.answered }); }
  await step('replied', () => w.post(x.id + '/replies', { message: x.reply }));
}
/* a tap: true when it was ours */
async function tap(tg, q, from, chat) {
  const [act, k, what] = String(q.data || '').split(':'); if (act !== 'ib') return false; const say = (text, big) => tg('answerCallbackQuery', { callback_query_id: q.id, ...(text ? { text, show_alert: !!big } : {}) });
  const x = (await kv.names('inbox/')).find(n => n.endsWith(`/item-${k}.json`)), r = x && await kv.readJson(x); if (!r || r.user !== from || r.chat !== chat || r.message_id !== q.message.message_id || r.status !== 'asked') { await say('Is par faisla ho chuka hai.'); return true; }
  const finish = async (status, line) => { Object.assign(r, { status, done: Date.now() }); await kv.writeJson(x, r); try { await tg('editMessageText', { chat_id: chat, message_id: r.message_id, text: card(r) + '\n\n' + line, ...SEEN }); } catch { } await tally(r.client, {}); };
  if (what === 'n') { await say('Chhod diya.'); await finish('skipped', '🚫 Chhod diya'); return true; }
  if (what === 'e') { const p = await tg('sendMessage', { chat_id: chat, text: `@${r.from} ko kya jawab dena hai? Is message ka reply karke likho.`, reply_markup: { force_reply: true } }); r.prompt = p.message_id; await kv.writeJson(x, r); await say(); return true; }
  if (what !== 'y') { await say(); return true; }
  try { await send(r); await say('Chala gaya ✅'); await finish('sent', '✅ Instagram par bhej diya'); }
  catch (e) { await say(cut(e.message, 190), true); }
  return true;
}
/* the owner's own words replace the suggestion; it still needs the tap */
async function typed(tg, m) {
  const to = m.reply_to_message && m.reply_to_message.message_id, text = cut(m.text, 500); if (!to || !text) return false;
  const x = (await kv.readAll('inbox/')).find(i => i && i.prompt === to && i.user === m.from.id && i.chat === m.chat.id && i.status === 'asked'); if (!x) return false;
  try { await tg('editMessageReplyMarkup', { chat_id: x.chat, message_id: x.message_id }); } catch { } x.reply = text; await show(tg, x); return true;
}
/* the board shows only how many, never what people wrote */
async function tally(c, more) {
  const s = await kv.load(c); if (!s) return; const d = JSON.parse(s), rows = await all(c), n = st => rows.filter(x => x.status === st).length, b = await kv.readJson(bioFile(c));
  d.inbox = { status: 'idle', ...(d.inbox || {}), ...more, waiting: n('new'), asked: n('asked'), sent: n('sent'), bio: b ? (b.live ? 'live' : 'ready') : null }; if (d.inbox.status !== 'working') delete d.inbox.doing;
  await kv.save(c, JSON.stringify(d), Date.now() + '-' + crypto.randomBytes(3).toString('hex'), true);
}
const mark = (c, d) => tally(c, d.status === 'working' ? { status: 'working', doing: cut(d.doing, 120), started: new Date().toISOString() } : { status: 'idle' });
module.exports = { read, drafts, bio, tap, typed, mark, dir };
