// Work the owner gives the team, from the box on the board or as a plain message to the bot. The agents pick it up at their next look
// (services/orders.py). An order can start or change work; it can never approve or post anything.
const crypto = require('crypto'), kv = require('./_store.js');
const dir = c => `orders/${c}/`, cut = (s, n) => String(s || '').replace(/\r/g, '').trim().slice(0, n), file = (c, id) => `${dir(c)}${id}.json`, ID = /^[a-z0-9]{8,10}-[0-9a-f]{8}$/;
const KEEP = 30, OPEN = 10;

async function all(client) { return (await kv.readAll(dir(client))).sort((a, b) => a.id < b.id ? -1 : 1); }
async function add(client, text, from, more = {}) {
  text = cut(text, 1000); if (!text) return { error: 'Write what the team should do.' };
  const old = await all(client); if (old.filter(o => o.status === 'new').length >= OPEN) return { error: 'Ten messages are already waiting. Let the team finish those first.' };
  const o = { id: Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex'), at: new Date().toISOString(), from, text, status: 'new', ...more }; await kv.writeJson(file(client, o.id), o);
  const gone = old.filter(x => x.status !== 'new' && x.status !== 'taken').slice(0, Math.max(0, old.length + 1 - KEEP)); if (gone.length) await kv.remove(gone.map(x => file(client, x.id))); return o;
}
async function mark(client, id, status, note) {
  const o = ID.test(id || '') && ['new', 'taken', 'done', 'dropped'].includes(status) && await kv.readJson(file(client, id)); if (!o) return { error: 'no such order' };
  Object.assign(o, { status, note: cut(note, 300), changed: new Date().toISOString() }); await kv.writeJson(file(client, id), o); return o;
}
const shown = async client => (await all(client)).filter(o => o.status !== 'draft' && o.status !== 'dropped').slice(-6).reverse().map(({ id, at, from, text, status, note }) => ({ id, at, from, text, status, note: note || '' }));
const waiting = async client => (await all(client)).filter(o => o.status === 'new').map(({ id, at, from, text }) => ({ id, at, from, text }));

/* a plain message to the bot could be anything, so it becomes an order only after one more tap */
async function offer(tg, client, m) {
  const o = await add(client, m.text, 'telegram', { status: 'draft', user: m.from.id, chat: m.chat.id }), chat_id = m.chat.id; if (o.error) { await tg('sendMessage', { chat_id, text: 'Abhi aur kaam nahi le sakte: 10 message pehle se line mein hain.' }); return; }
  await tg('sendMessage', { chat_id, text: `Team ko yeh kaam dun?\n\n"${cut(o.text, 700)}"`, reply_markup: { inline_keyboard: [[{ text: '✅ Haan, bhejo', callback_data: `od:${o.id}:y` }, { text: 'Nahi', callback_data: `od:${o.id}:n` }]] } });
}
async function tap(tg, client, q, from, chat) {
  const [act, id, yes] = String(q.data || '').split(':'); if (act !== 'od') return false; const say = text => tg('answerCallbackQuery', { callback_query_id: q.id, text });
  const o = client && ID.test(id) && await kv.readJson(file(client, id)); if (!o || o.status !== 'draft' || o.user !== from || o.chat !== chat) { await say('Yeh pehle hi ho chuka hai.'); return true; }
  await mark(client, id, yes === 'y' ? 'new' : 'dropped'); await say(yes === 'y' ? 'Team ko mil gaya.' : 'Theek hai, nahi bheja.');
  try { await tg('editMessageText', { chat_id: chat, message_id: q.message.message_id, text: yes === 'y' ? `✅ Team ko mil gaya:\n\n"${cut(o.text, 700)}"\n\nSubah 9 se raat 10 ke beech team har ghante dekhti hai.` : 'Theek hai, nahi bheja.' }); } catch { } return true;
}
module.exports = { add, mark, shown, waiting, offer, tap };
