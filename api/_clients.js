// Onboarding. The owner makes one private link; the client fills the form and connects their accounts. Limit: CLIENT_LIMIT, normally 1.
const crypto = require('crypto'), kv = require('./_store.js'), { hex } = require('./_vault.js'), ig = require('./_instagram.js'), tg = require('./_telegram.js'), FORM = require('../dashboard/onboarding.json');
const file = c => `clients/${c}.json`, pic = (c, k) => `files/${c}/${k}`, limit = () => Math.max(1, +process.env.CLIENT_LIMIT || 1), FIELDS = FORM.steps.flatMap(s => s.fields);
const all = () => kv.readAll('clients/'), get = c => kv.readJson(file(c)), code = () => crypto.randomBytes(24).toString('base64url');
const slots = f => Array.from({ length: f.max }, (_, i) => f.max === 1 ? f.id : `${f.id}-${i}`), KINDS = FIELDS.filter(f => f.type === 'photos').flatMap(slots);

async function create(name, taken) {
  name = String(name || '').trim().slice(0, 60); const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30), now = await all();
  if (!slug) return { error: 'Write the name with English letters.' }; if (now.length >= limit()) return { error: `Only ${limit()} test client for now. Remove the old one first.` };
  if (taken.includes(slug) || now.some(x => x.slug === slug)) return { error: 'This name is already used.' };
  const c = code(); await kv.writeJson(file(slug), { slug, name, code: hex(c), at: Date.now(), answers: { business: name }, files: {} }); return { slug, code: c };
}
async function relink(slug) { const r = await get(slug); if (!r) return {}; const c = code(); r.code = hex(c); await kv.writeJson(file(slug), r); return { slug, code: c }; }
async function byCode(c, same) { if (!/^[\w-]{32}$/.test(c || '')) return null; const h = hex(c); return (await all()).find(r => same(r.code, h)) || null; }
async function remove(slug) { const r = await get(slug); if (!r) return; await kv.remove([...await kv.names(`files/${slug}/`), ...['who', 'pair', 'ask', 'talk'].map(x => `telegram/${x}-${slug}.json`), `meeting/notes-${slug}.json`, `post/${slug}.mp4`, ...await kv.names(`post/${slug}.`), ...await kv.names(`telegram/ask-${slug}~`), ...await kv.names(`post/${slug}/`), file(slug)]); await ig.drop(slug); await kv.dropBoard(slug); }

function clean(f, v) {
  if (f.type === 'one') return f.options.includes(v) ? v : ''; if (f.type === 'many') return (Array.isArray(v) ? v : []).filter(x => f.options.includes(x)).slice(0, 2);
  if (f.type === 'yes') return v === true; if (f.type === 'color') return /^#[0-9a-f]{6}$/i.test(v || '') ? v : ''; return String(v ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, f.type === 'long' ? 1500 : 160);
}
async function save(r, answers) { for (const f of FIELDS) if (f.type !== 'photos' && answers && f.id in answers) r.answers[f.id] = clean(f, answers[f.id]); r.saved = Date.now(); await kv.writeJson(file(r.slug), r); return r; }
const kindOf = b => b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG' ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : null;
async function upload(r, kind, b) {
  if (!KINDS.includes(kind)) return 'Unknown photo.'; if (!b.length) { if (r.files[kind]) { await kv.remove([pic(r.slug, kind)]); delete r.files[kind]; await kv.writeJson(file(r.slug), r); } return null; }
  const type = kindOf(b); if (!type) return 'Sirf PNG, JPG ya WebP photo chalegi.'; if (b.length > 4e6) return 'Photo bahut badi hai.';
  await kv.writeBytes(pic(r.slug, kind), b, type); r.files[kind] = { type, size: b.length, at: Date.now() }; await kv.writeJson(file(r.slug), r); return null;
}
const picture = async (r, kind) => r.files[kind] ? { type: r.files[kind].type, bytes: await kv.readBytes(pic(r.slug, kind)) } : null;
const has = (r, f) => f.type === 'photos' ? slots(f).some(k => r.files[k]) : Array.isArray(r.answers[f.id]) ? r.answers[f.id].length > 0 : !!r.answers[f.id], missing = r => FIELDS.filter(f => f.need && !has(r, f)).map(f => f.id);
async function finish(r) {
  const m = missing(r); if (m.length) return m; const first = !r.done; r.done = r.done || Date.now(); await kv.writeJson(file(r.slug), r);
  if (first) try { await tg.tell(`Naya client form poora hua: ${r.answers.business}. Dashboard par Clients kholo.`); } catch (e) { console.error('tell:', e.message); } return [];
}
/* everything about one client, without any key */
async function view(r) { const [i, t, a, b] = await Promise.all([ig.get(r.slug), tg.who(r.slug), ig.app(), tg.config()]); const { code: _, ...rest } = r; return { ...rest, missing: missing(r), instagram: ig.shown(i), telegram: t && { name: t.name }, ready: { instagram: !!a, telegram: !!(b && b.owner) } }; }
module.exports = { FORM, FIELDS, limit, all, get, create, relink, byCode, remove, save, upload, picture, finish, view };
