/* ══════════════════════════════════════════════════════════════════════
   ARK Mobile — reads an Apple Health export on the phone (2026-12-21).

   Health app → your picture → Export All Health Data gives export.zip (or,
   unzipped in Files, export.xml). This worker streams it — the file can be
   hundreds of MB, so it is never read whole — and adds up one value per day
   for the fields ARK uses. Nothing leaves the phone from here; the page turns
   the result into ordinary health.import events.

   Apple Health keeps every source (iPhone, Watch, apps) separately, so the
   same steps appear twice. Health's own totals merge sources; here, for each
   day, the source with the most wins (sums), rates are averaged over all, and
   for sleep the source that recorded the most asleep time that night wins.
   ══════════════════════════════════════════════════════════════════════ */
'use strict';

const SUM = {
  HKQuantityTypeIdentifierStepCount: 'steps',
  HKQuantityTypeIdentifierActiveEnergyBurned: 'active',
  HKQuantityTypeIdentifierAppleExerciseTime: 'exmin',
  HKQuantityTypeIdentifierTimeInDaylight: 'daylight',
  HKQuantityTypeIdentifierDietaryEnergyConsumed: 'cal',
};
const AVG = {
  HKQuantityTypeIdentifierRestingHeartRate: 'rhr',
  HKQuantityTypeIdentifierHeartRateVariabilitySDNN: 'hrv',
  HKQuantityTypeIdentifierVO2Max: 'vo2',
  HKQuantityTypeIdentifierRespiratoryRate: 'resp',
};
const WEIGHT = 'HKQuantityTypeIdentifierBodyMass';
const SLEEP = 'HKCategoryTypeIdentifierSleepAnalysis';
const MINDFUL = 'HKCategoryTypeIdentifierMindfulSession';
const WANT = new Set([...Object.keys(SUM), ...Object.keys(AVG), WEIGHT, SLEEP, MINDFUL]);

/* "2026-12-20 07:12:33 +0100" → { day: '2026-12-20', ms: epoch, h: 7.2 } — the clock as it was where you were. */
function when(s) {
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2}):(\d{2}) ?([+-]\d{4})?/.exec(s || '');
  if (!m) return null;
  const off = m[5] ? (m[5][0] === '-' ? -1 : 1) * (Number(m[5].slice(1, 3)) * 60 + Number(m[5].slice(3))) : 0;
  const local = Date.UTC(+m[1].slice(0, 4), +m[1].slice(5, 7) - 1, +m[1].slice(8), +m[2], +m[3], +m[4]);
  return { day: m[1], local, ms: local - off * 60000, h: +m[2] + +m[3] / 60 };
}
const dayOfLocal = ms => new Date(ms).toISOString().slice(0, 10);   // `local` is wall-clock time stored as UTC
const attr = (tag, k) => { const i = tag.indexOf(' ' + k + '="'); if (i < 0) return null; const j = tag.indexOf('"', i + k.length + 3); return tag.slice(i + k.length + 3, j); };

function makeAcc() {
  return {
    sum: {},     // field → day → source → total
    avg: {},     // field → day → [sum, n]
    weight: {},  // day → { ms, kg }
    sleep: {},   // wake day → source → { asleep, deep, rem, start, end }
    mindful: {}, // day → source → minutes
    records: 0, first: null, last: null,
  };
}
function add(acc, tag) {
  const type = attr(tag, 'type');
  if (!type || !WANT.has(type)) return;
  const src = attr(tag, 'sourceName') || '?';
  const a = when(attr(tag, 'startDate')), b = when(attr(tag, 'endDate'));
  if (!a) return;
  acc.records++;
  if (!acc.first || a.day < acc.first) acc.first = a.day;
  if (!acc.last || a.day > acc.last) acc.last = a.day;
  if (type === SLEEP) {
    const v = attr(tag, 'value') || '';
    if (!b || !/Asleep/.test(v)) return;                // in bed and awake are not sleep
    const hrs = (b.ms - a.ms) / 3600e3; if (!(hrs > 0 && hrs < 16)) return;
    // A night belongs to the day you woke up: shift the end by 6 h so a segment ending 23:50 counts for the next day.
    const day = dayOfLocal(b.local + 6 * 3600e3);
    const n = ((acc.sleep[day] = acc.sleep[day] || {})[src] = acc.sleep[day][src] || { asleep: 0, deep: 0, rem: 0, start: null, end: null });
    n.asleep += hrs;
    if (/Deep/.test(v)) n.deep += hrs; else if (/REM/.test(v)) n.rem += hrs;
    if (!n.start || a.ms < n.start.ms) n.start = a; if (!n.end || b.ms > n.end.ms) n.end = b;
    return;
  }
  if (type === MINDFUL) {
    if (!b) return; const min = (b.ms - a.ms) / 60000; if (!(min > 0 && min < 600)) return;
    const d = (acc.mindful[a.day] = acc.mindful[a.day] || {}); d[src] = (d[src] || 0) + min; return;
  }
  let q = Number(attr(tag, 'value')); if (!isFinite(q)) return;
  const unit = (attr(tag, 'unit') || '').toLowerCase();
  if (type === WEIGHT) {
    const kg = /lb/.test(unit) ? q * 0.45359237 : /^g$/.test(unit) ? q / 1000 : q;
    const w = acc.weight[a.day]; if (!w || a.ms >= w.ms) acc.weight[a.day] = { ms: a.ms, kg };
    return;
  }
  if (SUM[type]) {
    if (type === 'HKQuantityTypeIdentifierActiveEnergyBurned' || type === 'HKQuantityTypeIdentifierDietaryEnergyConsumed') { if (/kj/.test(unit)) q = q / 4.184; }
    if (/^(s|sec)$/.test(unit)) q = q / 60; else if (/^(h|hr)$/.test(unit)) q = q * 60;
    const f = SUM[type], d = ((acc.sum[f] = acc.sum[f] || {})[a.day] = acc.sum[f][a.day] || {});
    d[src] = (d[src] || 0) + q; return;
  }
  if (AVG[type]) {
    const f = AVG[type], d = ((acc.avg[f] = acc.avg[f] || {})[a.day] = acc.avg[f][a.day] || [0, 0]);
    d[0] += q; d[1]++;
  }
}
const hm = w => String(Math.floor(w.h)).padStart(2, '0') + ':' + String(Math.round((w.h % 1) * 60) % 60).padStart(2, '0');
/* One flat Shortcut-style object per day, in the names healthPatch() already reads. */
function finish(acc) {
  const days = {};
  const at = d => (days[d] = days[d] || { date: d });
  const best = o => Math.max(...Object.values(o));
  Object.entries(acc.sum).forEach(([f, byDay]) => Object.entries(byDay).forEach(([d, bySrc]) => {
    const v = best(bySrc), k = { steps: 'steps', active: 'activeEnergy', exmin: 'exerciseMinutes', daylight: 'daylightMinutes', cal: 'dietaryEnergy' }[f];
    if (v > 0) at(d)[k] = Math.round(v);
  }));
  Object.entries(acc.avg).forEach(([f, byDay]) => Object.entries(byDay).forEach(([d, [s, n]]) => {
    const k = { rhr: 'restingHR', hrv: 'hrv', vo2: 'vo2max', resp: 'respiratoryRate' }[f];
    at(d)[k] = Math.round(s / n * 10) / 10;
  }));
  Object.entries(acc.weight).forEach(([d, w]) => { at(d).weight = Math.round(w.kg * 10) / 10; });
  Object.entries(acc.mindful).forEach(([d, bySrc]) => { at(d).mindfulMinutes = Math.round(best(bySrc)); });
  Object.entries(acc.sleep).forEach(([d, bySrc]) => {
    const n = Object.values(bySrc).sort((x, y) => y.asleep - x.asleep)[0];
    if (!n || n.asleep < 0.5) return;
    const o = at(d);
    o.sleep = Math.round(n.asleep * 100) / 100;
    if (n.deep) o.deepSleepMinutes = Math.round(n.deep * 60);
    if (n.rem) o.remSleepMinutes = Math.round(n.rem * 60);
    o.bedtime = hm(n.start); o.wakeTime = hm(n.end);
  });
  return Object.values(days).sort((x, y) => (x.date < y.date ? -1 : 1));
}

/* ── zip: find export.xml in the central directory (zip64 too — big exports are over 4 GB) ── */
async function zipEntry(file) {
  const tailLen = Math.min(file.size, 70000);
  const tail = new DataView(await file.slice(file.size - tailLen).arrayBuffer());
  let eocd = -1;
  for (let i = tailLen - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('This is not a zip file');
  let cdSize = tail.getUint32(eocd + 12, true), cdOff = tail.getUint32(eocd + 16, true);
  if (cdOff === 0xffffffff || cdSize === 0xffffffff) {
    const loc = eocd - 20;
    if (loc >= 0 && tail.getUint32(loc, true) === 0x07064b50) {
      const e64 = Number(tail.getBigUint64(loc + 8, true));
      const r = new DataView(await file.slice(e64, e64 + 56).arrayBuffer());
      cdSize = Number(r.getBigUint64(40, true)); cdOff = Number(r.getBigUint64(48, true));
    }
  }
  const cd = new DataView(await file.slice(cdOff, cdOff + cdSize).arrayBuffer());
  const dec = new TextDecoder();
  for (let p = 0; p + 46 <= cd.byteLength && cd.getUint32(p, true) === 0x02014b50;) {
    const method = cd.getUint16(p + 10, true);
    let comp = cd.getUint32(p + 20, true), size = cd.getUint32(p + 24, true), local = cd.getUint32(p + 42, true);
    const nl = cd.getUint16(p + 28, true), xl = cd.getUint16(p + 30, true), cl = cd.getUint16(p + 32, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nl));
    if (/(^|\/)export\.xml$/.test(name)) {
      // zip64 extra field: the sizes and offset that did not fit, in this order
      for (let x = p + 46 + nl; x < p + 46 + nl + xl;) {
        const id = cd.getUint16(x, true), len = cd.getUint16(x + 2, true);
        if (id === 1) { let q = x + 4;
          if (size === 0xffffffff) { size = Number(cd.getBigUint64(q, true)); q += 8; }
          if (comp === 0xffffffff) { comp = Number(cd.getBigUint64(q, true)); q += 8; }
          if (local === 0xffffffff) { local = Number(cd.getBigUint64(q, true)); } }
        x += 4 + len;
      }
      const lh = new DataView(await file.slice(local, local + 30).arrayBuffer());
      const start = local + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
      return { method, start, comp, size };
    }
    p += 46 + nl + xl + cl;
  }
  throw new Error('No export.xml in this zip — pick the file the Health app exported');
}

async function read(file) {
  let stream, total;
  if (/\.xml$/i.test(file.name) || file.type === 'text/xml') { stream = file.stream(); total = file.size; }
  else {
    const e = await zipEntry(file);
    if (e.method !== 0 && e.method !== 8) throw new Error('Unknown zip compression');
    if (e.method === 8 && typeof DecompressionStream === 'undefined') throw new Error('This iOS is too old to unzip here — unzip it in Files and pick export.xml');
    // progress follows the compressed bytes read
    let got = 0, lastP = 0;
    const count = new TransformStream({ transform(ch, ctl) { got += ch.byteLength; ctl.enqueue(ch);
      const now = Date.now(); if (now - lastP > 250) { lastP = now; postMessage({ progress: Math.min(0.99, got / e.comp) }); } } });
    stream = file.slice(e.start, e.start + e.comp).stream().pipeThrough(count);
    if (e.method === 8) stream = stream.pipeThrough(new DecompressionStream('deflate-raw'));
    total = 0;   // progress is reported by `count`
  }
  const acc = makeAcc(), reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '', seen = 0, lastPost = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += value; seen += value.length;
    let i = 0;
    for (;;) {
      const s = buf.indexOf('<Record ', i); if (s < 0) { i = Math.max(i, buf.length - 8); break; }
      const e = buf.indexOf('>', s); if (e < 0) { i = s; break; }
      add(acc, buf.slice(s, e)); i = e + 1;
    }
    buf = buf.slice(i);
    const now = Date.now();
    if (total && now - lastPost > 250) { lastPost = now; postMessage({ progress: Math.min(0.99, seen / total) }); }
  }
  return { days: finish(acc), records: acc.records, first: acc.first, last: acc.last };
}

if (typeof self !== 'undefined') self.onmessage = async e => {
  try { postMessage({ done: await read(e.data.file) }); }
  catch (err) { postMessage({ error: String(err && err.message || err) }); }
};
if (typeof module !== 'undefined') module.exports = { makeAcc, add, finish, when };
