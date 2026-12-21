/* ══════════════════════════════════════════════════════════════════════
   ARK Mobile — Log my day (2026-12-21: "too much stuff to handle on a daily
   basis — don't remove anything but make everything easier and faster").

   One sheet for everything logged daily, each a single tap, each saved at
   once (no Save button): sleep, energy, mood, protein, water, calories,
   weight, the supplements you take, and your habits. Nothing here is new
   data — every control writes the same events as its own screen (bio.set,
   dose.add, habit.check), and every screen it came from is still there.

   Two shortcuts take the most taps out of a day:
     • "Take all usual" logs every supplement you take regularly, at the dose
       you usually take (logic/pk.ts usualDose), that is not logged yet today.
     • "From your logs" ticks the habits that what you logged today already
       shows — 8 h of sleep, a workout, the protein or water goal. Only what
       you logged today counts (carried days never do), and only on a tap.
   ══════════════════════════════════════════════════════════════════════ */
import { L, state, view, rawView, emit, emitMany, esc, icon, today, uid, haptic, toast, openSheet, topSheet, closeSheet, changed, ringSvg } from './core.js';
import { bioPatch, MOODS } from './views.js';
import { logRows, meter, moodRow, ENERGY_WORDS } from './logui.js';
import { regulars, usualOf, defOf } from './doses.js';

const SLEEP = [6, 6.5, 7, 7.5, 8, 8.5, 9];
const fmtN = n => n >= 1000 ? (n / 1000).toFixed(n % 1000 === 0 ? 0 : 1) + 'k' : (n % 1 === 0 ? '' + n : String(+(+n).toFixed(2)));
const hm = ms => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const dayOf = iso => L.dayKey(new Date(iso));

/** What you logged today — never a carried copy (logic/carry.ts). */
const rawDay = t => (rawView().bio || {})[t] || {};
const goals = v => (v.bioDefs && v.bioDefs.goals) || {};

/* ── supplements: the ones you take, and whether today's is in ── */
export function usualSupps(v = view(), t = today()) {
  const D = v.bioDefs; if (!D || !D.micros) return [];
  const reg = regulars(v, t);
  return reg.map(m => {
    const u = usualOf(m.k), amt = u ? u.amount : (m.steps || [])[0] || 0;
    const at = (v.doses || []).filter(x => x.k === m.k && dayOf(x.at) === t).map(x => Date.parse(x.at)).sort((a, b) => b - a)[0] || null;
    const tot = (((v.bio[t] || {}).micros) || {})[m.k] || 0;
    return { m, amt, at, taken: !!at || tot > 0 };
  });
}

/* ── habits your logs already show (only on a tap) ── */
const hasHabit = (v, id, re) => v.habits.find(h => h.id === id) || v.habits.find(h => re.test(h.name || ''));
export function fromLogs(v = view(), t = today()) {
  const b = rawDay(t), G = goals(v), out = [];
  const doneT = h => !!(v.habitLog[t] && v.habitLog[t][h.id]);
  const add = (h, why) => { if (h && !doneT(h) && !out.some(x => x.h.id === h.id)) out.push({ h, why }); };
  if (v.workouts.some(w => w.date === t)) add(hasHabit(v, 'h-b1', /^work ?out\b/i), 'workout logged');
  if (b.sleep >= 8) add(hasHabit(v, 'h-b4', /\bsleep\b/i), b.sleep + ' h sleep');
  if (G.prot && b.prot >= G.prot) add(hasHabit(v, 'h-b5', /protein/i), b.prot + ' g protein');
  if (G.water && b.water >= G.water) add(hasHabit(v, '-', /hydrat|\bwater\b/i), b.water + ' L water');
  return out;
}
function tickMany(list) {
  if (!list.length) return;
  const t = today(), at = new Date().toISOString();
  emitMany(list.map(x => ['habit.check', { check: { id: 'hc' + uid(), habit: x.h.id, day: t, at, amount: null } }]));
  haptic(); toast('✓ ' + list.map(x => x.h.name).join(' · '));
}

/* ── the sheet ── */
function progress(v, t) {
  const b = rawDay(t), S = usualSupps(v, t), done = v.habits.filter(h => v.habitLog[t] && v.habitLog[t][h.id]).length;
  const parts = [
    ['Sleep', b.sleep > 0], ['Energy', b.energy > 0], ['Mood', b.mood != null], ['Protein', b.prot > 0], ['Water', b.water > 0],
  ];
  if (S.length) parts.push(['Supplements', S.every(x => x.taken)]);
  const n = parts.filter(p => p[1]).length + done, of = parts.length + v.habits.length;
  return { n, of, done, habits: v.habits.length };
}
/** One line for Today: how much of the day is logged. */
export function checkinLine(v = view(), t = today()) {
  const p = progress(v, t);
  return { ...p, frac: p.of ? p.n / p.of : 0 };
}
const sec = (title, right, body) => `<div class="ci-sec"><div class="ci-h"><h3>${title}</h3>${right ? `<span>${right}</span>` : ''}</div>${body}</div>`;

function render() {
  const v = view(), t = today(), b = rawDay(t), D = v.bioDefs || {};
  const levels = D.levels && D.levels.length ? D.levels : MOODS.map(m => ({ e: m[0], n: m[1], c: '#5ee6b5' }));
  const P = progress(v, t);
  let H = `<div class="ci-top">${ringSvg(P.of ? P.n / P.of : 0, '#2ee6a6', 46, 5, '')}<div><b class="num">${P.n}<small> of ${P.of}</small></b><span>logged today · every tap saves</span></div></div>`;

  // Sleep & how you feel
  const sl = b.sleep;
  H += sec('Sleep & how you feel', sl > 0 ? `${String(+sl)} h ✓` : '',
    `<div class="eyebrow ci-lab">Last night</div><div class="ci-sleep">${SLEEP.map(h => `<button class="${sl === h ? 'on' : ''}" data-act="ci-sleep" data-v="${h}" aria-pressed="${sl === h}">${h}<small>h</small></button>`).join('')}
      <button data-act="lg-open" data-f="sleep" aria-label="Other sleep time">${sl > 0 && !SLEEP.includes(sl) ? String(+sl) + '<small>h</small>' : '…'}</button></div>
     ${meter('energy', 'Energy', '#ffd60a', b.energy, ENERGY_WORDS)}
     <div class="eyebrow ci-lab" style="margin-top:14px">Mood</div>${moodRow(levels, b.mood)}`);

  // Food, water, weight
  H += sec('Food & water', '', logRows(v, t, ['prot', 'water', 'cal', 'weight']));

  // Supplements
  const S = usualSupps(v, t), left = S.filter(x => !x.taken && x.amt > 0);
  H += sec('Supplements', S.length ? `${S.length - S.filter(x => !x.taken).length} of ${S.length}` : '',
    S.length ? `${left.length ? `<button class="btn btn-prominent block ci-all" style="--accent:#ffb340" data-act="ci-supp-all">${icon('tick', 16, 2.6)} Take all usual · ${left.length}</button>` : `<div class="ci-ok">✓ All your usual supplements are in for today</div>`}
      <div class="ci-grid">${S.map(x => `<button class="ci-pill${x.taken ? ' on' : ''}" data-act="${x.taken ? 'dose-sheet' : 'ci-supp'}" data-k="${x.m.k}" data-v="${x.amt}" aria-label="${esc(x.m.name)}${x.taken ? ' — taken, open it' : ' — log ' + fmtN(x.amt) + ' ' + esc(x.m.unit)}">
        <span class="e">${x.taken ? icon('tick', 14, 3) : esc(x.m.icon || '💊')}</span><span class="t"><b>${esc(x.m.name)}</b><small>${x.taken ? (x.at ? 'taken ' + hm(x.at) : 'logged today') : fmtN(x.amt) + ' ' + esc(x.m.unit)}</small></span></button>`).join('')}</div>
      <button class="ci-more" data-act="ci-supp-open">All supplements ${icon('chev', 13)}</button>`
    : `<p class="sub ci-p">Supplements you take on 3+ days a month show here, with your usual dose — one tap each, or all at once.</p><button class="ci-more" data-act="ci-supp-open">All supplements ${icon('chev', 13)}</button>`);

  // Habits
  const FL = fromLogs(v, t), hs = L.orderHabits(v.habits);
  H += sec('Habits', `${P.done} of ${P.habits}`,
    (FL.length ? `<button class="ci-logs" data-act="ci-fromlogs"><span class="ic">${icon('bolt', 16)}</span><span class="tx"><b>Your logs show ${FL.length} done</b><small>${esc(FL.map(x => x.h.name + ' (' + x.why + ')').join(' · '))}</small></span><span class="go">Tick</span></button>` : '')
    + `<div class="ci-grid">${hs.map((h, i) => { const on = !!(v.habitLog[t] && v.habitLog[t][h.id]), c = h.color || L.HABIT_COLORS[v.habits.indexOf(h) % L.HABIT_COLORS.length];
      return `<button class="ci-pill hab${on ? ' on' : ''}" style="--hc:${c}" data-act="hb-tick" data-id="${esc(h.id)}" aria-pressed="${on}" aria-label="${esc(h.name)} today"><span class="e">${on ? icon('tick', 14, 3) : esc(h.icon || '•')}</span><span class="t"><b>${esc(h.name)}</b></span></button>`; }).join('')}</div>`);
  return H;
}
export function checkinSheet() {
  openSheet({ id: 'checkin', title: 'Log my day', render });
}

export const actions = {
  checkin() { haptic(); checkinSheet(); },
  'ci-sleep'(d) {
    const t = today(), cur = rawDay(t).sleep, v = Number(d.v);
    haptic(); bioPatch(t, { sleep: cur === v ? null : v });
  },
  'ci-supp'(d) {
    const def = defOf(d.k), a = Number(d.v); if (!(a > 0)) return;
    emit('dose.add', { dose: { id: 'd' + uid(), k: d.k, amount: a, at: new Date().toISOString() } });
    haptic(); toast((def ? def.icon + ' ' : '') + fmtN(a) + ' ' + (def ? def.unit + ' ' + def.name : d.k) + ' · ' + hm(Date.now()));
  },
  'ci-supp-all'() {
    const left = usualSupps().filter(x => !x.taken && x.amt > 0); if (!left.length) return;
    const at = new Date().toISOString();
    emitMany(left.map(x => ['dose.add', { dose: { id: 'd' + uid(), k: x.m.k, amount: x.amt, at } }]));
    haptic(); toast('✓ ' + left.length + ' supplement' + (left.length === 1 ? '' : 's') + ' logged · ' + hm(Date.now()));
  },
  'ci-fromlogs'() { tickMany(fromLogs()); },
  'ci-supp-open'() {
    while (topSheet()) closeSheet(topSheet());
    const o = state.settings.baOpen || (state.settings.baOpen = { 'ba-scan': true }); o['ba-mic'] = true; changed({ now: true });
    document.querySelector('[data-act="tab"][data-tab="body"]')?.click();
    const go = () => { const el = document.getElementById('ba-mic'); if (el) window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - 70, behavior: 'instant' }); };
    [150, 500].forEach(ms => setTimeout(go, ms));
  },
};
