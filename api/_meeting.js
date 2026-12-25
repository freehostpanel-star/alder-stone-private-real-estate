// The meeting room: who is in it, what they know, and what was asked for. The talking itself runs between the browser and ElevenLabs.
// The facts come with every board update (state.meeting) and are never part of what the board page itself receives.
const kv = require('./_store.js'), tg = require('./_telegram.js');
const ROOM = 'meeting/room.json', file = c => `meeting/notes-${c}.json`, cut = (s, n) => String(s == null ? '' : s).replace(/[\r{}<>]/g, ' ').trim().slice(0, n), SLUG = /^[a-z0-9][a-z0-9-]{0,40}$/;

async function setup(d) {
  const team = d && d.team; if (!/^agent_\w{8,60}$/.test((d && d.agent_id) || '') || !team || !team.monitor || Object.values(team).some(t => !/^[A-Za-z]{2,20}$/.test(t.label) || !/^\w{10,40}$/.test(t.voice))) return { error: 'not a meeting team' };
  await kv.writeJson(ROOM, { agent_id: d.agent_id, team: Object.fromEntries(Object.entries(team).map(([k, t]) => [k, { label: t.label, voice: t.voice, about: cut(t.about, 160), role: cut(t.role, 30), craft: cut(t.craft, 160) }])) }); return { ok: true };
}
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' aur ' + a[a.length - 1];

// what one agent knows: everything when in the room, the short version when not
const knows = (r, m, k, here) => `## ${r.team[k].label}${here ? '' : ' (not in the room)'}\n${cut(m.by[k], here ? 5500 : 900)}`;
/* the owner can close the room (it uses the same voice credits as the reels): then nobody can start a meeting or bring somebody in */
const SHUT = 'meeting/closed.json', closed = async () => !!((await kv.readJson(SHUT)) || {}).closed;
async function door(d) { if (typeof (d && d.closed) !== 'boolean') return { error: 'say closed: true or false' }; await kv.writeJson(SHUT, { closed: d.closed, at: Date.now() }); return { ok: true, closed: d.closed }; }
async function room(client) {
  if (await closed()) return { error: 'The meeting room is closed for now. Use "Message the team".' };
  const r = await kv.readJson(ROOM); if (!r) return { error: 'The meeting room is not set up yet.' };
  const s = JSON.parse(await kv.load(client) || '{}'); return s.meeting ? { r, s, m: s.meeting } : { error: 'The agents have nothing to talk about yet. Run them once first.' };
}
const FORMAT = {
  team: 'A team meeting: the person asks about the work, gives changes and gets answers. Do not start brainstorming on your own. The tool `idea` is not used here.',
  growth: `A growth meeting: the whole team thinks aloud about how to make the next reels better. It is a discussion, not a report. Neha leads it in four steps and always says where you are:
1. Round of ideas. Neha names the question in one sentence and which reel or topic it is about. Then each agent in the room brings ONE idea from their own craft, inside their own tag: the idea itself, so concrete that one can see or hear it (the exact opening line, the exact first picture, the exact sound), and one reason, with a real number from the facts if there is one. The idea is made of their own craft (see "Brings"): Rohan brings a picture, Sameer a mood and a turn in the music, Kunal a sound, Rajat the place where people would leave. Only Arjun, Kabir, Vikram and Dev bring topics. So the ideas can fit together into one reel instead of competing. Two short sentences each. At most three agents in one turn; then Neha asks the person for a quick reaction and the others follow in the next turn. Nobody is left out.
2. Discussion. The agents react to each other, by name: build on an idea, doubt it, join two into a better one. Not everybody agrees with everybody: Rajat and Dev look for the weak point. 3 to 5 short turns, then the person again.
3. The reel. Neha puts the best parts together as one reel: for whom, opening line, first picture, the turn in the middle, sound, last line. She asks if the person wants it like this.
4. The plan. When the person decides, mark it with \`idea\` and chosen true, and give the work to the right agents with \`note\`, one each, at most three. Neha says in one sentence what happens next.
Pin every idea with the tool \`idea\` right after it was said, chosen false, and only if it really was said. Never "better hooks" or "more engagement": that is a wish, not an idea. New ideas only: nothing that the last or the current reel already does, unless you say what is different now. Never claim that you said or did something earlier that is not in the facts or in this talk. If the person has an idea, take it seriously, make it bigger, and say honestly where it could fail. If they go off to another subject, answer it and lead back. You may discuss the last reel openly: what held, what did not.` };
async function open(client, d) {
  const { error, r, s, m } = await room(client); if (error) return { error };
  const type = d.type === 'growth' ? 'growth' : 'team', guest = d.guest !== false, here = ['monitor', ...Object.keys(r.team).filter(k => k !== 'monitor' && (d.who || []).includes(k))], name = k => r.team[k].label, others = here.slice(1).map(name);
  const facts = Object.keys(r.team).filter(k => m.by[k]).map(k => knows(r, m, k, here.includes(k))).join('\n\n') + (guest || !m.private ? '' : `\n\n## Private, only for the owner\n${cut(m.private, 4500)}`);
  const vars = { facts, present: here.map(name).join(', '), absent: Object.keys(r.team).filter(k => !here.includes(k)).map(k => `${name(k)} (${r.team[k].role})`).join(', ') || 'nobody', format: FORMAT[type], team: here.map(k => `- ${name(k)}: ${r.team[k].about}${type === 'growth' && r.team[k].craft ? `. Brings: ${r.team[k].craft}` : ''}`).join('\n'),
    listener: guest ? 'a guest, probably a possible client, together with the owner. Show how the team thinks, with real examples from this page. Ask about their business when it fits. Never talk about the owner\'s private matters, and never repeat what the owner said, liked, refused or criticised before, and do not claim anything about the guest\'s own page: you have not read it.' : 'the owner of this page. Be open about what is weak. You may use the private notes.',
    hello: `Namaste! Main ${name('monitor')} hoon, ${cut((s.brand || {}).name, 40) || 'aapki'} ki AI team ki team lead. ${others.length ? `Mere saath ${list(others)} ${others.length > 1 ? 'hain' : 'hai'}. ` : ''}${type === 'growth' ? 'Aaj growth meeting hai: agli reel aur behtar kaise bane. Sab apna apna idea laaye hain. Shuru karein, ya pehle aapke mann mein kuch hai?' : 'Bataiye, kahan se shuru karein?'}` };
  return { agent_id: r.agent_id, team: Object.fromEntries(here.map(k => [k, r.team[k]])), vars, all: r.team };
}
/* somebody comes in while the meeting is running: how they are and what they know. The owner's private notes are never part of it. */
async function join(client, d) {
  const { error, r, m } = await room(client); if (error) return { error }; const k = String(d.who || ''); if (k === 'monitor' || !Object.hasOwn(r.team, k)) return { error: 'not one of the team' };
  return { ok: true, about: `${r.team[k].label}: ${r.team[k].about}${d.type === 'growth' && r.team[k].craft ? `. Brings: ${r.team[k].craft}` : ''}`, facts: m.by[k] ? knows(r, m, k, true) : `## ${r.team[k].label}\nNothing done yet.` };
}
async function note(client, d) {
  const text = cut(d.text, 400), all = await kv.readJson(file(client)) || []; if (!text) return { error: 'empty' };
  const last = Date.parse(all.at(-1)?.at) || 0; /* the time is also the note's name: two notes in the same millisecond still get their own */
  all.push({ at: new Date(Math.max(Date.now(), last + 1)).toISOString(), agent: cut(d.agent, 20) || 'Neha', text, guest: d.guest !== false, ...(['idea', 'chosen'].includes(d.kind) && { kind: d.kind }) }); await kv.writeJson(file(client), all.slice(-90)); return { ok: true };
}
async function end(client, d) {
  const rows = (a, n = 8) => (Array.isArray(a) ? a : []).filter(Boolean).slice(0, n).map(x => `• ${cut(x.agent, 20)}: ${cut(x.text, 160)}`), notes = rows(d.notes), ideas = Array.isArray(d.ideas) ? d.ideas.filter(Boolean) : [], won = rows(ideas.filter(x => x.chosen)), rest = rows(ideas.filter(x => !x.chosen)); if (!notes.length && !ideas.length) return { ok: true };
  const part = (t, a) => a.length ? `\n\n${t}:\n${a.join('\n')}` : '';
  await tg.speak('note', { client, text: `${d.type === 'growth' ? 'Growth meeting' : 'Meeting'} khatam, ${Math.max(1, Math.round(+d.minutes) || 1)} min.${part('Aapne chuna', won)}${part('Baaki ideas', rest)}${part('Note kiya', notes)}\n\nAgents agli baar kaam karte waqt yeh dekhenge.` }).catch(() => {}); return { ok: true };
}
const notes = async c => SLUG.test(c || '') ? await kv.readJson(file(c)) || [] : [];
/* takes exactly these lines out again, by the moment they were written */
async function drop(client, ats) { const all = await notes(client), left = all.filter(x => !(Array.isArray(ats) ? ats : []).includes(x.at)); if (left.length < all.length) await kv.writeJson(file(client), left); return { ok: true, removed: all.length - left.length }; }
module.exports = { closed, door, drop, setup, open, join, note, end, notes, file };
