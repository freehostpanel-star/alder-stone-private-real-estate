// "Connect Instagram". The person signs in on Instagram's own page; we only get a permission token, stored sealed. Nothing here can post.
const crypto = require('crypto'), kv = require('./_store.js'), { hex, vault } = require('./_vault.js'), V = vault('instagram');
const APP = 'instagram/app.json', acct = c => `instagram/acct-${c}.json`, back = host => `https://${host}/instagram/callback`, DAY = 864e5;
const SCOPES = ['instagram_business_basic', 'instagram_business_content_publish', 'instagram_business_manage_insights'];
const app = () => kv.readJson(APP);

async function ask(url, form) {
  let d; try { d = await (await fetch(url, form ? { method: 'POST', body: new URLSearchParams(form) } : {})).json(); } catch { throw new Error('Instagram did not answer'); }   // the address can hold a key: never repeat it
  const e = d.error || d.error_message && { message: d.error_message }; if (e) throw new Error('Instagram: ' + String(e.message || e).slice(0, 200)); return d;
}
async function saveApp(id, secret) {
  id = String(id || '').trim(); secret = String(secret || '').trim();
  if (!/^\d{8,20}$/.test(id)) return 'The app ID is a long number. Copy it again.'; if (!/^[0-9a-f]{32}$/i.test(secret)) return 'The app secret has 32 letters and numbers. Press Show in Meta, then copy it again.';
  await kv.writeJson(APP, { id, enc: V.seal(secret), at: Date.now() }); return null;
}
/* the state proves that the link was made here, for this client, in the last 30 minutes */
function start(a, client, host) {
  const s = [client, Date.now() + 18e5, crypto.randomBytes(9).toString('base64url')].join('.');
  return 'https://www.instagram.com/oauth/authorize?' + new URLSearchParams({ client_id: a.id, redirect_uri: back(host), response_type: 'code', scope: SCOPES.join(','), state: s + '.' + V.sign('state|' + s) });
}
function whose(state, same) { const p = String(state || '').split('.'); return p.length === 4 && same(p[3], V.sign('state|' + p.slice(0, 3).join('.'))) && +p[1] > Date.now() ? p[0] : null; }
async function finish(client, code, host) {
  const a = await app(), secret = V.open(a.enc); let t = await ask('https://api.instagram.com/oauth/access_token', { client_id: a.id, client_secret: secret, grant_type: 'authorization_code', redirect_uri: back(host), code });
  if (Array.isArray(t.data)) t = t.data[0];
  const allowed = [].concat(t.permissions || []).join(',').split(',').map(x => x.trim()).filter(Boolean), q = o => new URLSearchParams(o);
  if (allowed.length && !allowed.includes(SCOPES[1])) throw new Error('Permission to post was switched off. Connect again and leave it on.');
  const l = await ask('https://graph.instagram.com/access_token?' + q({ grant_type: 'ig_exchange_token', client_secret: secret, access_token: t.access_token }));
  return keep(client, l.access_token, l.expires_in, { ids: [String(t.user_id || '')] });
}
async function keep(client, token, seconds, more) {
  const m = await ask('https://graph.instagram.com/me?' + new URLSearchParams({ fields: 'id,user_id,username,name,account_type,followers_count,media_count', access_token: token }));
  const r = { ...more, enc: V.seal(token), ids: [...new Set([...more.ids, String(m.id || ''), String(m.user_id || '')])].filter(Boolean), user: String(m.user_id || m.id), username: m.username, name: m.name || '', type: m.account_type || '', followers: m.followers_count ?? null, posts: m.media_count ?? null, at: Date.now(), until: Date.now() + (seconds || 5184e3) * 1000 };
  await kv.writeJson(acct(client), r); return r;
}
/* a permission lasts 60 days. Opening the clients page renews it once a week. */
async function get(client, renew) {
  const r = await kv.readJson(acct(client)); if (!r || !renew || Date.now() - r.at < 7 * DAY || Date.now() > r.until) return r;
  try { const t = await ask('https://graph.instagram.com/refresh_access_token?' + new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: V.open(r.enc) })); return await keep(client, t.access_token, t.expires_in, { ids: r.ids }); } catch (e) { return { ...r, problem: e.message }; }
}
const shown = r => r && { username: r.username, name: r.name, type: r.type, followers: r.followers, posts: r.posts, user: r.user, until: r.until, works: Date.now() < r.until && !r.problem }, drop = client => kv.remove([acct(client)]);
/* Meta calls this when someone removes our app or asks for their data to be deleted. The message is signed with the app secret. */
async function removed(signed, host, same) {
  const a = await app(), [sig, data] = String(signed || '').split('.'); if (!a || !data) return null;
  if (!same(sig, crypto.createHmac('sha256', V.open(a.enc)).update(data).digest('base64url'))) return null;
  const id = String(JSON.parse(Buffer.from(data, 'base64url').toString('utf8')).user_id);
  for (const n of await kv.names('instagram/acct-')) { const r = await kv.readJson(n); if (r && r.ids.includes(id)) await kv.remove([n]); }
  return { url: `https://${host}/instagram/deleted`, confirmation_code: hex('gone|' + id).slice(0, 16) };
}
module.exports = { app, saveApp, start, whose, finish, get, shown, drop, removed, back };
