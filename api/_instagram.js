// "Connect Instagram" with Meta's Unified Login (Facebook Login for Business). The person signs in on Meta's own page, with Instagram
// or Facebook; we only get a permission token, stored sealed. reader() can only look.
// writer() can post and answer: it is used in two places only, _post.js after an approval and _inbox.js after a tap on one answer.
// Docs: developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started
const crypto = require('crypto'), kv = require('./_store.js'), { hex, vault } = require('./_vault.js'), V = vault('instagram');
const APP = 'instagram/app.json', acct = c => `instagram/acct-${c}.json`, back = host => `https://${host}/instagram/callback`, G = 'https://graph.facebook.com/v27.0/', PUBLISH = 'instagram_content_publish';
const app = () => kv.readJson(APP), proof = (token, secret) => crypto.createHmac('sha256', secret).update(token).digest('hex');

/* Meta says no because the hour is full: nothing happened there, a later try is fine */
const LIMIT = /request limit|rate limit|too many (calls|actions)/i;
/* how full Meta's hour is, in percent: it says so with every answer */
let use = { pct: 0, at: 0 }; const load = () => Date.now() - use.at < 6e5 ? use.pct : 0, note = async r => { if (kv.tally) await kv.tally('instagram'); try { const n = JSON.parse(r.headers.get('x-app-usage')).call_count; if (n >= 0) use = { pct: n, at: Date.now() }; } catch { } return r; };
async function ask(path, q, token) {
  let d; try { d = await (await note(await fetch(G + path + '?' + new URLSearchParams(q), token ? { headers: { Authorization: 'Bearer ' + token } } : {}))).json(); } catch { throw new Error('Meta did not answer'); }   // the address can hold a key: never repeat it
  if (d.error) throw new Error('Meta: ' + String(d.error.message || 'unknown problem').slice(0, 200)); return d;
}
/* the owner pastes the Login URL from Meta: it holds the app ID and the configuration ID. Only the app secret is a secret. */
async function saveApp(link, secret) {
  let u; try { u = new URL(String(link || '').trim()); } catch { return 'Copy the whole Login URL from Meta. It starts with https://www.facebook.com/'; }
  const id = u.searchParams.get('client_id') || '', config = u.searchParams.get('config_id') || ''; secret = String(secret || '').trim();
  if (!/(^|\.)facebook\.com$/.test(u.hostname) || !/^\d{8,20}$/.test(id) || !/^\d{8,20}$/.test(config)) return 'This is not the Login URL. In Meta press Copy next to Login URL.';
  if (!/^[0-9a-f]{32}$/i.test(secret)) return 'The app secret has 32 letters and numbers. Press Show in Meta, then copy it again.';
  try { await ask('oauth/access_token', { client_id: id, client_secret: secret, grant_type: 'client_credentials' }); } catch (e) { return 'Meta does not accept this secret for this app. Copy it from App settings, Basic. (' + e.message + ')'; }
  await kv.writeJson(APP, { id, config, enc: V.seal(secret), at: Date.now() }); return null;
}
/* the state proves that the link was made here, for this client, in the last 30 minutes */
function start(a, client, host) {
  const s = [client, Date.now() + 18e5, crypto.randomBytes(9).toString('base64url')].join('.');
  return 'https://www.facebook.com/dialog/oauth?' + new URLSearchParams({ client_id: a.id, config_id: a.config, redirect_uri: back(host), response_type: 'code', prompt: 'login', state: s + '.' + V.sign('state|' + s) });
}
function whose(state, same) { const p = String(state || '').split('.'); return p.length === 4 && same(p[3], V.sign('state|' + p.slice(0, 3).join('.'))) && +p[1] > Date.now() ? p[0] : null; }
const plain = h => String(h || '').trim().toLowerCase().replace(/^.*instagram\.com\//, '').replace(/^@/, '').replace(/[/?\s].*$/, '');
async function finish(client, code, host, handle) {
  const a = await app(), secret = V.open(a.enc), t = (await ask('oauth/access_token', { client_id: a.id, client_secret: secret, redirect_uri: back(host), code })).access_token, me = (path, q = {}) => ask(path, { ...q, appsecret_proof: proof(t, secret) }, t);
  const [info, who, list] = await Promise.all([ask('debug_token', { input_token: t }, `${a.id}|${secret}`), me('me', { fields: 'client_business_id' }), me('me/assigned_instagram_accounts', { fields: 'id,username' })]);
  const d = info.data || {}, all = list.data || [];
  if (d.scopes && !d.scopes.includes(PUBLISH)) throw new Error('Post karne ki permission nahi mili. Dobara connect karo aur sab permission on rakho.');
  if (!all.length) throw new Error('Koi Business ya Creator account nahi mila. Instagram mein account type badlo, phir dobara connect karo.');
  const one = all.find(x => plain(x.username) === plain(handle)) || (all.length === 1 ? all[0] : null); if (!one) throw new Error('Ek se zyada account chune gaye. Dobara connect karo aur sirf ek account chuno.');
  const m = await me(one.id, { fields: 'username,name,biography,followers_count,media_count' });
  const r = { enc: V.seal(t), user: String(one.id), business: String(who.client_business_id || ''), config: a.config, ids: [who.id, who.client_business_id, one.id, d.user_id].filter(Boolean).map(String), username: m.username || one.username, name: m.name || '', bio: m.biography || '',
    followers: m.followers_count ?? null, posts: m.media_count ?? null, may: d.scopes || [], at: Date.now(), until: d.expires_at ? d.expires_at * 1000 : null };
  await kv.writeJson(acct(client), r); return r;
}
/* read-only door to one connected page. The key never leaves this file. */
async function reader(client) {
  const [r, a] = await Promise.all([get(client), app()]); if (!r || !a) return null; const t = V.open(r.enc), p = proof(t, V.open(a.enc)), of = (path, q = {}) => ask(path, { ...q, appsecret_proof: p }, t);
  return Object.assign((path, q) => of(r.user + path, q), { of, may: r.may || [], user: r.user });
}
/* for what a person said yes to. `answered` on an error means Meta really said no, so nothing happened there */
async function writer(client, need = PUBLISH) {
  const [r, a] = await Promise.all([get(client), app()]); if (!r || !a || !(r.may || []).includes(need)) return null; const t = V.open(r.enc), p = proof(t, V.open(a.enc));
  const send = async (url, o) => { let d, h; try { const r = await note(await fetch(url, { method: 'POST', ...o })); h = r.headers; d = await r.json(); } catch { throw new Error('Instagram ne jawab nahi diya.'); } if (d.error || d.success === false) throw Object.assign(new Error('Instagram: ' + String((d.error || {}).error_user_msg || (d.error || {}).message || 'nahi hua').slice(0, 200)), { answered: true, code: [(d.error || {}).code, (d.error || {}).error_subcode].filter(Boolean).join('/'), usage: h && h.get ? ['x-app-usage', 'x-business-use-case-usage'].map(k => h.get(k)).filter(Boolean).join(' ').slice(0, 600) : '' }); return d; };
  return { user: r.user, username: r.username, get: (path, q = {}) => ask(path, { ...q, appsecret_proof: p }, t), post: (path, d) => send(G + path, { headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...d, appsecret_proof: p }) }),
    upload: (id, bytes) => send(`https://rupload.facebook.com/ig-api-upload/v27.0/${id}`, { headers: { Authorization: 'OAuth ' + t, offset: '0', file_size: String(bytes.length) }, body: bytes }) };
}
const get = client => kv.readJson(acct(client)), drop = async client => kv.remove([acct(client), ...await kv.names(`inbox/${client}/`), `page/${client}.json`, ...await kv.names(`page/${client}/`), ...await kv.names(`gift/${client}/`)]);   // what we read from the page goes with the connection
const shown = r => r && { username: r.username, name: r.name, bio: r.bio, followers: r.followers, posts: r.posts, user: r.user, insights: (r.may || []).includes('instagram_manage_insights'), until: r.until, works: !r.until || Date.now() < r.until };
/* Meta calls this when someone removes our app or asks for their data to be deleted. The message is signed with the app secret. */
async function removed(signed, host, same) {
  const a = await app(), [sig, data] = String(signed || '').split('.'); if (!a || !data) return null;
  if (!same(sig, crypto.createHmac('sha256', V.open(a.enc)).update(data).digest('base64url'))) return null;
  const id = String(JSON.parse(Buffer.from(data, 'base64url').toString('utf8')).user_id);
  for (const n of await kv.names('instagram/acct-')) { const r = await kv.readJson(n); if (r && r.ids.includes(id)) await drop(n.slice(15, -5)); }
  return { url: `https://${host}/instagram/deleted`, confirmation_code: hex('gone|' + id).slice(0, 16) };
}
/* ask Meta to knock when somebody comments or writes. Somebody else's address is never replaced. */
async function listen(url, verify) {
  const a = await app(); if (!a) return { error: 'Instagram is not set up' }; const key = `${a.id}|${V.open(a.enc)}`, have = ((await ask(a.id + '/subscriptions', {}, key)).data || []).find(x => x.object === 'instagram');
  if (have && have.callback_url !== url) return { error: 'another program already listens in this Meta app', host: new URL(have.callback_url).host };
  let d; try { d = await (await fetch(G + a.id + '/subscriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ object: 'instagram', callback_url: url, verify_token: verify, fields: 'comments,messages' }) })).json(); } catch { return { error: 'Meta did not answer' }; }
  if (d.error) return { error: String(d.error.message).slice(0, 200) }; const pages = {};
  for (const n of await kv.names('instagram/acct-')) { const c = n.slice(15, -5), w = await writer(c, 'instagram_manage_comments'); try { if (w) { await w.post(w.user + '/subscribed_apps', { subscribed_fields: 'comments,messages' }); pages[c] = 'on'; } } catch (e) { pages[c] = String(e.message).slice(0, 200); } }
  return { ok: true, pages };
}
const client = async id => { if (!id) return null; for (const n of await kv.names('instagram/acct-')) if (String(((await kv.readJson(n)) || {}).user) === String(id)) return n.slice(15, -5); return null; };          // whose page a knock is about
const signed = async (raw, sig, same) => { const a = await app(); return !!a && same(sig || '', 'sha256=' + crypto.createHmac('sha256', V.open(a.enc)).update(raw).digest('hex')); };
module.exports = { LIMIT, load, client, listen, signed, reader, writer, app, saveApp, start, whose, finish, get, shown, drop, removed };
