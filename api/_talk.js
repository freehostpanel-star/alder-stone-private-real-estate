// Short updates and questions in Telegram, for the one person who decides for a client. Questions come one at a time, with buttons;
// a typed message counts as the answer to the open question. Answers are only ever data for the agents (services/telegram_cloud.py answers).
const crypto = require('crypto'), kv = require('./_store.js');
const file = c => `telegram/talk-${c}.json`, cut = (s, n) => String(s || '').replace(/\r/g, '').trim().slice(0, n), quiet = { link_preview_options: { is_disabled: true } };
const load = async (client, to) => { const t = await kv.readJson(file(client)); return t && t.chat === to.chat && t.user === to.user ? t : { client, chat: to.chat, user: to.user, key: crypto.randomBytes(5).toString('hex'), qs: t ? t.qs.filter(q => q.answer) : [], open: null }; };
const save = t => kv.writeJson(file(t.client), t), words = (q, t) => { const left = t.qs.filter(x => !x.answer && !x.skip).length; return `${left > 1 ? `Sawaal, ${left} baaki\n\n` : 'Aakhri sawaal\n\n'}${q.text}${q.why ? '\n\n' + q.why : ''}`; };
const keys = (t, i) => ({ inline_keyboard: [...t.qs[i].options.map((o, n) => [{ text: o, callback_data: `q:${t.key}:${i}:${n}` }]), [{ text: '✍️ Khud likho', callback_data: `q:${t.key}:${i}:w` }, { text: 'Baad mein', callback_data: `q:${t.key}:${i}:s` }]] });

/* a live message is edited in place while the agents work, so the phone does not ring for every step */
async function note(tg, to, d) {
  const text = cut(d.text, 1500); if (!text) return { code: 400, error: 'nothing to say' };
  if (!d.live) { const m = await tg('sendMessage', { chat_id: to.chat, text, ...quiet }); return { code: 200, message_id: m.message_id }; }
  const t = await load(d.client, to), run = cut(d.run, 80), l = t.live;
  if (l && l.run === run) { if (l.text === text) return { code: 200, message_id: l.message_id }; try { await tg('editMessageText', { chat_id: to.chat, message_id: l.message_id, text, ...quiet }); l.text = text; await save(t); return { code: 200, message_id: l.message_id }; } catch { } }
  const m = await tg('sendMessage', { chat_id: to.chat, text, disable_notification: true, ...quiet }); t.live = { run, message_id: m.message_id, text }; await save(t); return { code: 200, message_id: m.message_id };
}

/* new questions join the list. One that already has an answer is not asked again */
async function ask(tg, to, d) {
  const list = (Array.isArray(d.questions) ? d.questions : []).slice(0, 8).map(q => ({ id: cut(q.id, 30), text: cut(q.text, 300), why: cut(q.why, 400), options: (Array.isArray(q.options) ? q.options : []).slice(0, 5).map(o => cut(o, 60)).filter(Boolean) })).filter(q => /^[a-z][a-z0-9_-]*$/.test(q.id) && q.text);
  if (!list.length) return { code: 400, error: 'no usable question' };
  const t = await load(d.client, to), done = new Map(t.qs.filter(q => q.answer).map(q => [q.id, q])), fresh = [...new Map(list.filter(q => !done.has(q.id)).map(q => [q.id, q])).values()];
  if (!fresh.length) return { code: 200, asked: 0 };
  if (t.open !== null) try { await tg('editMessageReplyMarkup', { chat_id: t.chat, message_id: t.message_id }); } catch { }
  Object.assign(t, { key: crypto.randomBytes(5).toString('hex'), qs: [...done.values(), ...fresh], open: null }); if (d.intro) await tg('sendMessage', { chat_id: to.chat, text: cut(d.intro, 900), ...quiet });
  await next(tg, t); return { code: 200, asked: fresh.length };
}
async function next(tg, t) {
  const i = t.qs.findIndex(q => !q.answer && !q.skip); delete t.prompt;
  if (i < 0) { t.open = null; await save(t); const n = t.qs.filter(q => q.answer).length; await tg('sendMessage', { chat_id: t.chat, text: n ? 'Shukriya, samajh gaye! 🙌\n\nAb agents aapke jawab ke hisaab se topic, script aur reel banayenge.\n\nKabhi badalna ho toh /sawaal likho.' : 'Theek hai, baad mein. Jab time ho tab /sawaal likho.' }); return; }
  const m = await tg('sendMessage', { chat_id: t.chat, text: words(t.qs[i], t), reply_markup: keys(t, i), ...quiet }); Object.assign(t, { open: i, message_id: m.message_id }); await save(t);
}
async function settle(tg, t, answer) {
  const q = t.qs[t.open], old = t.message_id; if (answer) Object.assign(q, { answer, at: new Date().toISOString() }); else q.skip = true; t.open = null; await save(t);
  try { await tg('editMessageText', { chat_id: t.chat, message_id: old, text: `${q.text}\n\n${answer ? '✅ ' + answer : 'Baad mein'}` }); } catch { } await next(tg, t);
}
const mine = async (from, chat) => (await kv.readAll('telegram/talk-')).filter(t => t.user === from && t.chat === chat);

/* a tap on an answer: true when it was ours */
async function tap(tg, q, from, chat) {
  const [act, key, i, o] = String(q.data || '').split(':'); if (act !== 'q') return false;
  const t = (await mine(from, chat)).find(x => x.key === key), say = text => tg('answerCallbackQuery', { callback_query_id: q.id, ...(text ? { text } : {}) });
  if (!t || t.open !== +i) { await say('Iska jawab mil chuka hai.'); return true; }
  if (o === 'w') { const p = await tg('sendMessage', { chat_id: chat, text: `${t.qs[i].text}\n\nApna jawab likho.`, reply_markup: { force_reply: true } }); t.prompt = p.message_id; await save(t); await say(); return true; }
  const answer = o === 's' ? null : t.qs[i].options[+o]; if (answer === undefined) { await say(); return true; } await say(); await settle(tg, t, answer); return true;
}
async function typed(tg, m) {
  const text = cut(m.text, 600), all = await mine(m.from.id, m.chat.id); if (!text) return false;
  if (/^\/sawaal\b/i.test(text)) { const t = all.find(x => x.qs.length); if (!t) return false; for (const q of t.qs) { delete q.answer; delete q.skip; } t.key = crypto.randomBytes(5).toString('hex'); await next(tg, t); return true; }
  const r = m.reply_to_message && m.reply_to_message.message_id, t = text[0] !== '/' && all.find(x => x.open !== null && (!r || r === x.message_id || r === x.prompt)); if (!t) return false; await settle(tg, t, text); return true;
}
async function answers(client) { const t = await kv.readJson(file(client)); return { open: !!t && t.open !== null, answers: t ? t.qs.filter(q => q.answer).map(({ id, text, answer, at }) => ({ id, question: text, answer, at })) : [], waiting: t ? t.qs.filter(q => !q.answer).map(q => q.id) : [] }; }
module.exports = { note, ask, tap, typed, answers, file };
