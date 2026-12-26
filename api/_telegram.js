// Telegram approval that runs on the online board, so no computer has to stay on.
// The bot token is typed by the owner on /telegram, stored encrypted, and never sent back to anyone. The engine sends a reviewed
// reel here and later asks what was decided. An onboarded client has their own approver: the owner looks first, then the client decides.
// The engine checks the decision again itself (approval.py). When posting is on, the last yes also starts _post.js, which has its own locks.
const crypto = require('crypto'), kv = require('./_store.js'), talk = require('./_talk.js'), post = require('./_post.js'), inbox = require('./_inbox.js'), gift = require('./_gift.js'), orders = require('./_orders.js'), { waitUntil } = require('@vercel/functions');
const { hex, vault } = require('./_vault.js'), V = vault('telegram'), { seal, open } = V, hookKey = c => V.sign(c.enc);
const CONFIG = 'telegram/config.json', ask = c => `telegram/ask-${c}.json`, askOf = a => a.slot ? `telegram/ask-${a.client}~${a.slot}.json` : ask(a.client), whoFile = c => `telegram/who-${c}.json`, pairFile = c => `telegram/pair-${c}.json`, who = c => kv.readJson(whoFile(c)), part = (c, n) => `telegram/part-${c}-${n}`;
const clock = t => new Date(t).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }), later = a => !!(a.post_at && Date.parse(a.post_at) > Date.now());
const SLUG = /^[a-z0-9][a-z0-9-]{0,40}$/, KEYS = (t, live, at) => live && at ? { inline_keyboard: [[{ text: `✅ Approve, post ${clock(at)}`, callback_data: 'ok:' + t }], [{ text: '⚡ Abhi post karo', callback_data: 'nw:' + t }], [{ text: '✏️ Change', callback_data: 'ch:' + t }, { text: '❌ Reject', callback_data: 'no:' + t }]] } : ({ inline_keyboard: [[{ text: live ? '✅ Post karo' : '✅ Approve', callback_data: 'ok:' + t }, { text: '✏️ Change', callback_data: 'ch:' + t }, { text: '❌ Reject', callback_data: 'no:' + t }]] });

async function call(token, method, data) {
  const form = data instanceof FormData; let d;
  try { d = await (await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', body: form ? data : JSON.stringify(data || {}), headers: form ? {} : { 'Content-Type': 'application/json' } })).json(); }
  catch { throw new Error('Telegram did not answer'); }                      // the address holds the token, so never repeat the error
  if (!d.ok) throw new Error('Telegram: ' + d.description); return d.result;
}
const config = () => kv.readJson(CONFIG), save = c => kv.writeJson(CONFIG, c);

const forgetClients = async () => { const n = [...await kv.names('telegram/who-'), ...await kv.names('telegram/pair-')]; if (n.length) await kv.remove(n); };   // they joined the old bot

/* the owner's page: actions come only from someone signed in with the board password */
async function setup(form, host) {
  let c = await config();
  if (form.action === 'token') {
    const token = String(form.token || '').trim(); if (!/^\d{6,14}:[\w-]{30,}$/.test(token)) return { error: 'That does not look like a bot token. Copy the whole line from BotFather.' };
    let me; try { me = await call(token, 'getMe'); } catch { return { error: 'Telegram does not know this token. Copy it again from BotFather.' }; }
    if (c && c.bot !== me.username) await forgetClients(); c = { enc: seal(token), bot: me.username, at: Date.now() };
    await call(token, 'setWebhook', { url: `https://${host}/api/telegram/hook`, secret_token: hookKey(c), allowed_updates: ['message', 'callback_query'], drop_pending_updates: true });
  }
  if (!c) return {};
  if (form.action === 'off') { try { await call(open(c.enc), 'deleteWebhook'); } catch {} await kv.remove([CONFIG]); await forgetClients(); return {}; }
  if (form.action === 'test' && c.owner) { await call(open(c.enc), 'sendMessage', { chat_id: c.owner.chat, text: 'Test message: Telegram juda hua hai.' }); return { c, note: 'Sent. Look in Telegram.' }; }
  if (!c.owner && ['token', 'link'].includes(form.action)) { const code = crypto.randomBytes(18).toString('base64url'); c.pair = { code: hex(code), until: Date.now() + 36e5 }; await save(c); return { c, link: `https://t.me/${c.bot}?start=${code}` }; }
  return { c };
}

/* an onboarded client joins the same bot with their own one-time link */
async function invite(client, name) {
  const c = await config(); if (!c || !c.owner) return null; const code = crypto.randomBytes(18).toString('base64url');
  await kv.writeJson(pairFile(client), { client, name, code: hex(code), until: Date.now() + 36e5 }); return `https://t.me/${c.bot}?start=${code}`;
}
async function tell(text) { const c = await config(); if (c && c.owner) await call(open(c.enc), 'sendMessage', { chat_id: c.owner.chat, text }); }

/* our own page: the first board that is not a client's */
async function ours() { const theirs = await kv.names('clients/'); return Object.keys(await kv.versions()).sort().find(x => !theirs.includes(`clients/${x}.json`)) || null; }
/* taps and messages from Telegram */
async function hook(u, secret, same) {
  const c = await config(); if (!c || !same(secret || '', hookKey(c))) return false;
  const tg = (m, d) => call(open(c.enc), m, d), q = u.callback_query, m = u.message;
  if (m && m.chat.type === 'private' && /^\/start\b/.test(m.text || '')) {
    const code = m.text.split(' ')[1] || '';
    if (!c.owner && c.pair && Date.now() < c.pair.until && same(hex(code), c.pair.code)) {
      c.owner = { chat: m.chat.id, user: m.from.id, name: m.from.first_name || '' }; delete c.pair; await save(c);
      await tg('sendMessage', { chat_id: m.chat.id, text: 'Jud gaya! ✅\n\nJab bhi reel taiyaar hogi, video yahan aayega. Approve, Change ya Reject dabana. Aapke alawa koi aur approve nahi kar sakta.' });
      return true;
    }
    const p = code && c.owner && (await kv.readAll('telegram/pair-')).find(x => Date.now() < x.until && same(hex(code), x.code));
    if (p) {
      await kv.remove([pairFile(p.client)]); await kv.writeJson(whoFile(p.client), { client: p.client, chat: m.chat.id, user: m.from.id, name: m.from.first_name || '' });
      await tg('sendMessage', { chat_id: m.chat.id, text: `Jud gaya! ✅\n\n${p.name} ki har reel pehle yahan aayegi. Aapke Approve dabane ke baad hi aage badhegi.` });
    } else await tg('sendMessage', { chat_id: m.chat.id, text: c.owner && [c.owner, ...await kv.readAll('telegram/who-')].some(p => p.user === m.from.id) ? 'Aap pehle se jude hue ho.' : 'Yeh bot private hai. Dashboard ke Telegram page se naya link kholo.' });
    return true;
  }
  const from = q ? q.from.id : m && m.from && m.from.id, chat = q ? q.message && q.message.chat.id : m && m.chat.id;
  const mine = p => p && p.user === from && p.chat === chat, people = c.owner ? [c.owner, ...await kv.readAll('telegram/who-')] : [], boss = mine(c.owner);
  if (!people.some(mine)) { if (q) await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Sirf owner approve kar sakta hai.', show_alert: true }); return true; }
  if (q && (await talk.tap(tg, q, from, chat) || await inbox.tap(tg, q, from, chat) || await gift.tap(tg, q, from, chat) || boss && await orders.tap(tg, await ours(), q, from, chat))) return true;
  const asks = (await kv.readAll('telegram/ask-')).filter(a => (a.user || c.owner.user) === from);
  if (q) {
    const [act, token] = String(q.data || '').split(':'), a = asks.find(x => x.token === token && (x.message_id === q.message.message_id || ['po', 'ca'].includes(act) && x.again === q.message.message_id || ['nw', 'st'].includes(act) && x.plan === q.message.message_id)), say = t => tg('answerCallbackQuery', { callback_query_id: q.id, text: t, show_alert: true });
    if (act === 'po' && a && a.status === 'approved' && a.live) { await say('Dobara koshish kar rahe hain. Link yahin aayega.'); waitUntil(publish(tg, a)); return true; }
    if (act === 'ca' && a) {                                       // it waits for Instagram's limit, and the owner does not want it any more
      if (a.status !== 'approved' || !await post.stop(a.client, a.digest)) { await say('Abhi koshish chal rahi hai, ya kaam ho chuka hai. 5 minute baad dekho.'); return true; }
      Object.assign(a, { status: 'rejected', by: String(from), at: new Date().toISOString(), note: 'stopped while waiting for the limit' }); await kv.writeJson(askOf(a), a);
      try { await tg('editMessageReplyMarkup', { chat_id: chat, message_id: a.again }); } catch {} await say('Rok di. Yeh reel post nahi hogi.'); try { await planned(a, 'stopped by the owner', 'failed'); } catch (e) { console.error('board:', e.message); } return true;
    }
    if (a && a.plan === q.message.message_id && ['nw', 'st'].includes(act)) {      // approved for later: post it now after all, or stop it
      if (a.status !== 'approved' || !a.live || !later(a) || await post.ledger(a.client, a.digest)) { await say('Ab der ho gayi. Is reel par kaam ho chuka hai.'); return true; }
      const now = act === 'nw'; if (now) a.post_at = null; else Object.assign(a, { status: 'rejected', by: String(from), at: new Date().toISOString(), note: 'stopped before the posting time' }); await kv.writeJson(askOf(a), a);
      try { await tg('editMessageReplyMarkup', { chat_id: chat, message_id: a.plan }); } catch {}
      await say(now ? 'Post ho rahi hai. 2-3 minute mein link yahin aayega.' : 'Rok di. Yeh reel post nahi hogi.'); if (now) waitUntil(publish(tg, a)); else { await post.free(a.client, a.digest); try { await planned(a, 'stopped by the owner', 'failed'); } catch (e) { console.error('board:', e.message); } } return true;
    }
    if (!a || a.status !== 'pending' || !['ok', 'no', 'ch', ...(a.live && a.post_at ? ['nw'] : [])].includes(act)) { await say('Is reel par faisla ho chuka hai.'); return true; }
    if (act === 'ch') { const p = await tg('sendMessage', { chat_id: chat, text: `Kya badalna hai "${a.title}" mein? Is message ka reply karke likho.`, reply_markup: { force_reply: true } }); a.prompt = p.message_id; await kv.writeJson(askOf(a), a); await tg('answerCallbackQuery', { callback_query_id: q.id }); return true; }
    if (act === 'nw' && a.stage !== 'owner') a.post_at = null;
    if (['ok', 'nw'].includes(act) && a.stage === 'owner') { const ok = await forward(tg, a); await say(ok ? 'Client ko bhej di. Ab uske jawab ka wait hai.' : 'Client ne Telegram abhi nahi joda. Usse link kholne ko bolo.'); return true; }
    await decide(tg, a, act === 'no' ? 'rejected' : 'approved', from, '');
    await say(act === 'no' ? 'Reject ho gaya. Kuch post nahi hoga.' : a.live && later(a) ? `Approve ho gaya. ${clock(a.post_at)} par apne aap post hogi.` : a.live ? 'Post ho rahi hai. 2-3 minute mein link yahin aayega.' : 'Approve ho gaya. Test mode hai, isliye kuch post nahi hoga.'); return true;
  }
  const wants = m && /^\s*(haan|ha|ok|okay|yes)?[\s,]*(ab |isko |ise |reel )*(post|publish|upload)( it| now| karo| kar do| kardo| kar doh| krdo)?[\s.!]*$/i.test(m.text || ''), open1 = wants && asks.filter(x => x.status === 'pending');
  if (open1 && open1.length) { await tg('sendMessage', { chat_id: chat, text: `"${open1[0].title}" ke video ke neeche ${open1[0].live && !open1[0].post_at ? '✅ Post karo' : '✅ Approve'} dabao. Galti se post na ho jaye, isliye sirf button se jaati hai.`, reply_parameters: { message_id: open1[0].message_id, allow_sending_without_reply: true } }); return true; }
  if (m && m.text && await inbox.typed(tg, m)) return true;
  const r = m && m.reply_to_message && m.reply_to_message.message_id, a = r && asks.find(x => x.message_id === r || x.prompt === r);
  if (a && m.text) {
    if (a.status !== 'pending') { await tg('sendMessage', { chat_id: chat, text: 'Is reel par faisla ho chuka hai.' }); return true; }
    await decide(tg, a, 'changes', from, m.text.slice(0, 1000)); await tg('sendMessage', { chat_id: chat, text: 'Likh liya. Badlaav ke baad naya version yahin aayega.' });
  } else if (m && m.text && await talk.typed(tg, m)) return true;
  else if (m && boss && m.text && m.text[0] !== '/' && await ours()) await orders.offer(tg, await ours(), m);          // the owner tells the team something
  else if (m) await tg('sendMessage', { chat_id: chat, text: asks.some(x => x.status === 'pending') ? 'Badlaav ke liye video par reply karo, ya Change dabao.' : 'Abhi koi reel approval ke liye nahi hai.' });
  return true;
}

/* the owner said yes: the same video goes to the client, whose answer is the real decision */
async function forward(tg, a) {
  const w = await who(a.client); if (!w) return false; const old = { chat_id: a.chat, message_id: a.message_id };
  const m = await tg('sendVideo', { chat_id: w.chat, video: a.video, caption: a.text, supports_streaming: true, reply_markup: KEYS(a.token, a.live, a.post_at) });
  Object.assign(a, { stage: 'client', user: w.user, chat: w.chat, message_id: m.message_id }); delete a.prompt; await kv.writeJson(askOf(a), a);
  try { await tg('editMessageReplyMarkup', old); } catch {}
  try { await show(a); } catch (e) { console.error('board:', e.message); } return true;
}
async function decide(tg, a, status, by, note) {
  Object.assign(a, { status, by: String(by), at: new Date().toISOString(), note }); await kv.writeJson(askOf(a), a);
  try { await tg('editMessageReplyMarkup', { chat_id: a.chat, message_id: a.message_id }); } catch {}
  if (a.stage === 'client') try { await tell(`${a.client}: client ka jawab "${{ approved: 'Approve', rejected: 'Reject', changes: 'Change' }[status]}"${note ? '\n\n' + note : ''}`); } catch {}
  try { await show(a); } catch (e) { console.error('board:', e.message); }
  if (status === 'approved' && a.live && later(a)) {
    const p = await tg('sendMessage', { chat_id: a.chat, text: `⏰ "${a.title}" approve ho gayi.\n\n${clock(a.post_at)} (India) par apne aap post hogi. Link yahin aayega.`, reply_markup: { inline_keyboard: [[{ text: '⚡ Abhi post karo', callback_data: 'nw:' + a.token }, { text: '🛑 Mat post karo', callback_data: 'st:' + a.token }]] } });
    a.plan = p.message_id; await kv.writeJson(askOf(a), a); try { await planned(a, 'posts on ' + clock(a.post_at)); } catch (e) { console.error('board:', e.message); }
  } else if (status === 'approved' && a.live) waitUntil(publish(tg, a)); else if (status !== 'approved') await post.free(a.client, a.digest);
}
/* the last yes with posting switched on: the reel goes to Instagram and the link comes back here */
async function publish(tg, a, quiet) {
  let r; try { r = await post.go(a.client, a, await decider(a.client)); } catch (e) { r = { status: 'failed', why: e.message }; } if (r.busy || r.status === 'waiting') return r;
  if (a.plan) try { await tg('editMessageReplyMarkup', { chat_id: a.chat, message_id: a.plan }); } catch {}
  const again = { inline_keyboard: [[{ text: '🔁 Dobara koshish', callback_data: 'po:' + a.token }]] }, to = text => ({ chat_id: a.chat, text });
  const until = post.waits(r) && clock(new Date(r.limited + LATE).toISOString());
  if (until && quiet && a.again) { try { await posted(a, r); } catch (e) { console.error('board:', e.message); } return r; }          // said once already
  const m = until ? await tg('sendMessage', { ...to(`"${a.title}" abhi post nahi hui. Instagram ki ghante wali limit bhari hui hai.\n\nHar ghante khud dobara koshish hogi, ${until} tak. Aapko kuch nahi karna.\n\nKhud post mat karna, warna reel do baar jaayegi. Kar chuke ho, ya ab nahi karni, toh 🛑 dabao.`), reply_markup: { inline_keyboard: [[...again.inline_keyboard[0], { text: '🛑 Mat post karo', callback_data: 'ca:' + a.token }]] } }) : r.status === 'published' ? await tg('sendMessage', to(`Post ho gayi! 🎉\n\n${r.permalink || 'Link nahi mila, par reel aapke page par hai.'}\n\n48 ghante baad batayenge kaisi chali.`)) : await tg('sendMessage', { ...to(`Post nahi hui.\n\n${r.why || 'Kuch atak gaya.'}`), ...(r.status === 'failed' ? { reply_markup: again } : {}) });
  if (r.status === 'failed') { a.again = m.message_id; if (!until) a.told = true; await kv.writeJson(askOf(a), a); }
  if (a.stage === 'client' && r.status === 'published') try { await tell(`${a.client}: reel post ho gayi. ${r.permalink || ''}`); } catch { }
  try { await posted(a, r); } catch (e) { console.error('board:', e.message); } return r;
}
const LATE = 3 * 36e5;
/* reels approved for a later time whose time has come. Safe to call often and by two at once: go() lets only one through, and a failed try waits for a tap */
async function due() {
  const c = await config(), out = []; if (!c || !c.owner) return out; const tg = (m, d) => call(open(c.enc), m, d);
  for (const a of await kv.readAll('telegram/ask-')) {
    if (a.status !== 'approved' || !a.live) continue; const L = await post.ledger(a.client, a.digest);
    if (post.retry(L)) { const r = await publish(tg, a, true); out.push({ client: a.client, run: a.run, status: r.busy ? 'busy' : post.waits(r) ? 'limit is full, tries again' : r.status, permalink: r.permalink || null }); continue; }
    if (L && L.status === 'failed' && L.limited && !post.waits(L) && !a.told) {      // three hours are over: now a tap is needed
      const old = a.again, m = await tg('sendMessage', { chat_id: a.chat, text: `"${a.title}" 3 ghante mein bhi post nahi ho payi, Instagram ki limit bhari rahi.\n\nAb khud koshish band hai. Jab post karni ho tab button dabao.`, reply_markup: { inline_keyboard: [[{ text: '🔁 Dobara koshish', callback_data: 'po:' + a.token }]] } });
      Object.assign(a, { told: true, again: m.message_id }); await kv.writeJson(askOf(a), a); try { await tg('editMessageReplyMarkup', { chat_id: a.chat, message_id: old }); } catch {} out.push({ client: a.client, run: a.run, status: 'gave up, limit stayed full', permalink: null }); continue;
    }
    if (!a.post_at || later(a)) continue; if (L && !['working', 'publishing'].includes(L.status)) continue;
    if (!L && Date.now() - Date.parse(a.post_at) > LATE) {      // the board was down at that hour: an old yes must not post out of the blue, so ask
      if (a.missed) continue; a.missed = true; await kv.writeJson(askOf(a), a);
      const m = await tg('sendMessage', { chat_id: a.chat, text: `"${a.title}" ${clock(a.post_at)} par post nahi ho payi.\n\nAb post karni ho toh button dabao. Aap khud post kar chuke ho toh kuch mat dabana.`, reply_markup: { inline_keyboard: [[{ text: '⚡ Ab post karo', callback_data: 'po:' + a.token }]] } });
      a.again = m.message_id; await kv.writeJson(askOf(a), a); out.push({ client: a.client, run: a.run, status: 'missed', permalink: null }); continue;
    }
    const r = await publish(tg, a); out.push({ client: a.client, run: a.run, status: r.busy ? 'busy' : r.status, permalink: r.permalink || null });
  } return out;
}
async function planned(a, text, status) {
  const s = await kv.load(a.client); if (!s) return; const d = JSON.parse(s), run = d.run, at = new Date().toISOString(); if (!run || run.id !== a.run) return;
  Object.assign(run.steps.publisher, { note: text, ...(status ? { status, ended: at } : {}) }); d.synced = at; run.events = [...run.events, { at, who: 'publisher', text, status: status || 'working' }]; await kv.save(a.client, JSON.stringify(d), Date.now() + '-' + crypto.randomBytes(3).toString('hex'), true);
}
async function decider(client) { const c = await config(); return !c || !c.owner ? null : await kv.readJson(`clients/${client}.json`) ? who(client) : c.owner; }
async function posted(a, r) {
  const s = await kv.load(a.client); if (!s) return; const d = JSON.parse(s), run = d.run, at = new Date().toISOString(), ok = r.status === 'published'; if (!run || run.id !== a.run) return;
  Object.assign(run.steps.publisher, { status: ok ? 'done' : 'failed', note: ok ? r.permalink || 'posted' : r.why, ended: at }); run.current = null; run.next = ok ? 'analyst' : 'publisher'; run.details.publisher = { badge: ok ? 'Live' : 'Not posted', good: ok, link: r.permalink || null }; d.synced = at;
  run.events = [...run.events, { at, who: 'publisher', text: ok ? 'posted to Instagram' : r.why, status: ok ? 'done' : 'failed' }]; await kv.save(a.client, JSON.stringify(d), Date.now() + '-' + crypto.randomBytes(3).toString('hex'), true);
}
/* the board shows the decision at once, also while the engine sleeps */
async function show(a) {
  const s = await kv.load(a.client); if (!s) return; const d = JSON.parse(s), r = d.run; if (!r || r.id !== a.run || r.steps.approval.status !== 'working') return;
  if (a.status === 'pending') { r.steps.approval.note = 'waiting for the client'; d.synced = new Date().toISOString(); r.events = [...r.events, { at: d.synced, who: 'approval', text: 'you said yes, sent to the client', status: 'working' }]; await kv.save(a.client, JSON.stringify(d), Date.now() + '-' + crypto.randomBytes(3).toString('hex'), true); return; }
  const text = { approved: 'approved', rejected: 'rejected', changes: 'asked for a change' }[a.status], ok = a.status === 'approved';
  Object.assign(r.steps.approval, { status: ok ? 'done' : 'failed', note: text, ended: a.at }); r.current = null; r.next = ok ? 'publisher' : 'approval'; d.synced = a.at;
  r.events = [...r.events, { at: a.at, who: 'approval', text, status: ok ? 'done' : 'failed' }]; r.details.approval = { badge: { approved: 'Yes', rejected: 'No', changes: 'Change' }[a.status], good: ok };
  await kv.save(a.client, JSON.stringify(d), Date.now() + '-' + crypto.randomBytes(3).toString('hex'), true);
}

/* the engine: only with BOARD_KEY */
async function upload(client, n, bytes) { if (!SLUG.test(client) || !(n >= 0 && n < 14)) throw new Error('bad part'); await kv.writeBytes(part(client, n), bytes); }
async function send(d) {
  const c = await config(); if (!c || !c.owner) return { code: 409, error: 'Telegram is not connected yet' };
  if (!SLUG.test(d.client || '') || !/^[\w-]{12,40}$/.test(d.token || '') || !(d.parts > 0 && d.parts < 15)) return { code: 400, error: 'bad request' };
  const at = d.live && d.post_at ? Date.parse(d.post_at) : null; if (at !== null && !(at > Date.now() && at < Date.now() + 7 * 864e5)) return { code: 400, error: 'the posting time must be in the next 7 days' };
  const theirs = !!await kv.readJson(`clients/${d.client}.json`); if (theirs && !await who(d.client)) return { code: 409, error: 'this client has not connected Telegram yet' };
  const words = String(d.text).slice(0, 960), names = Array.from({ length: d.parts }, (_, n) => part(d.client, n)), video = Buffer.concat(await Promise.all(names.map(kv.readBytes)));
  if (hex(video) !== d.sha256) return { code: 400, error: 'the video did not arrive whole' };
  if (d.live && post.digest(video, String(d.caption || '')) !== d.digest) return { code: 400, error: 'the caption does not belong to this video' };
  const f = new FormData(); f.set('chat_id', String(c.owner.chat)); f.set('caption', (theirs ? 'PEHLE AAP DEKHO. Approve karoge toh client ko jayegi.\n\n' : '') + words); f.set('supports_streaming', 'true'); f.set('width', '1080'); f.set('height', '1920'); f.set('duration', String(Math.round(d.seconds || 0)));
  f.set('reply_markup', JSON.stringify(KEYS(d.token, d.live && !theirs, at))); f.set('video', new Blob([video], { type: 'video/mp4' }), 'reel.mp4');
  const old = await kv.readJson(ask(d.client)), beside = !!d.beside && !!old && old.run !== d.run && await open2(old);
  if (beside === 'busy') return { code: 409, error: `${old.run} is being posted right now. Try again in 15 minutes` };
  if (d.live) await post.hold(d.client, d.digest, video);
  if (beside) await kv.writeJson(askOf({ ...old, slot: slotOf(old) }), { ...old, slot: slotOf(old) }); else if (old && old.digest && old.digest !== d.digest) await post.free(d.client, old.digest);
  const m = await call(open(c.enc), 'sendVideo', f);
  await kv.writeJson(ask(d.client), { client: d.client, run: d.run, token: d.token, digest: d.digest, title: String(d.title).slice(0, 80), live: !!d.live, ...(d.live ? { caption: String(d.caption) } : {}), ...(at ? { post_at: new Date(at).toISOString() } : {}), status: 'pending', chat: c.owner.chat, user: c.owner.user, message_id: m.message_id, ...(theirs ? { stage: 'owner', video: m.video && m.video.file_id, text: words } : {}) });
  if (old && !beside && old.status === 'pending') try { await call(open(c.enc), 'editMessageReplyMarkup', { chat_id: old.chat, message_id: old.message_id }); } catch {}
  await kv.remove(names); return { code: 200, message_id: m.message_id };
}
/* a second reel may be sent while the first still waits for its answer or its hour: the first then moves to its own file and keeps its buttons */
const slotOf = a => hex(a.token).slice(0, 16);
async function open2(a) {
  if (a.status === 'pending') return true; if (a.status !== 'approved' || !a.live) return false; const L = await post.ledger(a.client, a.digest);
  if (L && !post.waits(L)) return ['working', 'publishing'].includes(L.status) ? 'busy' : false; return L || Date.parse(a.post_at || 0) - Date.now() < 10 * 6e4 ? 'busy' : true;
}
/* an unfinished video, only to look at: no buttons, and the reel that waits or is approved is not touched */
async function draft(client, text, video) {
  const c = await config(); if (!c || !c.owner) return { code: 409, error: 'Telegram is not connected yet' }; if (!SLUG.test(client || '') || !video.length) return { code: 400, error: 'bad request' };
  const f = new FormData(); f.set('chat_id', String(c.owner.chat)); f.set('caption', ('DRAFT, sirf dekhne ke liye. Isse kuch post nahi hoga.\n\n' + String(text || '')).slice(0, 960)); f.set('supports_streaming', 'true'); f.set('width', '720'); f.set('height', '1280'); f.set('video', new Blob([video], { type: 'video/mp4' }), 'draft.mp4');
  return { code: 200, message_id: (await call(open(c.enc), 'sendVideo', f)).message_id };
}
/* updates and questions go to the person who decides for this client: their own approver, or us for our own page */
async function speak(what, d) {
  const c = await config(); if (!c || !c.owner) return { code: 409, error: 'Telegram is not connected yet' }; if (!SLUG.test(d.client || '')) return { code: 400, error: 'bad request' };
  const to = await kv.readJson(`clients/${d.client}.json`) ? await who(d.client) : c.owner; if (!to) return { code: 409, error: 'this client has not connected Telegram yet' };
  return talk[what]((m, x) => call(open(c.enc), m, x), to, d);
}
async function mail(what, d) {
  const to = await decider(d.client), c = await config(); return to ? (['propose', 'off'].includes(what) ? gift : inbox)[what]((m, x) => call(open(c.enc), m, x), to, d) : { code: 409, error: 'Telegram is not connected yet' };
}
async function status(client, run) {
  const ok = SLUG.test(client || ''), every = ok ? (await kv.readAll('telegram/ask-' + client)).filter(x => x.client === client) : [], [c, a, w, theirs] = await Promise.all([config(), ok ? run ? every.find(x => x.run === run) || null : kv.readJson(ask(client)) : null, ok ? who(client) : null, ok ? kv.readJson(`clients/${client}.json`) : null]);
  const person = p => p ? { user: String(p.user), chat: String(p.chat), name: p.name } : null, owner = c && c.owner, final = theirs ? w : owner;
  return { connected: !!(owner && final), bot: c && c.bot, approver: owner ? person(final) : null, owner: person(owner), runs: every.map(x => x.run), decision: c && a ? { run: a.run, token: a.token, status: a.status, stage: a.stage || null, by: a.by, note: a.note, post_at: a.post_at || null, post: a.status === 'approved' && a.live ? await post.ledger(client, a.digest) : null } : null };
}
module.exports = { due, setup, hook, upload, send, draft, speak, mail, part, answers: c => SLUG.test(c || '') ? talk.answers(c) : null, status, config, invite, tell, who };
