/* ══════════════════════════════════════════════════════════════════════
   ARK Mobile — Today, Habits, Body, Grow.
   Every number here is read from view() — the desktop's snapshot plus the
   changes queued on this phone. Nothing is estimated on the phone; where the
   desktop computes something (readiness), the phone shows the desktop's value
   and says when it is waiting for a fresh one.
   ══════════════════════════════════════════════════════════════════════ */
import { renderLab, planNow } from './system.js';
import { weatherLine } from './weather.js';
import { fuelCard } from './daily.js';
import {
  L, state, view, rawView, emit, emitUndoable, unsent, uid, ago, openSheet, topSheet, closeSheet, changed, esc, icon, today, shiftDay, fmt1, fmtMins, fmtDay, daysBetween, homeMove, anywhere, caState, checkCa, onPublicCopy, pair,
  ringsSvg, ringSvg, sparkSvg, barsSvg, syncLabel, paired, haptic, toast, scheduleSync,
} from './core.js';
import { staleNote } from './more.js';
import { routineCard, routineLine, renderBooks } from './routines.js';
import { mindLine } from './mind.js';
import { checkinLine } from './checkin.js';

export const PILLAR = {
  body: ['Body', '#30d158'], mind: ['Mind', '#7d7aff'], income: ['Income', '#ff9f0a'],
  survival: ['Survival', '#ff6b5a'], modern: ['Modern', '#40c8e0'], life: ['Life', '#bf5af2'], custom: ['Custom', '#bf5af2'],
};
export const pillarColor = (p, v = view()) => (v.colors && v.colors[p]) || (PILLAR[p] || PILLAR.custom)[1];
export const GROUPS = {
  chest: ['Chest', '#ff7a7a'], back: ['Back', '#8b8cff'], shoulders: ['Shoulders', '#40c8e0'],
  arms: ['Arms', '#ffb340'], legs: ['Legs', '#30d158'], core: ['Core', '#bf5af2'],
};
export const MOODS = [['💀', 'Destroyed'], ['😮‍💨', 'Drained'], ['😐', 'Stable'], ['😤', 'Sharp'], ['🔥', 'Locked in'], ['⚡', 'Ascended']];
const RECOVERY = {
  fresh: ['Recovering', '#ffb340'], recovering: ['Recovering', '#ffb340'], ready: ['Ready', '#30d158'],
  detrained: ['Fading', '#ff6b5a'], untouched: ['Untrained', 'var(--t3)'],
};

const C = { habits: '#30d158', train: '#ff9f0a', practice: '#40c8e0', goal: '#bf5af2', vitals: '#7d7aff' };

/* ── shared reads ── */
export function weekStart(k) {
  const [y, m, d] = k.split('-').map(Number);
  const dt = new Date(y, m - 1, d), dow = (dt.getDay() + 6) % 7;
  return L.dayKey(new Date(y, m - 1, d - dow));
}
export function doneOn(v, day) { return v.habits.filter(h => v.habitLog[day] && v.habitLog[day][h.id]).length; }
export function practiceMinsOn(v, day) {
  let m = 0;
  v.skills.forEach(s => s.recent.forEach(r => { if (L.dayKey(new Date(r.date)) === day) m += r.mins; }));
  return m;
}
/** Group-level recovery from the desktop's per-muscle body state. */
export function groupStates(v) {
  const out = {};
  Object.keys(GROUPS).forEach(g => {
    const ms = v.body.muscles.filter(m => m.group === g);
    const trained = ms.filter(m => m.hoursSince !== null).sort((a, b) => a.hoursSince - b.hoursSince);
    const lead = trained[0] || ms[0];
    out[g] = { state: lead ? (trained[0] ? lead.state : 'untouched') : 'untouched', hours: trained[0] ? trained[0].hoursSince : null,
      priority: Math.max(0, ...ms.map(m => m.priority || 0)) };
  });
  return out;
}
/** The desktop's TRAIN NEXT ranking, rolled up to groups (same as the desktop does). */
export function trainNext(v) {
  const seen = [], ranked = v.body.muscles.slice().sort((a, b) => b.priority - a.priority);
  // an injury logged on this phone counts at once, before the PC has re-ranked
  const inj = L.activeInjuries(v.injuries || [], today());
  for (const m of ranked) {
    if (!m.group || m.priority <= 0.05 || (inj[m.slug] && inj[m.slug].sev >= 2) || seen.some(s => s.group === m.group)) continue;
    seen.push(m); if (seen.length === 3) break;
  }
  return seen;
}

function hdr(eyebrow, title, acts = '') {
  return `<header class="hdr"><div><div class="hdr-eyebrow">${esc(eyebrow)}</div><h1 class="hdr-title">${esc(title)}</h1></div>
    <div class="hdr-acts">${acts}</div></header>`;
}
export function syncButton() {
  const s = syncLabel();
  return `<button class="circle glass" data-act="sync-sheet" aria-label="Sync: ${esc(s.text)}" style="position:relative">
    ${icon('sync', 20)}<span class="dot-badge ${s.tone}" data-sync-dot></span></button>`;
}
const longDate = () => new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

/* ══════════════ TODAY ══════════════ */
/* Opened from the PC's QR code: link this phone by itself. On the GitHub copy the first try needs the
   PC's certificate trusted (iPhone's rule for a secure local connection), so until then the screen
   shows that one step and keeps retrying every 3 s — the moment it is trusted, it connects. */
let autoTm = null, autoMsg = '';
function autoConnect() {
  if (autoTm || !state.qrCode || state.token) return;
  const tryOnce = async () => {
    const q = state.qrCode;
    if (!q || state.token) { clearInterval(autoTm); autoTm = null; return; }
    if (Date.now() - q.at > 30 * 60e3) { autoMsg = 'This QR code has expired — scan the new one on your PC.'; state.qrCode = null; clearInterval(autoTm); autoTm = null; changed(); return; }
    const r = await pair(q.code, null);
    if (r.ok) { state.qrCode = null; clearInterval(autoTm); autoTm = null; toast('Connected to ARK ✓'); return; }
    if (!/reach/.test(r.msg || '')) { autoMsg = 'That QR code was already used or expired — scan the new one on your PC.'; state.qrCode = null; clearInterval(autoTm); autoTm = null; }
    else autoMsg = 'waiting';
    changed();
  };
  autoTm = setInterval(tryOnce, 3000); tryOnce();
}
function connectScreen() {
  autoConnect();
  const host = (state.hub || '').replace(/^https?:\/\//, '').replace(/[:/].*$/, '');
  const needCert = onPublicCopy() && autoMsg === 'waiting';
  return hdr('ARK', 'Connecting…', '') + `<section class="card glass" style="margin-top:6px">
    <h2 style="margin:0 0 6px;font-size:1.3rem">${needCert ? 'One step on this iPhone' : 'Linking to your PC…'}</h2>
    ${needCert ? `<p class="muted" style="margin:0 0 12px;line-height:1.5">iPhone only lets an app talk securely to your PC after you trust ARK's certificate — once, ever.</p>
      <ol class="steps">
        <li><span>Tap <b>Install certificate</b> → <b>Allow</b>.</span></li>
        <li><span>Settings app → <b>Profile Downloaded</b> → <b>Install</b>.</span></li>
        <li><span>Settings → General → About → <b>Certificate Trust Settings</b> → turn on <b>ARK local certificate</b>.</span></li>
        <li><span>Come back — ARK connects by itself.</span></li>
      </ol>
      <a class="btn btn-prominent block" style="text-decoration:none" href="http://${esc(host)}:7788/ark-ca.crt">Install certificate</a>`
    : `<p class="muted" style="margin:0;line-height:1.5">${autoMsg && autoMsg !== 'waiting' ? esc(autoMsg) : 'Be on home Wi-Fi with ARK open on the PC.'}</p>`}
  </section>`;
}
function onboarding() {
  if (state.qrCode || (autoMsg && autoMsg !== 'waiting')) return connectScreen();
  return hdr('ARK', 'Welcome', '')
    + `<section class="card glass" style="margin-top:6px">
      <div style="width:56px;height:56px;border-radius:17px;display:grid;place-items:center;margin-bottom:14px;color:#03130d;
        background:linear-gradient(135deg,#5ee6b5,#40c8e0)">${icon('hex', 30, 2.2)}</div>
      <h2 style="margin:0 0 6px;font-size:1.35rem">Connect to ARK on your PC</h2>
      <p class="muted" style="margin:0 0 16px;line-height:1.5;font-size:.95rem">Your data lives on your PC. This app is a
        pocket window into it: log workouts, habits, weigh-ins and practice here, and they land in ARK the next time the two can reach each other — even if you logged offline at the gym.</p>
      <ol class="steps">
        <li><span>On your PC, open ARK and click <b>📱 Phone</b>.</span></li>
        <li><span>${onPublicCopy() ? 'Tap <b>Scan the QR code</b> below and point the camera at it.' : "Scan the QR code with the iPhone camera. That's it."}</span></li>
      </ol>
      ${onPublicCopy() ? `<button class="btn btn-prominent block" data-act="pair-scan">${icon('camera', 17)} Scan the QR code</button>`
        : `<button class="btn btn-glass block" data-act="pair-sheet">Enter a code instead</button>`}
    </section>`;
}

export function renderToday() {
  if (!paired()) return onboarding();
  const v = view(), t = today(), s = state.settings;
  const done = doneOn(v, t), total = v.habits.length;
  const ws = weekStart(t);
  const weekSessions = v.workouts.filter(w => w.date >= ws && w.date <= t).length;
  const todays = v.workouts.filter(w => w.date === t);
  const pm = practiceMinsOn(v, t);
  // What you actually logged — carried days (logic/carry.ts) never count as you being here.
  const gap = L.daysSinceCapture(rawView(), t), rb = rawView().bio[t] || {};

  let H = hdr(longDate(), 'Today', syncButton()) + staleNote();
  const any = mv0();
  if (any) {
    if (caState.trusted === null) { caState.trusted = false; checkCa(); }
    const ok = caState.trusted;
    H += `<section class="welcome frost anywhere"><button class="aw-x" data-act="aw-later" aria-label="Not now — hide for two weeks">Not now</button><h3>📲 Open ARK even with the PC off</h3>
      <p>iPhone keeps an offline copy only of secure (https) apps. ARK has one on GitHub that talks to your PC securely — two steps, once.</p>
      <div class="aw-step${ok ? ' done' : ''}"><b>1</b><div><div class="tt">Trust ARK's certificate${ok ? ' — done ✓' : ''}</div>
        ${ok ? '' : `<div class="sub">Tap Download → Allow. Then Settings → <b>Profile Downloaded</b> → Install. Then Settings → General → About → <b>Certificate Trust Settings</b> → turn on "ARK local certificate". Come back here.</div>
        <div class="row" style="gap:8px;margin-top:8px"><a class="btn sm btn-prominent" style="text-decoration:none" href="${esc(any.ca)}">Download certificate</a><button class="btn sm btn-glass" data-act="ca-recheck">Check again</button></div>`}</div></div>
      <div class="aw-step${ok ? '' : ' wait'}"><b>2</b><div><div class="tt">Open the GitHub copy</div>
        <div class="sub">Your pairing comes along — no code. Then Share → Add to Home Screen, and delete the old ARK icon.</div>
        ${ok ? `<a class="btn sm btn-prominent" style="text-decoration:none;margin-top:8px" href="${esc(any.url)}">Open ARK anywhere</a>` : ''}</div></div>
    </section>`;
  }
  const mv = homeMove();
  if (mv) H += `<section class="welcome frost"><h3>📌 One address for good</h3>
    <p>ARK is open at your PC's IP address, which your router can change — and a new address means setting the app up again. <b>${esc(mv.host)}</b> always finds your PC on home Wi-Fi. Your pairing moves with you.</p>
    ${state.pending.length ? '<p class="sub">Waiting for your last changes to sync first…</p>' : `<a class="btn sm btn-prominent" style="text-decoration:none" href="${esc(mv.url)}">Move to ${esc(mv.host)}</a>
    <p class="sub" style="margin-top:8px">Then Share → Add to Home Screen, and delete the old icon.</p>`}</section>`;

  if (gap !== null && gap >= 4) {
    H += `<section class="welcome frost">
      <h3>Welcome back 👋</h3>
      <p>${gap} days since your last entry. Nothing to catch up on — pick one small thing and the rest follows.
      ${(() => { const ds = v.workouts.map(w => w.date).sort(), wg = ds.length ? daysBetween(ds[ds.length - 1], t) : null;
        return wg !== null && wg >= 14 ? (wg === gap ? 'Workout targets start near 85% of last time — strength comes back fast.' : `${wg} days since you trained, so workout targets start near 85% of last time.`) : ''; })()}</p>
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <button class="btn sm btn-prominent" data-act="checkin">Log my day</button>
        <button class="btn sm btn-glass" data-act="weigh-sheet">Weigh in</button>
      </div></section>`;
  } else if (gap === null) {
    H += `<section class="welcome frost"><h3>You're connected</h3>
      <p>Everything you log here lands in ARK on your PC. Start with whatever is easiest today.</p></section>`;
  }

  // 2026-10-31/11-01 ("too many things on Today"; "remove the supplements and habits"): the day at a glance, your tasks
  // (with ARK's suggestions for the day under them), quick logging — and everything else as one line each on a single
  // card, a tap away. Habits live on Boards, supplements in Body Arch. Today's numbers are what you logged today.
  H += dayHero(v, t, done, total, weekSessions, pm, s);
  // 2026-12-21 ("too much to handle daily — make everything easier and faster"): everything logged daily in one sheet.
  const CI = checkinLine(v, t);
  H += `<button class="ci-go frost" data-act="checkin"><span class="ci-r">${ringSvg(CI.frac, '#2ee6a6', 44, 5, '')}${CI.n >= CI.of ? `<i>${icon('tick', 16, 3)}</i>` : ''}</span>
    <span class="tx"><b>Log my day</b><small>${CI.n ? CI.n + ' of ' + CI.of + ' done' : 'Sleep · food · supplements · habits'} · one place, one tap each</small></span><span class="go">${icon('chev', 16)}</span></button>`;

  /* ARK's suggestions for the day — each doable from here */
  const items = [];
  if (state.workout) {
    items.push(state.workout.edit
      ? { ic: 'pencil', c: C.train, t: 'Editing a past workout', st: fmtDay(state.workout.edit.date, { weekday: 'long', day: 'numeric', month: 'short' }) + ' · not saved yet', act: 'open-workout' }
      : { ic: 'dumbbell', c: C.train, t: 'Workout in progress', st: 'Tap to continue', act: 'open-workout' });
  } else if (!todays.length) {
    // The row starts the Train tab's plan, so it names that plan — it used to say "Back · Legs · Arms" and open a Pull day.
    const P = v.workouts.length ? planNow(v) : null;
    if (P && !P.rest && P.exercises.length) items.push({ ic: 'dumbbell', c: C.train, t: P.title, st: `Today's plan · ${P.sets} hard sets · ~${P.minutes} min`, act: 'start-suggested' });
     else if (!v.workouts.length) items.push({ ic: 'dumbbell', c: C.train, t: 'Log your first workout', st: 'Pick exercises as you go', act: 'start-empty' });
  }
  if (!(rb.sleep > 0)) items.push({ ic: 'moon', c: C.vitals, t: 'Log sleep & energy', st: 'Ten seconds — it drives your readiness', act: 'vitals-sheet' });
  if (new Date().getDay() === 0 && (v.workouts.length || Object.keys(v.habitLog).length)) items.push({ ic: 'chart', c: '#bf5af2', t: 'Your week in review', st: 'What you did, next to last week', act: 'review-sheet' });
  const goal = v.goals.filter(g => g.status === 'active').sort((a, b) => (a.priority || 2) - (b.priority || 2) || (a.due || '9').localeCompare(b.due || '9'))[0];
  if (goal) {
    const next = (goal.milestones || []).find(m => !m.done);
    const st = next ? 'Next: ' + next.t : goal.type === 'numeric' ? `${fmt1(goal.current || 0)} / ${fmt1(goal.target || 0)} ${goal.unit || ''}` : Math.round(L.goalProgress(goal, goal.habitRate) * 100) + '% there';
    items.push({ ic: 'target', c: C.goal, t: goal.title, st, act: 'tab', tab: 'grow', seg: 'goals' });
  }
  // A skill's last day is its last practice or the last time the rest of ARK saw you do it (sk.ev from the PC).
  const lastOf = x => { const p = x.last ? L.dayKey(new Date(x.last)) : ''; const e = (x.ev && x.ev.last) || ''; return p > e ? p : e; };
  const sk = v.skills.filter(x => x.status !== 'archived').sort((a, b) => lastOf(a).localeCompare(lastOf(b)))[0];
  if (sk) {
    const lk = lastOf(sk), d = lk ? daysBetween(lk, t) : null;
    if (d === null || d >= 1) items.push({ ic: 'sprout', c: C.practice, t: 'Practice ' + sk.name,
      st: (d === null ? 'Not practiced yet' : d === 1 ? 'Last: yesterday' : 'Last: ' + d + ' days ago'), act: 'practice-sheet', skill: sk.id });
  }
  H += tasksCard(v, t, items);

  H += `<div class="sec"><h2>Quick log</h2></div><section class="qrow">
    ${quick('weigh-sheet', 'scale', '#40c8e0', 'Weigh-in', lastWeightLabel(v))}
    ${quick('vitals-sheet', 'moon', '#7d7aff', 'Vitals', rb.sleep > 0 ? 'Logged' : 'Sleep · mood')}
    ${quick('meal-new', 'meat', '#ff7a7a', 'Meal', 'Protein · kcal')}
    ${quick('practice-sheet', 'timer', '#30d158', 'Practice', pm ? pm + ' min' : 'A session')}
    ${quick('note-sheet', 'note', '#ffb340', 'Note', 'Journal')}
  </section>`;
  H += `<div class="sec"><h2>More</h2></div>` + moreList(v, t);
  H += `<div class="foot" data-sync-label>${esc(syncLabel().text)}</div>`;
  return H;
}
/* ── Today's parts ── */
const READY = r => r >= 90 ? 'Elite condition' : r >= 80 ? 'Peak ready' : r >= 70 ? 'Good to train' : r >= 55 ? 'Train smart' : r >= 40 ? 'Go light' : 'Recover';
const readyCol = r => r == null ? 'var(--t3)' : r >= 80 ? '#30d158' : r >= 60 ? '#ffd60a' : r >= 40 ? '#ff9f0a' : '#ff453a';
/** Days in a row with at least one habit done (today counts once it has one) — the PC's habit streak. */
function dayStreak(v, t) {
  let n = 0;
  for (let i = 0; i < 365; i++) {
    const k = shiftDay(t, -i), any = Object.values(v.habitLog[k] || {}).some(Boolean);
    if (any) n++; else if (i > 0) break;
  }
  return n;
}
/** A day copied from the one before (logic/carry.ts) — drawn faint in the week. */
const copiedDay = (v, k) => !!(v.carry || {})[k];
/** The day at a glance: readiness (today's, else the last score dimmed and dated — never a made-up one) beside the rings. */
function dayHero(v, t, done, total, weekSessions, pm, s) {
  const r = v.readiness[t];
  let back = null; if (r == null) for (let i = 1; i <= 3 && back == null; i++) { const x = v.readiness[shiftDay(t, -i)]; if (x != null) back = { v: x, i }; }
  const rv = r != null ? r : back ? back.v : null, streak = dayStreak(v, t);
  const sub = r != null ? "From today's vitals" : back ? (back.i === 1 ? 'Yesterday' : back.i + ' days ago') + ' · log sleep to score today' : 'Log sleep or energy to score today';
  const wg = s.weeklyWorkouts || 3, pg = s.practiceMins || 30;
  return `<section class="card frost day-hero">
    <div class="dh-top">
      <div class="dh-rings">${ringsSvg([{ v: total ? done / total : 0, c: C.habits }, { v: weekSessions / wg, c: C.train }, { v: pm / pg, c: C.practice }], 118)}</div>
      <button class="dh-ready${r == null && back ? ' old' : ''}" data-act="vitals-sheet" style="--rc:${readyCol(rv)}" aria-label="Readiness ${rv ?? 'not scored'} — log vitals">
        <span class="eyebrow">Readiness</span><b class="num">${rv ?? '—'}</b><span class="l">${rv == null ? 'Not scored yet' : READY(rv)}</span><span class="s">${esc(sub)}</span>
      </button>
    </div>
    <div class="dh-leg">
      <button data-act="tab" data-tab="habits" style="--c:${C.habits}"><b class="num">${done}<small>/${total}</small></b><span>Habits</span></button>
      <button data-act="tab" data-tab="train" style="--c:${C.train}" aria-label="${weekSessions} of ${wg} workouts this week"><b class="num">${weekSessions}<small>/${wg}</small></b><span>Gym · week</span></button>
      <button data-act="practice-sheet" style="--c:${C.practice}"><b class="num">${pm}<small>/${pg}</small></b><span>Practice min</span></button>
    </div>
    ${streak > 1 ? `<div class="dh-streak">🔥 ${streak}-day habit streak${done ? '' : ' — tick one today to keep it'}</div>` : ''}
  </section>`;
}
/* ── Tasks (logic/tasks.ts), laid out like a Notion to-do database (2026-11-01: "upgrade the tasks list, inspiration
   from Notion"): a page title, views (To do · Starred · Done), square checkboxes, soft coloured property tags, an inline
   "+ New task" row, and a page per task for its status, priority and due date. On every device. ── */
let taskPop = '', taskOpen = null;
const TASK_VIEWS = [['open', 'To do', 'list'], ['starred', 'Starred', 'star'], ['done', 'Done', 'check']];
function dueTag(due, t) {
  if (!due) return '';
  const d = daysBetween(t, due);
  const txt = d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : d === -1 ? 'Yesterday' : fmtDay(due, { weekday: 'short', day: 'numeric', month: 'short' });
  return `<span class="tk-due ${d < 0 ? 'late' : d === 0 ? 'today' : d === 1 ? 'soon' : ''}">${icon('cal', 11)}${d < 0 ? 'Late · ' : ''}${txt}</span>`;
}
const tasksOf = v => (v.tasks || []).map(L.cleanTask).filter(Boolean);
/* Cleaner tasks (2026-12-21, "I don't like the UI and design, make something cleaner"): a plain title with one line of
   counts, a small segmented control, rows with a round check and one quiet line of details (due, ★), and an
   "Add a task" row. Same views, same task page, same events — only the look changed. ARK's suggestions fold
   to one line until you open them. */
function tasksCard(v, t, sugg) {
  const all = tasksOf(v), T = L.tasksForToday(all, t, iso => L.dayKey(new Date(iso)));
  const vw = state.settings.taskView || 'open';
  const done = all.filter(x => x.done).sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt)));
  const list = vw === 'done' ? done : vw === 'starred' ? T.open.filter(x => x.pri) : [...T.open, ...T.doneToday];
  const n = { open: T.open.length, starred: T.open.filter(x => x.pri).length, done: done.length };
  const hhmm = iso => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const row = x => {
    const dd = x.done ? L.dayKey(new Date(x.doneAt)) : '';
    const meta = (x.pri ? `<span class="tk-star" aria-label="Priority">${icon('star', 12)}</span>` : '')
      + (x.done ? `<span>${dd === t ? 'Done ' + hhmm(x.doneAt) : 'Done ' + fmtDay(dd, { day: 'numeric', month: 'short' })}</span>` : dueTag(x.due, t));
    return `<div class="tk-row${x.done ? ' done' : ''}${x.pri ? ' pri' : ''}${taskPop === x.id ? ' pop' : ''}">
      <button class="tk-ck" data-act="task-toggle" data-id="${esc(x.id)}" aria-pressed="${x.done}" aria-label="${esc(x.t)} — mark ${x.done ? 'not done' : 'done'}">${icon('tick', 13, 3.2)}</button>
      <button class="tk-t" data-act="task-open" data-id="${esc(x.id)}" aria-label="Open ${esc(x.t)}"><span class="tk-name">${esc(x.t)}</span>${meta ? `<span class="tk-meta">${meta}</span>` : ''}</button>
    </div>`;
  };
  const empty = vw === 'done' ? 'Nothing finished in the last two weeks.' : vw === 'starred' ? 'Nothing starred. Open a task to give it priority.' : 'All clear. Add a task — it shows on every device.';
  const sugOpen = state.settings.taskSug === true, S = sugg.slice(0, 4);
  const sub = vw === 'done' ? n.done + ' finished · last 2 weeks'
    : (n.open ? n.open + ' to do' : 'Nothing to do') + (T.doneToday.length ? ' · ' + T.doneToday.length + ' done today' : '') + (T.overdue ? ` · <b>${T.overdue} late</b>` : '');
  const out = `<section class="card frost tasks tk">
    <div class="tk-head"><h3>Tasks</h3><span class="tk-sub">${sub}</span></div>
    <div class="tk-seg" role="tablist">${TASK_VIEWS.map(([k, l]) => `<button class="${vw === k ? 'on' : ''}" role="tab" aria-selected="${vw === k}" data-act="task-view" data-v="${k}">${l}${n[k] ? `<small>${n[k]}</small>` : ''}</button>`).join('')}</div>
    <div class="tk-list">${list.length ? list.map(row).join('') : `<div class="tk-empty">${empty}</div>`}
    ${vw !== 'done' ? `<label class="tk-new"><span class="tk-plus">${icon('plus', 14, 2.4)}</span><input class="tk-in" data-task-in maxlength="140" placeholder="Add a task" enterkeyhint="done" autocomplete="off" aria-label="New task"><button class="tk-go" data-act="task-add">Add</button></label>` : ''}</div>
    ${S.length ? `<button class="tk-sugt${sugOpen ? ' open' : ''}" data-act="task-sug" aria-expanded="${sugOpen}"><span>${icon('bolt', 13)}ARK suggests</span><small>${S.length}</small>${icon('chev', 14)}</button>
      ${sugOpen ? `<div class="tk-sugs">${S.map(it => `<div class="tk-sug" style="--c:${it.c}"><button class="tk-s" ${it.act ? `data-act="${it.act}"` : 'disabled'} ${it.tab ? `data-tab="${it.tab}"` : ''} ${it.seg ? `data-seg="${it.seg}"` : ''} ${it.skill ? `data-skill="${esc(it.skill)}"` : ''}>
          <span class="ic">${icon(it.ic, 14)}</span><span class="tx"><b>${esc(it.t)}</b><small>${esc(it.st)}</small></span></button>
          <button class="tk-sadd" data-act="task-add-text" data-t="${esc(it.t)}" aria-label="Add “${esc(it.t)}” as a task">${icon('plus', 14, 2.4)}</button></div>`).join('')}</div>` : ''}` : ''}
  </section>`;
  taskPop = '';
  return out;
}
/** A task's own page — Notion style: the title, then its properties (status, priority, due), then delete. */
function taskSheet(id) {
  taskOpen = id;
  openSheet({
    id: 'task', title: '', onClose: saveTaskTitle,
    render: () => {
      const x = tasksOf(view()).find(y => y.id === id);
      if (!x) return '<div class="empty">This task was deleted.</div>';
      const t = today(), chip = (act, val, on, label, cls) => `<button class="nt-tag nt-chip ${cls}${on ? ' on' : ''}" data-act="${act}" data-id="${esc(id)}" data-v="${val}">${label}</button>`;
      const fd = k => fmtDay(k, { weekday: 'short', day: 'numeric', month: 'short' });
      return `<div class="nt-page">
        <div class="nt-picon">☑️</div>
        <textarea class="nt-ptitle" data-task-title rows="2" maxlength="140" aria-label="Task">${esc(x.t)}</textarea>
        <div class="nt-propsheet">
          <div class="nt-prop"><span class="k">${icon('check', 14)}Status</span><span class="v">${chip('task-status', 0, !x.done, 'Not started', 'gray')}${chip('task-status', 1, x.done, 'Done', 'green')}</span></div>
          <div class="nt-prop"><span class="k">${icon('star', 14)}Priority</span><span class="v">${chip('task-prio', 0, !x.pri, 'Normal', 'gray')}${chip('task-prio', 1, x.pri, 'Priority', 'yellow')}</span></div>
          <div class="nt-prop"><span class="k">${icon('cal', 14)}Due</span><span class="v">${chip('task-due', '', !x.due, 'None', 'gray')}${chip('task-due', t, x.due === t, 'Today', 'orange')}${chip('task-due', shiftDay(t, 1), x.due === shiftDay(t, 1), 'Tomorrow', 'blue')}${chip('task-due', shiftDay(t, 7), x.due === shiftDay(t, 7), 'In a week', 'purple')}
            <input type="date" class="nt-date" data-task-date value="${x.due || ''}" aria-label="Pick a due date"></span></div>
          <div class="nt-prop"><span class="k">${icon('timer', 14)}Created</span><span class="v nt-ro">${fd(L.dayKey(new Date(x.at)))}</span></div>
          ${x.done && x.doneAt ? `<div class="nt-prop"><span class="k">${icon('tick', 14)}Finished</span><span class="v nt-ro">${fd(L.dayKey(new Date(x.doneAt)))}</span></div>` : ''}
        </div>
        <button class="nt-delete" data-act="task-del" data-id="${esc(id)}">${icon('trash', 15)}Delete task</button>
      </div>`;
    },
  });
}
/** The title saves when the page closes (or on Enter). */
function saveTaskTitle() {
  const id = taskOpen; taskOpen = null;
  const el = document.querySelector('[data-sheet="task"] [data-task-title]'); if (!id || !el) return;
  const t = el.value.replace(/\s+/g, ' ').trim(), x = tasksOf(view()).find(y => y.id === id);
  if (x && t && t !== x.t) emit('task.set', { id, fields: { t } });
}
/** Typing in a task page: Enter saves the title; a picked date is the due date. */
export function onTaskInput(el, e) {
  if (el.matches('[data-task-title]') && e && e.key === 'Enter') { e.preventDefault(); const id = taskOpen; saveTaskTitle(); taskOpen = id; el.blur(); return true; }
  if (el.matches('[data-task-date]') && !e) { const id = taskOpen; if (id) emit('task.set', { id, fields: { due: el.value || null } }); return true; }
  return false;
}
/** The week: habit ring, a dot on training days, and that day's readiness (a copied day's is faint). */
function weekCard(v, t, total) {
  return `<section class="card frost"><div class="week">` +
    [6, 5, 4, 3, 2, 1, 0].map(i => {
      const k = shiftDay(t, -i), frac = total ? doneOn(v, k) / total : 0, rd = v.readiness[k];
      const trained = v.workouts.some(w => w.date === k);
      return `<div class="wd${i === 0 ? ' today' : ''}">${fmtDay(k, { weekday: 'narrow' })}
        ${ringSvg(frac, C.habits, 34, 5)}<span class="pip${trained ? ' on' : ''}"></span><b class="rd num${rd != null && copiedDay(v, k) ? ' c' : ''}" style="color:${readyCol(rd)}">${rd ?? '·'}</b></div>`;
    }).join('') + `</div><div class="wk-key"><span><i style="background:${C.habits}"></i>habits done</span><span><i style="background:var(--orange)"></i>trained</span><span>numbers: readiness${[6, 5, 4, 3, 2, 1, 0].some(i => copiedDay(v, shiftDay(t, -i))) ? ' · faint = copied from the day before' : ''}</span></div></section>
    <button class="btn btn-glass block" style="margin-top:12px" data-act="review-sheet">${icon('chart', 16)} The week in review</button>`;
}
/** Everything else on one card — a line each, a tap for the whole thing (2026-10-31: "too many things on Today"). */
function moreList(v, t) {
  const rows = [];
  const R = routineLine();
  if (R) rows.push(['today-sheet', 'routine', '#40c8e0', R.icon, R.name + ' routine', R.total ? R.done + ' of ' + R.total + ' steps' + (R.done >= R.total ? ' ✓' : '') : 'No steps yet']);
  const goals = (v.bioDefs || {}).goals || {}, F = L.fuelDay((v.bio || {})[t], { prot: goals.prot, cal: goals.cal });
  rows.push(['today-sheet', 'fuel', '#ff9f0a', '🍽', 'Fuel', Math.round(F.prot || 0) + ' / ' + (F.protGoal || '—') + ' g protein · ' + Math.round(F.cal || 0).toLocaleString('en-US') + ' kcal']);
  let ml = ''; try { ml = mindLine(); } catch (e) { ml = 'Focus and energy, estimated'; }
  rows.push(['today-mind', '', '#bf5af2', '🧠', 'Mind', ml]);
  const wk = [6, 5, 4, 3, 2, 1, 0].map(i => shiftDay(t, -i)), hd = wk.filter(k => doneOn(v, k) > 0).length, wo = v.workouts.filter(w => w.date >= wk[0] && w.date <= t).length;
  rows.push(['today-sheet', 'week', '#30d158', '📅', 'This week', hd + ' of 7 days with habits · ' + wo + ' workout' + (wo === 1 ? '' : 's')]);
  const J = (v.journal || [])[0];
  rows.push(['journal-sheet', '', '#ffb340', '📝', 'Journal', J ? J.text : 'Your notes, workouts and habit days']);
  const W = weatherLine();
  rows.push(W ? ['wx-sheet', '', '#64d2ff', W.icon, 'Weather', W.text] : ['wx-city', '', '#64d2ff', '⛅', 'Weather', "Set a place once — the day's weather and what it means for you"]);
  const h = v.health;
  rows.push(['health-sheet', '', '#ff375f', '❤️', 'Apple Health', h && h.ts ? 'Last import ' + ago(Date.parse(h.ts)) : 'Connect — sleep, HRV and steps feed readiness']);
  return `<section class="list frost more-today">${rows.map(([act, k, c, ic, title, sub]) => `<button class="li" data-act="${act}"${k ? ` data-k="${k}"` : ''} style="--c:${c}"><span class="ic">${esc(ic)}</span><span class="tx"><div class="tt">${esc(title)}</div><div class="st">${esc(sub)}</div></span><span class="chev">${icon('chev', 16)}</span></button>`).join('')}</section>`;
}
/** The "open anywhere" card shows on the PC-served copy once it is paired and nothing is waiting to sync. */
function mv0() { const a = anywhere(); return a && !state.pending.length && !(Date.now() - (state.settings.awLater || 0) < 14 * 864e5) ? a : null; }

const JICON = { log: '📝', win: '🏆', lesson: '🎓', idea: '💡' };
/** One journal line; `del` adds a delete button to notes (not to the PC's automatic entries). */
export function journalRow(e, del = false) {
  const ic = e.type === 'note' ? (JICON[e.cat] || '📝') : e.type === 'habit' ? '🔥' : e.type === 'habits' ? '✅' : e.type === 'skill' ? '⬡' : '◆';
  // Workouts and habit days come from their records (the PC reads them, nothing is stored): habit days have no time.
  const d = new Date(e.ts), when = isNaN(d) ? '' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + (e.dayOnly ? ' · from your habit log' : ' · ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
  const canDel = del && e.type === 'note' && (e.id != null || e.sid);
  return `<div class="jr${canDel ? ' del' : ''}"><span class="ic">${ic}</span><div><div class="tx">${esc(e.text)}</div><div class="when">${when}${e.src === 'phone' ? ' · 📱' : ''}</div></div>`
    + (canDel ? `<button class="circle sm" data-act="note-del" data-id="${esc(e.id ?? '')}" data-sid="${esc(e.sid || '')}" aria-label="Delete note">${icon('trash', 15)}</button>` : '') + `</div>`;
}
function quick(act, ic, c, title, sub) {
  return `<button class="qb" data-act="${act}" style="--c:${c}"><span class="qi">${icon(ic, 21)}</span><b>${esc(title)}</b><small>${esc(sub)}</small></button>`;
}
function lastWeightLabel(v) {
  const k = Object.keys(v.weights).sort().pop();
  return k ? `${fmt1(v.weights[k])} kg${k === today() ? ' · today' : ''}` : 'None yet';
}

/* ══════════════ HABITS ══════════════ */
const EFFECT_LBL = { sunlight: ['☀️', 'min light'], cold: ['🧊', 'min cold'], meditation: ['🧘', 'min calm'], walk: ['🚶', 'min walk'], mobility: ['🤸', 'min mobility'], sauna: ['🔥', 'min sauna'] };
export const effectText = e => e ? Object.keys(e).filter(k => e[k] > 0).map(k => (EFFECT_LBL[k] || ['', k])[0] + ' ' + e[k] + ' ' + (EFFECT_LBL[k] || ['', k])[1]).join(' · ') : '';
/** The habit (and day) just ticked: only that row plays the check animation, not every row on each redraw. */
let popKey = '';
export function renderHabits() {
  const v = view(), t = today();
  const done = doneOn(v, t), total = v.habits.length;
  let H = hdr(longDate(), 'Habits', syncButton() + `<button class="circle glass" data-act="habit-new" aria-label="New habit">${icon('plus', 20, 2.2)}</button>`);
  if (!total) return H + `<div class="card frost empty">No habits yet. Tap + to add one — it goes to ARK on your PC too.</div>`;
  const streaks = v.habits.map(h => ({ h, n: L.habitStreakOf(v.habitLog, h.id, t) })).sort((a, b) => b.n - a.n);
  H += `<section class="card frost row" style="gap:16px">
    ${ringSvg(done / total, C.habits, 72, 9, done)}
    <div style="flex:1;min-width:0"><div class="big num">${done}<small>of ${total} today</small></div>
      <div class="sub" style="margin-top:6px">${streaks[0] && streaks[0].n > 1 ? `🔥 Longest run now: ${esc(streaks[0].h.name)} · ${streaks[0].n} days` : 'Tap a circle to tick · a dot to fix a past day · the name to edit'}</div>
    </div></section>`;
  const order = Object.keys(PILLAR);
  const groups = {};
  v.habits.forEach(h => { (groups[h.pillar || 'custom'] = groups[h.pillar || 'custom'] || []).push(h); });
  Object.keys(groups).sort((a, b) => order.indexOf(a) - order.indexOf(b)).forEach(p => {
    const col = pillarColor(p, v);
    H += `<div class="grp-h">${esc((PILLAR[p] || PILLAR.custom)[0])}</div><section class="list frost">` + groups[p].map(h => {
      const on = !!(v.habitLog[t] && v.habitLog[t][h.id]);
      const n = L.habitStreakOf(v.habitLog, h.id, t);
      // Seven dots, the last one today: ticking the habit fills today's dot in the habit's colour too.
      const dots = [6, 5, 4, 3, 2, 1, 0].map(i => {
        const k = shiftDay(t, -i), d = !!(v.habitLog[k] && v.habitLog[k][h.id]);
        return `<button class="d7${d ? ' on' : ''}${i === 0 ? ' t' : ''}" data-act="habit" data-habit="${esc(h.id)}" data-day="${k}" data-done="${d ? 0 : 1}" aria-label="${esc(h.name)} ${i === 0 ? 'today' : 'on ' + fmtDay(k)}: ${d ? 'done' : 'not done'}"></button>`;
      }).join('');
      const pop = popKey === h.id + t ? ' pop' : '', eff = effectText(L.habitEffect(h));
      return `<div class="hb${on ? ' done' : ''}${pop}" style="--c:${col}">
        <button class="emo" data-act="habit-edit" data-id="${esc(h.id)}" aria-label="Edit ${esc(h.name)}">${esc(h.icon || '•')}</button>
        <div style="min-width:0"><button class="nm" data-act="habit-edit" data-id="${esc(h.id)}">${esc(h.name)}</button>
          <div class="meta">${dots}${n > 1 ? `<span class="strk">🔥 ${n}</span>` : ''}${eff ? `<span class="eff">${esc(eff)}</span>` : ''}</div></div>
        <button class="check${on ? ' on' : ''}" data-act="habit" data-habit="${esc(h.id)}" data-day="${t}" data-done="${on ? 0 : 1}" aria-label="${esc(h.name)} today" aria-pressed="${on}">${icon('tick', 20, 2.8)}</button>
      </div>`;
    }).join('') + `</section>`;
  });
  const hid = v.habitsHidden || [];
  if (hid.length) H += `<div class="grp-h">Hidden (${hid.length})</div><section class="list frost">${hid.map(h => `<div class="li"><span class="ic" style="--c:${pillarColor(h.pillar, v)}">${esc(h.icon || '•')}</span>
    <span class="tx"><div class="tt">${esc(h.name)}</div><div class="st">Not counted · its history is kept</div></span>
    <button class="btn sm btn-glass" data-act="habit-unhide" data-id="${esc(h.id)}">Show</button></div>`).join('')}</section>`;
  popKey = '';
  return H;
}

/** One skill in full — what each Grow row opens. */
function skillCardHtml(s, v, t) {
  const col = pillarColor(s.cat, v);
      const streak = L.streakFromDays(s.days, t);
      const next = (s.milestones || []).find(m => !m.done);
      const pips = s.kind === 'custom' ? `<span class="pips" style="--c:${col}">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= (s.level || 0) ? 'c' : i <= (s.target || 0) ? 't' : ''}"></i>`).join('')}</span>` : '';
  return `<section class="card frost" style="--c:${col}">
        <div class="row" style="margin-bottom:6px"><b style="font-size:1.05rem;flex:1;min-width:0">${esc(s.name)}</b>${pips}</div>
        ${s.kind === 'custom' ? `<div class="sub">${LEVELS[s.level || 0]} → ${LEVELS[s.target || 5]}</div>` : `<div class="sub">From the ARK tree</div>`}
        <div class="row num" style="gap:14px;margin:12px 0 4px;font-size:.88rem">
          <span><b>${s.count}</b> <span class="sub">session${s.count === 1 ? '' : 's'}</span></span><span><b>${fmtMins(s.mins)}</b></span>
          ${streak > 1 ? `<span style="color:var(--orange);font-weight:700">🔥 ${streak}</span>` : ''}
          <span class="spacer"></span><span class="sub">${s.last ? (L.dayKey(new Date(s.last)) === t ? 'today' : fmtDay(L.dayKey(new Date(s.last)), { day: 'numeric', month: 'short' })) : s.ev && s.ev.last ? fmtDay(s.ev.last, { day: 'numeric', month: 'short' }) : 'never'}</span></div>
        ${s.ev && s.ev.label ? `<div class="sub" style="margin-top:4px">In your records: ${esc(s.ev.label)}</div>` : ''}
        ${next ? `<div class="sub" style="margin:8px 0 2px"><span class="eyebrow" style="margin-right:6px">Next</span><span style="color:var(--t1)">${esc(next.t)}</span></div>` : ''}
        ${(s.milestones || []).length ? `<div style="margin-top:8px">${s.milestones.map((m, i) =>
          `<button class="ms${m.done ? ' on' : ''}" data-act="skill-ms" data-skill="${esc(s.id)}" data-i="${i}" data-done="${m.done ? 0 : 1}"><span class="mc">${m.done ? icon('tick', 14, 3) : ''}</span>${esc(m.t)}</button>`).join('')}</div>` : ''}
        ${s.kind === 'custom' ? `<div class="row" style="margin-top:10px;gap:10px"><span class="eyebrow" style="flex:1">Level · self-assessed</span>
          <button class="circle sm btn-glass" data-act="skill-level" data-skill="${esc(s.id)}" data-d="-1" ${(s.level || 0) <= 0 ? 'disabled' : ''} aria-label="Level down">${icon('minus', 15)}</button>
          <b style="min-width:92px;text-align:center;font-size:.86rem">${LEVELS[s.level || 0]}</b>
          <button class="circle sm btn-glass" data-act="skill-level" data-skill="${esc(s.id)}" data-d="1" ${(s.level || 0) >= 5 ? 'disabled' : ''} aria-label="Level up">${icon('plus', 15)}</button></div>` : ''}
        <button class="btn sm btn-tint" style="margin-top:12px;--accent:${col}" data-act="practice-sheet" data-skill="${esc(s.id)}">${icon('timer', 16)} Log practice</button>
      </section>`;
}
function skillSheet(id) {
  openSheet({ id: 'skill', title: '', render: () => { const v = view(), s = v.skills.find(x => x.id === id); return s ? skillCardHtml(s, v, today()) : '<div class="empty">This skill is gone.</div>'; } });
}

/* ══════════════ GROW ══════════════ */
const LEVELS = ['Untrained', 'Novice', 'Competent', 'Proficient', 'Advanced', 'Expert'];
export function renderGrow() {
  const v = view(), t = today(), seg = state.growSeg || 'skills';
  let H = hdr(longDate(), 'Grow', syncButton());
  H += `<div class="seg" style="margin-bottom:16px">
    <button class="${seg === 'skills' ? 'on' : ''}" data-act="grow-seg" data-seg="skills">Skills</button>
    <button class="${seg === 'tree' ? 'on' : ''}" data-act="grow-seg" data-seg="tree">Tree</button>
    <button class="${seg === 'goals' ? 'on' : ''}" data-act="grow-seg" data-seg="goals">Goals</button>
    <button class="${seg === 'books' ? 'on' : ''}" data-act="grow-seg" data-seg="books">Books</button>
    <button class="${seg === 'lab' ? 'on' : ''}" data-act="grow-seg" data-seg="lab">Lab</button></div>`;
  if (seg === 'books') return H + renderBooks();
  if (seg === 'lab') return H + renderLab();

  if (seg === 'tree') {
    const tree = v.tree || [];
    if (!tree.length) return H + `<div class="card frost empty">The skill tree appears after the first sync with ARK on your PC.</div>`;
    return H + tree.map(p => {
      const done = p.skills.filter(s => s.status === 'done').length, prog = p.skills.filter(s => s.status === 'prog').length;
      return `<section class="tree-p frost" style="--pc:${p.color}"><div class="ph"><span class="dot"></span>${esc(String(p.name).split(' — ')[0])}
        <span class="k">${done}/${p.skills.length} activated${prog ? ' · ' + prog + ' training' : ''}</span></div>
        ${p.skills.slice().sort((a, b) => a.phase - b.phase).map(s => `<div class="tr"><div><div class="nm">${esc(s.name)}</div><div class="p2">PHASE ${s.phase}</div></div>
          <div class="tri">${[['none', 'None'], ['prog', 'Training'], ['done', 'Activated']].map(o =>
            `<button class="${s.status === o[0] ? 'on ' + o[0] : ''}" data-act="tree-set" data-skill="${esc(s.id)}" data-status="${o[0]}">${o[1]}</button>`).join('')}</div></div>`).join('')}
      </section>`;
    }).join('');
  }

  if (seg === 'skills') {
    const sk = v.skills.filter(s => s.status !== 'archived');
    const add = `<button class="btn btn-tint block" style="--accent:#bf5af2;margin-bottom:12px" data-act="skill-new">${icon('plus', 17)} New skill</button>`;
    if (!sk.length) return H + add + `<div class="card frost empty">No skills in play yet. Add one above, or mark a tree skill as Training.</div>`;
    // 2026-12-21: one line per skill (the whole card is a tap away) — 13 tall cards made Grow a long scroll.
    return H + add + `<section class="list frost sk-list">` + sk.map(s => {
      const col = pillarColor(s.cat, v), streak = L.streakFromDays(s.days, t);
      const lk = s.last ? L.dayKey(new Date(s.last)) : '', ev = (s.ev && s.ev.last) || '', last = lk > ev ? lk : ev;
      const when = last ? (last === t ? 'today' : fmtDay(last, { day: 'numeric', month: 'short' })) : '';
      const stat = s.count ? s.count + ' session' + (s.count === 1 ? '' : 's') + ' · ' + fmtMins(s.mins) : s.ev && s.ev.label ? s.ev.label : 'Not practiced yet';
      return `<div class="sk-row" style="--c:${col}"><button class="sk-main" data-act="skill-open" data-skill="${esc(s.id)}"><span class="sk-dot"></span>
          <span class="tx"><b>${esc(s.name)}</b><small>${esc(stat)}${when ? ' · ' + esc(when) : ''}${streak > 1 ? ' · 🔥 ' + streak : ''}</small></span></button>
        <button class="sk-go" data-act="practice-sheet" data-skill="${esc(s.id)}" aria-label="Log practice: ${esc(s.name)}">${icon('timer', 17)}</button></div>`;
    }).join('') + `</section>`;
  }

  const act = v.goals.filter(g => g.status === 'active').sort((a, b) => (a.priority || 2) - (b.priority || 2));
  const other = v.goals.filter(g => g.status !== 'active' && g.status !== 'archived');
  const addG = `<button class="btn btn-tint block" style="--accent:#bf5af2;margin-bottom:12px" data-act="goal-new">${icon('plus', 17)} New goal</button>`;
  if (!act.length && !other.length) return H + addG + `<div class="card frost empty">No goals yet. Add one above — it lands in ARK on your PC as well.</div>`;
  return H + addG + `<div class="stack">` + act.concat(other).map(g => {
    const col = pillarColor(g.cat || 'life', v), p = L.goalProgress(g, g.habitRate);
    const due = g.due && g.status === 'active' ? (() => { const d = daysBetween(t, g.due); return d < 0 ? `<span class="tag" style="--c:#ff453a">${-d}d overdue</span>` : `<span class="tag" style="--c:${d <= 7 ? '#ffb340' : 'var(--t2)'}">${d === 0 ? 'today' : d + 'd left'}</span>`; })() : '';
    let ctrl = '';
    if (g.status === 'active' && g.type === 'numeric') ctrl = `<div class="stepper" style="justify-content:center;margin-top:12px">
      <button class="circle btn-glass" data-act="goal-step" data-goal="${esc(g.id)}" data-d="-1">${icon('minus', 18)}</button>
      <span class="val num">${fmt1(g.current || 0)}<small style="font-size:.8rem;color:var(--t3)"> / ${fmt1(g.target || 0)} ${esc(g.unit || '')}</small></span>
      <button class="circle btn-glass" data-act="goal-step" data-goal="${esc(g.id)}" data-d="1">${icon('plus', 18)}</button></div>`;
    if (g.status === 'active' && g.type === 'manual') ctrl = `<div class="stepper" style="justify-content:center;margin-top:12px">
      <button class="circle btn-glass" data-act="goal-step" data-goal="${esc(g.id)}" data-d="-5">${icon('minus', 18)}</button>
      <span class="val num">${Math.round(g.current || 0)}%</span>
      <button class="circle btn-glass" data-act="goal-step" data-goal="${esc(g.id)}" data-d="5">${icon('plus', 18)}</button></div>`;
    if (g.type === 'checklist') ctrl = `<div style="margin-top:8px">${(g.milestones || []).map((m, i) =>
      `<button class="ms${m.done ? ' on' : ''}" ${g.status === 'active' ? '' : 'disabled'} data-act="goal-ms" data-goal="${esc(g.id)}" data-i="${i}" data-done="${m.done ? 0 : 1}"><span class="mc">${m.done ? icon('tick', 14, 3) : ''}</span>${esc(m.t)}</button>`).join('')}</div>`;
    if (g.type === 'consistency') ctrl = `<div class="sub" style="margin-top:8px">Progress is your linked habit's 30-day rate.</div>`;
    return `<section class="card frost"${g.status !== 'active' ? ' style="opacity:.6"' : ''}>
      <div class="row" style="align-items:flex-start"><b style="font-size:1.05rem;flex:1;min-width:0">${esc(g.title)}</b>${due}${g.status === 'done' ? '<span class="tag" style="--c:#30d158">Done</span>' : g.status === 'paused' ? '<span class="tag">Paused</span>' : ''}</div>
      <div class="row" style="margin-top:12px;gap:10px"><div class="bar" style="flex:1;--c:${col}"><i style="width:${Math.round(p * 100)}%"></i></div><b class="num" style="font-size:.9rem">${Math.round(p * 100)}%</b></div>
      ${ctrl}
      ${g.status === 'active' ? `<div class="row" style="margin-top:14px;gap:8px"><button class="btn sm btn-tint" style="--accent:#30d158" data-act="goal-status" data-goal="${esc(g.id)}" data-status="done">${icon('tick', 15, 2.6)} Complete</button></div>` : ''}
    </section>`;
  }).join('') + `</div>`;
}

/* ══════════════ actions ══════════════ */
/** Vitals taps coalesce into one queued event per day while it is unsent. */
export function bioPatch(day, fields) {
  // A meal still waiting out its Undo is already counted in the total you are adding to: let it go first, or the PC
  // would set the total and then add the meal on top (2026-12-23).
  if ('prot' in fields || 'cal' in fields) state.pending.forEach(e => { if (e.hold && unsent(e) && /^meal\.(un)?eat$/.test(e.type) && e.data.day === day) e.hold = 0; });
  const last = state.pending[state.pending.length - 1];
  if (last && unsent(last) && last.type === 'bio.set' && last.data.day === day) {
    Object.assign(last.data.fields, fields); changed({ now: true }); scheduleSync(1500);
  } else emit('bio.set', { day, fields });
}
export const actions = {
  habit(d) {
    haptic();
    if (d.done === '1' && d.day === today()) popKey = d.habit + d.day;
    emit('habit.set', { habit: d.habit, day: d.day, done: d.done === '1' });
  },
  'bio-set'(d) {
    haptic();
    const t = today(), cur = (rawView().bio[t] || {})[d.f];   // a carried value is not "already set" — tapping it confirms it
    const val = Number(d.v);
    bioPatch(t, { [d.f]: cur === val ? null : val });
  },
  'bio-step'(d) {
    const t = today(), cur = Number((rawView().bio[t] || {})[d.f]) || 0;
    const next = Math.max(0, Math.round((cur + Number(d.d)) * 100) / 100);
    bioPatch(t, { [d.f]: next || null });
  },
  'grow-seg'(d) { state.growSeg = d.seg; changed(); },
  'task-add'() {
    const el = document.querySelector('[data-task-in]'), t = el ? el.value.replace(/\s+/g, ' ').trim() : '';
    if (!t) { if (el) el.focus(); return; }
    el.value = '';
    haptic();
    emit('task.add', { task: { id: 't' + uid(), t: t.slice(0, 140), at: new Date().toISOString(), done: false, pri: false, due: null } });
    requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector('[data-task-in]')?.focus()));
  },
  'task-toggle'(d) {
    const x = (view().tasks || []).find(y => y.id === d.id); if (!x) return;
    haptic(); if (!x.done) taskPop = x.id;
    emit('task.set', { id: x.id, fields: { done: !x.done } });
  },
  'task-view'(d) { haptic(); state.settings.taskView = d.v; changed({ now: true }); },
  'task-sug'() { state.settings.taskSug = state.settings.taskSug !== true; haptic(); changed({ now: true }); },
  'task-add-text'(d) { haptic(); emit('task.add', { task: { id: 't' + uid(), t: String(d.t || '').slice(0, 140), at: new Date().toISOString(), done: false, pri: false, due: today() } }); toast('Added to your tasks'); },
  'task-open'(d) { haptic(); taskSheet(d.id); },
  'task-status'(d) { haptic(); if (d.v === '1') taskPop = d.id; emit('task.set', { id: d.id, fields: { done: d.v === '1' } }); },
  'task-prio'(d) { haptic(); emit('task.set', { id: d.id, fields: { pri: d.v === '1' } }); },
  'task-due'(d) { haptic(); emit('task.set', { id: d.id, fields: { due: d.v || null } }); },
  'task-del'(d) {
    const s0 = topSheet(); if (s0 && s0.id === 'task') { taskOpen = null; closeSheet(s0); }
    emitUndoable('task.del', { id: d.id }, 'Task deleted');
  },
  'today-sheet'(d) {
    haptic();
    const T = { routine: ['Routine', () => routineCard()], fuel: ['Fuel', () => fuelCard(view())], week: ['This week', () => { const v = view(); return weekCard(v, today(), v.habits.length); }] }[d.k];
    if (T) openSheet({ id: 'today-' + d.k, title: T[0], render: T[1] });
  },
  'today-mind'() {
    const o = state.settings.baOpen || (state.settings.baOpen = { 'ba-scan': true }); o['ba-mind'] = true;
    document.querySelector('[data-act="tab"][data-tab="body"]')?.click();
    const go = () => { const el = document.getElementById('ba-mind'); if (el) window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - 70, behavior: 'instant' }); };
    [120, 450].forEach(ms => setTimeout(go, ms));
  },
  'aw-later'() { haptic(); state.settings.awLater = Date.now(); changed({ now: true }); toast('Hidden for two weeks'); },
  'skill-open'(d) { haptic(); skillSheet(d.skill); },
  'ca-recheck'() { haptic(); caState.trusted = null; checkCa().then(() => toast(caState.trusted ? 'Certificate trusted ✓' : 'Not trusted yet — finish the steps in Settings')); },
  'tree-set'(d) {
    const cur = ((view().tree || []).flatMap(p => p.skills).find(s => s.id === d.skill) || {}).status;
    if (cur === d.status) return;
    haptic(); emit('skill.status', { skill: d.skill, status: d.status });
    if (d.status === 'done') toast('⚡ Skill activated');
  },
  'skill-ms'(d) { haptic(); emit('skill.ms', { skill: d.skill, index: Number(d.i), done: d.done === '1' }); },
  'skill-level'(d) {
    const sk = view().skills.find(s => s.id === d.skill); if (!sk) return;
    const lv = Math.max(0, Math.min(5, (sk.level || 0) + Number(d.d)));
    if (lv === (sk.level || 0)) return;
    haptic(); emit('skill.level', { skill: d.skill, level: lv });
  },
  'goal-step'(d) {
    const g = view().goals.find(x => x.id === d.goal); if (!g) return;
    haptic(); emit('goal.set', { goal: g.id, current: Math.max(0, (Number(g.current) || 0) + Number(d.d)) });
  },
  'goal-ms'(d) { haptic(); emit('goal.ms', { goal: d.goal, index: Number(d.i), done: d.done === '1' }); },
  'goal-status'(d) {
    haptic(); emit('goal.status', { goal: d.goal, status: d.status });
    if (d.status === 'done') toast('◆ Goal completed', 'Undo', () => emit('goal.status', { goal: d.goal, status: 'active' }));
  },
};
