// The meeting room: who is in it, what they know, and what was asked for. The talking itself runs between the browser and ElevenLabs.
// The facts come with every board update (state.meeting) and are never part of what the board page itself receives.
const kv = require('./_store.js'), tg = require('./_telegram.js');
const ROOM = 'meeting/room.json', file = c => `meeting/notes-${c}.json`, cut = (s, n) => String(s == null ? '' : s).replace(/[\r{}<>]/g, ' ').trim().slice(0, n), SLUG = /^[a-z0-9][a-z0-9-]{0,40}$/;

async function setup(d) {
  const team = d && d.team; if (!/^agent_\w{8,60}$/.test((d && d.agent_id) || '') || !team || !team.monitor || Object.values(team).some(t => !/^[A-Za-z]{2,20}$/.test(t.label) || !/^\w{10,40}$/.test(t.voice))) return { error: 'not a meeting team' };
  await kv.writeJson(ROOM, { agent_id: d.agent_id, team: Object.fromEntries(Object.entries(team).map(([k, t]) => [k, { label: t.label, voice: t.voice, about: cut(t.about, 160), role: cut(t.role, 30) }])) }); return { ok: true };
}
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' aur ' + a[a.length - 1];

// what one agent knows: everything when in the room, the short version when not
const knows = (r, m, k, here) => `## ${r.team[k].label}${here ? '' : ' (not in the room)'}\n${cut(m.by[k], here ? 5500 : 900)}`;
async function room(client) {
  const r = await kv.readJson(ROOM); if (!r) return { error: 'The meeting room is not set up yet.' };
  const s = JSON.parse(await kv.load(client) || '{}'); return s.meeting ? { r, s, m: s.meeting } : { error: 'The agents have nothing to talk about yet. Run them once first.' };
}
async function open(client, d) {
  const { error, r, s, m } = await room(client); if (error) return { error };
  const guest = d.guest !== false, here = ['monitor', ...Object.keys(r.team).filter(k => k !== 'monitor' && (d.who || []).includes(k))], name = k => r.team[k].label, others = here.slice(1).map(name);
  const facts = Object.keys(r.team).filter(k => m.by[k]).map(k => knows(r, m, k, here.includes(k))).join('\n\n') + (guest || !m.private ? '' : `\n\n## Private, only for the owner\n${cut(m.private, 3500)}`);
  const vars = { facts, present: here.map(name).join(', '), absent: Object.keys(r.team).filter(k => !here.includes(k)).map(k => `${name(k)} (${r.team[k].role})`).join(', ') || 'nobody', team: here.map(k => `- ${name(k)}: ${r.team[k].about}`).join('\n'),
    listener: guest ? 'a guest, probably a possible client, together with the owner. Show how the team thinks, with real examples from this page. Ask about their business when it fits. Never talk about the owner\'s private matters, and do not claim anything about the guest\'s own page: you have not read it.' : 'the owner of this page. Be open about what is weak. You may use the private notes.',
    hello: `Namaste! Main ${name('monitor')} hoon, ${cut((s.brand || {}).name, 40) || 'aapki'} ki AI team ki team lead. ${others.length ? `Mere saath ${list(others)} ${others.length > 1 ? 'hain' : 'hai'}. ` : ''}Bataiye, kahan se shuru karein?` };
  return { agent_id: r.agent_id, team: Object.fromEntries(here.map(k => [k, r.team[k]])), vars, all: r.team };
}
/* somebody comes in while the meeting is running: how they are and what they know. The owner's private notes are never part of it. */
async function join(client, d) {
  const { error, r, m } = await room(client); if (error) return { error }; const k = String(d.who || ''); if (k === 'monitor' || !Object.hasOwn(r.team, k)) return { error: 'not one of the team' };
  return { ok: true, about: `${r.team[k].label}: ${r.team[k].about}`, facts: m.by[k] ? knows(r, m, k, true) : `## ${r.team[k].label}\nNothing done yet.` };
}
async function note(client, d) {
  const text = cut(d.text, 400), all = await kv.readJson(file(client)) || []; if (!text) return { error: 'empty' };
  all.push({ at: new Date().toISOString(), agent: cut(d.agent, 20) || 'Neha', text, guest: d.guest !== false }); await kv.writeJson(file(client), all.slice(-60)); return { ok: true };
}
async function end(client, d) {
  const notes = (Array.isArray(d.notes) ? d.notes : []).slice(0, 8).map(n => `• ${cut(n.agent, 20)}: ${cut(n.text, 160)}`); if (!notes.length) return { ok: true };
  await tg.speak('note', { client, text: `Meeting khatam, ${Math.max(1, Math.round(+d.minutes) || 1)} min.\n\nNote kiya:\n${notes.join('\n')}\n\nAgents agli baar kaam karte waqt yeh dekhenge.` }).catch(() => {}); return { ok: true };
}
const notes = async c => SLUG.test(c || '') ? await kv.readJson(file(c)) || [] : [];
module.exports = { setup, open, join, note, end, notes, file };
