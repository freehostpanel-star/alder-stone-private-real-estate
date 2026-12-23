// Telegram approval that runs on the online board, so no computer has to stay on.
// The bot token is typed by the owner on /telegram, stored encrypted, and never sent back to anyone. The engine sends a reviewed
// reel here and later asks what was decided. It checks the decision again itself (approval.py): this file can never post anything.
const crypto = require('crypto'), kv = require('./_store.js');
const sha = s => crypto.createHash('sha256').update(s).digest(), hex = s => sha(s).toString('hex');
const key = () => sha('telegram|' + process.env.BOARD_KEY), hookKey = c => crypto.createHmac('sha256', key()).update(c.enc).digest('hex');
const seal = t => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv), b = Buffer.concat([c.update(t, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), b]).toString('base64'); };
const open = s => { const b = Buffer.from(s, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); };
const CONFIG = 'telegram/config.json', ask = c => `telegram/ask-${c}.json`, part = (c, n) => `telegram/part-${c}-${n}`;
const SLUG = /^[a-z0-9][a-z0-9-]{0,40}$/, KEYS = t => ({ inline_keyboard: [[{ text: '✅ Approve', callback_data: 'ok:' + t }, { text: '✏️ Change', callback_data: 'ch:' + t }, { text: '❌ Reject', callback_data: 'no:' + t }]] });

async function call(token, method, data) {
  const form = data instanceof FormData; let d;
  try { d = await (await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', body: form ? data : JSON.stringify(data || {}), headers: form ? {} : { 'Content-Type': 'application/json' } })).json(); }
  catch { throw new Error('Telegram did not answer'); }                      // the address holds the token, so never repeat the error
  if (!d.ok) throw new Error('Telegram: ' + d.description); return d.result;
}
const config = () => kv.readJson(CONFIG), save = c => kv.writeJson(CONFIG, c);

/* the owner's page: actions come only from someone signed in with the board password */
async function setup(form, host) {
  let c = await config();
  if (form.action === 'token') {
    const token = String(form.token || '').trim(); if (!/^\d{6,14}:[\w-]{30,}$/.test(token)) return { error: 'That does not look like a bot token. Copy the whole line from BotFather.' };
    let me; try { me = await call(token, 'getMe'); } catch { return { error: 'Telegram does not know this token. Copy it again from BotFather.' }; }
    c = { enc: seal(token), bot: me.username, at: Date.now() };
    await call(token, 'setWebhook', { url: `https://${host}/api/telegram/hook`, secret_token: hookKey(c), allowed_updates: ['message', 'callback_query'], drop_pending_updates: true });
  }
  if (!c) return {};
  if (form.action === 'off') { try { await call(open(c.enc), 'deleteWebhook'); } catch {} await kv.remove([CONFIG]); return {}; }
  if (form.action === 'test' && c.owner) { await call(open(c.enc), 'sendMessage', { chat_id: c.owner.chat, text: 'Test message: Telegram juda hua hai.' }); return { c, note: 'Sent. Look in Telegram.' }; }
  if (!c.owner && ['token', 'link'].includes(form.action)) { const code = crypto.randomBytes(18).toString('base64url'); c.pair = { code: hex(code), until: Date.now() + 36e5 }; await save(c); return { c, link: `https://t.me/${c.bot}?start=${code}` }; }
  return { c };
}

/* taps and messages from Telegram */
async function hook(u, secret, same) {
  const c = await config(); if (!c || !same(secret || '', hookKey(c))) return false;
  const tg = (m, d) => call(open(c.enc), m, d), q = u.callback_query, m = u.message;
  if (m && m.chat.type === 'private' && /^\/start\b/.test(m.text || '')) {
    const code = m.text.split(' ')[1] || '';
    if (!c.owner && c.pair && Date.now() < c.pair.until && same(hex(code), c.pair.code)) {
      c.owner = { chat: m.chat.id, user: m.from.id, name: m.from.first_name || '' }; delete c.pair; await save(c);
      await tg('sendMessage', { chat_id: m.chat.id, text: 'Jud gaya! ✅\n\nJab bhi reel taiyaar hogi, video yahan aayega. Approve, Change ya Reject dabana. Aapke alawa koi aur approve nahi kar sakta.' });
    } else await tg('sendMessage', { chat_id: m.chat.id, text: c.owner && m.from.id === c.owner.user ? 'Aap pehle se jude hue ho.' : 'Yeh bot private hai. Dashboard ke Telegram page se naya link kholo.' });
    return true;
  }
  const from = q ? q.from.id : m && m.from && m.from.id, chat = q ? q.message && q.message.chat.id : m && m.chat.id;
  if (!c.owner || from !== c.owner.user || chat !== c.owner.chat) { if (q) await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Sirf owner approve kar sakta hai.', show_alert: true }); return true; }
  const asks = await kv.readAll('telegram/ask-');
  if (q) {
    const [act, token] = String(q.data || '').split(':'), a = asks.find(x => x.token === token), say = t => tg('answerCallbackQuery', { callback_query_id: q.id, text: t, show_alert: true });
    if (!a || a.status !== 'pending' || !['ok', 'no', 'ch'].includes(act)) { await say('Is reel par faisla ho chuka hai.'); return true; }
    if (act === 'ch') { const p = await tg('sendMessage', { chat_id: chat, text: `Kya badalna hai "${a.title}" mein? Is message ka reply karke likho.`, reply_markup: { force_reply: true } }); a.prompt = p.message_id; await kv.writeJson(ask(a.client), a); await tg('answerCallbackQuery', { callback_query_id: q.id }); return true; }
    await decide(tg, a, act === 'ok' ? 'approved' : 'rejected', from, '');
    await say(act === 'no' ? 'Reject ho gaya. Kuch post nahi hoga.' : a.live ? 'Approve ho gaya. Apne time par post hogi.' : 'Approve ho gaya. Test mode hai, isliye kuch post nahi hoga.'); return true;
  }
  const r = m && m.reply_to_message && m.reply_to_message.message_id, a = r && asks.find(x => x.message_id === r || x.prompt === r);
  if (a && m.text) {
    if (a.status !== 'pending') { await tg('sendMessage', { chat_id: chat, text: 'Is reel par faisla ho chuka hai.' }); return true; }
    await decide(tg, a, 'changes', from, m.text.slice(0, 1000)); await tg('sendMessage', { chat_id: chat, text: 'Likh liya. Badlaav ke baad naya version yahin aayega.' });
  } else if (m) await tg('sendMessage', { chat_id: chat, text: asks.some(x => x.status === 'pending') ? 'Badlaav ke liye video par reply karo, ya Change dabao.' : 'Abhi koi reel approval ke liye nahi hai.' });
  return true;
}

async function decide(tg, a, status, by, note) {
  Object.assign(a, { status, by: String(by), at: new Date().toISOString(), note }); await kv.writeJson(ask(a.client), a);
  try { await tg('editMessageReplyMarkup', { chat_id: a.chat, message_id: a.message_id }); } catch {}
  try { await show(a); } catch (e) { console.error('board:', e.message); }
}
/* the board shows the decision at once, also while the engine sleeps */
async function show(a) {
  const s = await kv.load(a.client); if (!s) return; const d = JSON.parse(s), r = d.run; if (!r || r.id !== a.run || r.steps.approval.status !== 'working') return;
  const text = { approved: 'approved', rejected: 'rejected', changes: 'changes asked: ' + a.note }[a.status], ok = a.status === 'approved';
  Object.assign(r.steps.approval, { status: ok ? 'done' : 'failed', note: text, ended: a.at }); r.current = null; r.next = ok ? 'publisher' : 'approval'; d.synced = a.at;
  r.events = [...r.events, { at: a.at, who: 'approval', text, status: ok ? 'done' : 'failed' }]; r.details.approval = { badge: { approved: 'Yes', rejected: 'No', changes: 'Change' }[a.status], good: ok };
  await kv.save(a.client, JSON.stringify(d), Date.now() + '-' + crypto.randomBytes(3).toString('hex'), true);
}

/* the engine: only with BOARD_KEY */
async function upload(client, n, bytes) { if (!SLUG.test(client) || !(n >= 0 && n < 14)) throw new Error('bad part'); await kv.writeBytes(part(client, n), bytes); }
async function send(d) {
  const c = await config(); if (!c || !c.owner) return { code: 409, error: 'Telegram is not connected yet' };
  if (!SLUG.test(d.client || '') || !/^[\w-]{12,40}$/.test(d.token || '') || !(d.parts > 0 && d.parts < 15)) return { code: 400, error: 'bad request' };
  const names = Array.from({ length: d.parts }, (_, n) => part(d.client, n)), video = Buffer.concat(await Promise.all(names.map(kv.readBytes)));
  if (hex(video) !== d.sha256) return { code: 400, error: 'the video did not arrive whole' };
  const f = new FormData(); f.set('chat_id', String(c.owner.chat)); f.set('caption', String(d.text).slice(0, 1020)); f.set('supports_streaming', 'true'); f.set('width', '1080'); f.set('height', '1920'); f.set('duration', String(Math.round(d.seconds || 0)));
  f.set('reply_markup', JSON.stringify(KEYS(d.token))); f.set('video', new Blob([video], { type: 'video/mp4' }), 'reel.mp4');
  const old = await kv.readJson(ask(d.client)), m = await call(open(c.enc), 'sendVideo', f);
  await kv.writeJson(ask(d.client), { client: d.client, run: d.run, token: d.token, digest: d.digest, title: String(d.title).slice(0, 80), live: !!d.live, status: 'pending', chat: c.owner.chat, message_id: m.message_id });
  if (old && old.status === 'pending') try { await call(open(c.enc), 'editMessageReplyMarkup', { chat_id: old.chat, message_id: old.message_id }); } catch {}
  await kv.remove(names); return { code: 200, message_id: m.message_id };
}
async function status(client) {
  const c = await config(), a = c && SLUG.test(client || '') ? await kv.readJson(ask(client)) : null;
  return { connected: !!(c && c.owner), bot: c && c.bot, approver: c && c.owner ? { user: String(c.owner.user), chat: String(c.owner.chat), name: c.owner.name } : null, decision: a && { run: a.run, token: a.token, status: a.status, by: a.by, note: a.note } };
}
module.exports = { setup, hook, upload, send, status, config };
