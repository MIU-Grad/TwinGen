// What the shift theatre shows (the Simulation step's 3D view, batch 8), worked out without any
// DOM so it can be tested. The numbers are read, never computed: the KPIs so far come from SimPy's
// own minute-by-minute timeline (sim/twinsim/timeline.py, twinsim-timeline v1), the cars out and
// scrapped so far are counted from the shift's log, the 30-shift numbers from results.json.
import { countUpTo } from '../sim/shiftStates.js';
import { cash, num, pct, signed } from './sim-model.js';

/** The kinds of shift the picker offers. */
export const WHICH = [
  { id: 'typical', label: 'Typical', hint: 'the shift closest to the 30-shift mean' },
  { id: 'worst', label: 'Worst', hint: 'the shift with the least good output' },
  { id: 'best', label: 'Best', hint: 'the shift with the most good output' },
];

/** A shift clock: 02:14:30, from the shift's start. */
export function clock(t, start = 0) {
  const s = Math.max(0, Math.floor(t - start));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((x) => String(x).padStart(2, '0')).join(':');
}

/** The seed of a typical, worst or best shift of a scenario (its 30 runs; the base case's when it has none). */
export function pickSeed(results, scenarioId = 'base', which = 'typical') {
  const scenario = results?.scenarios?.find((s) => s.id === scenarioId) ?? results?.scenarios?.find((s) => s.kind === 'base');
  const runs = scenario?.perRun ?? [];
  if (!runs.length) return 1;
  if (which === 'worst') return runs.reduce((a, b) => (b.output < a.output ? b : a)).seed;
  if (which === 'best') return runs.reduce((a, b) => (b.output > a.output ? b : a)).seed;
  const mean = scenario.kpis?.output?.mean ?? runs.reduce((sum, r) => sum + r.output, 0) / runs.length;
  return runs.reduce((a, b) => (Math.abs(b.output - mean) < Math.abs(a.output - mean) ? b : a)).seed;
}

/** Where a seed's shift stands among the 30: "typical", "worst", "best", or its rank. */
export function seedStanding(results, scenarioId, seed) {
  const scenario = results?.scenarios?.find((s) => s.id === scenarioId) ?? results?.scenarios?.find((s) => s.kind === 'base');
  const runs = [...(scenario?.perRun ?? [])].sort((a, b) => b.output - a.output);
  const at = runs.findIndex((r) => r.seed === seed);
  if (at < 0) return null;
  const which = WHICH.find((w) => pickSeed(results, scenarioId, w.id) === seed)?.id ?? null;
  return { which, rank: at + 1, of: runs.length, output: runs[at].output };
}

/** The last whole minute of the timeline at time t (−1 before the first minute ends). */
export function minuteAt(timeline, t) {
  const k = Math.floor((t - timeline.start) / timeline.step + 1e-9) - 1;
  return Math.min(timeline.series.t.length - 1, k);
}

/**
 * The overlay's numbers at time t: cars out and scrapped so far (counted from the log), the target
 * pace, and the KPIs so far (the timeline's last whole minute; 0 before the first).
 */
export function hudAt(timeline, states, t) {
  const s = timeline.series;
  const k = minuteAt(timeline, t);
  const read = (key) => (k >= 0 ? s[key][k] : null);
  const good = states ? countUpTo(states.exits, t) - countUpTo(states.exits, timeline.start - 1e-9) : read('good') ?? 0;
  const scrap = states ? countUpTo(states.scraps, t) - countUpTo(states.scraps, timeline.start - 1e-9) : read('scrap') ?? 0;
  // The target pace between two minutes, so the "ahead / behind" number moves smoothly.
  let pace = null;
  if (timeline.target) {
    const before = k >= 0 ? s.targetPace[k] : 0;
    const after = s.targetPace[Math.min(s.t.length - 1, k + 1)] ?? before;
    const from = k >= 0 ? s.t[k] : timeline.start;
    const to = s.t[Math.min(s.t.length - 1, k + 1)];
    pace = to > from ? before + (after - before) * Math.min(1, Math.max(0, (t - from) / (to - from))) : before;
  }
  return {
    t,
    good,
    scrap,
    pace,
    ahead: pace === null ? null : good - pace,
    oee: read('oee'),
    availability: read('availability'),
    performance: read('performance'),
    quality: read('quality'),
    downMinutes: read('downMinutes') ?? 0,
    contribution: read('contribution') ?? 0,
    planned: read('planned') ?? 0,
    inBreak: (timeline.events ?? []).some((e) => e.kind === 'break' && t >= e.start && t < e.end),
  };
}

/**
 * Each station's KPIs so far at time t, for the full-screen HUD: read from the timeline's
 * stationSeries (timeline.py: the station's own kpis.py numbers at the end of each minute; 0 or
 * null before the first minute, and for an older timeline without them), plus the breakdowns so
 * far and the one it is in now, from the timeline's events.
 */
export function stationsAt(timeline, t) {
  const k = minuteAt(timeline, t);
  const events = timeline.events ?? [];
  return (timeline.stations ?? []).map((s) => {
    const series = timeline.stationSeries?.[s.id];
    // Without stationSeries (a shift cached by an older server) every KPI is null, never a made-up 0.
    const read = (key) => (series ? (k >= 0 ? series[key]?.[k] ?? null : 0) : null);
    const downs = events.filter((e) => e.kind === 'down' && e.station === s.id && e.start <= t);
    const now = downs.find((e) => t < e.end);
    return {
      id: s.id,
      code: s.code ?? s.id,
      name: s.name ?? '',
      known: Boolean(series),
      units: read('units'),
      scrap: read('scrap'),
      oee: k >= 0 ? read('oee') : null,
      utilisation: k >= 0 ? read('utilisation') : null,
      downMinutes: read('downMinutes'),
      starved: k >= 0 ? read('starvedShare') : null,
      blocked: k >= 0 ? read('blockedShare') : null,
      stops: downs.length,
      breakdown: now ? { name: now.name, left: now.end - t } : null,
    };
  });
}

/** How many stations are in each state now: { working, starved, blocked, down, break, idle }. */
export function stateCounts(states) {
  const out = { working: 0, starved: 0, blocked: 0, down: 0, break: 0, idle: 0 };
  (states ?? []).forEach((s) => { out[s] = (out[s] ?? 0) + 1; });
  return out;
}

/** The moments worth marking on the timeline, each with its place (0–1) and words. */
export function markersOf(timeline, stations = []) {
  const span = timeline.end - timeline.start;
  const x = (t) => Math.min(1, Math.max(0, (t - timeline.start) / span));
  const code = (id) => stations.find((s) => s.id === id)?.code ?? timeline.stations?.find((s) => s.id === id)?.code ?? id;
  const out = [];
  (timeline.events ?? []).forEach((e) => {
    if (e.kind === 'break') out.push({ kind: 'break', t: e.start, end: e.end, x: x(e.start), w: x(e.end) - x(e.start), label: `${e.name}: ${clock(e.start, timeline.start)}–${clock(e.end, timeline.start)}` });
    else if (e.kind === 'down') out.push({ kind: 'down', t: e.start, end: e.end, station: e.station, x: x(e.start), w: x(e.end) - x(e.start), label: `${code(e.station)} down: ${e.name}, ${num((e.end - e.start) / 60, 1)} min` });
    else if (e.kind === 'scrap') out.push({ kind: 'scrap', t: e.t, station: e.station, x: x(e.t), label: `${code(e.station)} scrapped car ${e.unit}` });
    else if (e.kind === 'target') out.push({ kind: 'target', t: e.t, x: x(e.t), label: `${e.name} at ${clock(e.t, timeline.start)}` });
  });
  paceEvents(timeline).forEach((p) => out.push({ ...p, x: x(p.t) }));
  return out.sort((a, b) => a.t - b.t);
}

/**
 * When the output falls behind the target pace and when it catches up again (compared minute by
 * minute; changes closer than 10 minutes apart are one, the first 15 minutes are the line filling).
 */
export function paceEvents(timeline, { settle = 15, gap = 10 } = {}) {
  const s = timeline.series;
  if (!timeline.target) return [];
  const out = [];
  let ahead = null;
  for (let k = settle; k < s.t.length; k += 1) {
    const now = s.good[k] >= s.targetPace[k];
    if (ahead !== null && now !== ahead) {
      const last = out.at(-1);
      if (last && (s.t[k] - last.t) / 60 < gap) out.pop();
      else out.push({ kind: now ? 'pace-regained' : 'pace-lost', t: s.t[k], label: now ? `Back on target pace at ${clock(s.t[k], timeline.start)}` : `Behind target pace at ${clock(s.t[k], timeline.start)}: ${num(s.targetPace[k] - s.good[k])} cars short` });
    }
    ahead = now;
  }
  return out;
}

/** The next marker after t (a little before it, so you see it happen), or null. */
export function nextMarker(markers, t, { lead = 4 } = {}) {
  const next = markers.find((m) => m.kind !== 'pace-regained' && m.t - lead > t + 0.5);
  return next ? { ...next, at: Math.max(0, next.t - lead) } : null;
}

/** The "this shift" table: A, B and the difference so far, the scenario on screen first. */
export function shiftTable(a, b, currency = 'EUR') {
  const rows = [
    { key: 'good', label: 'Good cars', fmt: (v) => num(v), d: (v) => signed(v, 0), better: 1 },
    { key: 'scrap', label: 'Scrapped', fmt: (v) => num(v), d: (v) => signed(v, 0), better: -1 },
    { key: 'oee', label: 'OEE', fmt: (v) => pct(v), d: (v) => `${signed(v * 100, 1)} pt`, better: 1 },
    { key: 'availability', label: 'Availability', fmt: (v) => pct(v), d: (v) => `${signed(v * 100, 1)} pt`, better: 1 },
    { key: 'downMinutes', label: 'Minutes down', fmt: (v) => num(v, 1), d: (v) => signed(v, 1), better: -1 },
    { key: 'contribution', label: 'Contribution', fmt: (v) => cash(v, currency), d: (v) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${cash(Math.abs(v), currency)}`, better: 1 },
  ];
  return rows.map((r) => {
    const va = a?.[r.key];
    const vb = b?.[r.key];
    const has = (v) => v !== null && v !== undefined;
    const delta = has(va) && has(vb) ? vb - va : null;
    return {
      key: r.key, label: r.label, a: has(va) ? r.fmt(va) : '–', b: b ? (has(vb) ? r.fmt(vb) : '–') : null,
      delta: delta === null ? null : r.d(delta),
      tone: delta === null || Math.abs(delta) < 1e-9 ? 'same' : delta * r.better > 0 ? 'better' : 'worse',
    };
  });
}

/** Stations a scenario gives more machines than the 3D line has ("×2" badges): { index: '×2' }. */
export function capacityBadges(set = {}) {
  const out = {};
  Object.entries(set).forEach(([pointer, value]) => {
    const m = /^\/stations\/(\d+)\/resources\/[^/]+\/capacity$/.exec(pointer);
    if (m) out[Number(m[1])] = `×${value}`;
  });
  return out;
}

/** What the 3D line can't build exactly in a scenario, in words, or null. */
export function unbuildable(set = {}, stations = []) {
  const parts = [];
  Object.entries(set).forEach(([pointer, value]) => {
    const m = /^\/stations\/(\d+)\/(resources\/[^/]+\/capacity|phases\/)/.exec(pointer);
    if (!m) return;
    const code = stations[Number(m[1])]?.code ?? `station ${Number(m[1]) + 1}`;
    parts.push(m[2].startsWith('resources') ? `${value} ${code} machines` : `a faster ${code}`);
  });
  if (Object.keys(set).some((p) => p.startsWith('/belts/'))) parts.push('a different belt');
  return parts.length ? [...new Set(parts)].join(', ') : null;
}

/**
 * Where "Show me" jumps for a card or chart: the moment in a shift that explains it.
 *   output → the target reached (or the end); oee/breakdowns → the longest breakdown (at the
 *   bottleneck for OEE); bottleneck → when the stations before it are most blocked (its queue);
 *   scrap → the first scrapped car; station → that station's longest breakdown.
 */
export function momentFor(kind, timeline, { station = null } = {}) {
  const events = timeline.events ?? [];
  const downs = events.filter((e) => e.kind === 'down' && (station == null || e.station === station));
  const longest = (list) => list.reduce((a, b) => (!a || b.end - b.start > a.end - a.start ? b : a), null);
  const lead = (t, by = 6) => ({ t: Math.max(timeline.start, t - by) });
  switch (kind) {
    case 'output': {
      const reached = events.find((e) => e.kind === 'target');
      return reached ? { ...lead(reached.t, 20), why: 'The car that reaches the target' } : { t: Math.max(timeline.start, timeline.end - 120), why: 'The end of the shift: the target isn\'t reached' };
    }
    case 'oee':
    case 'breakdowns': {
      const pick = longest(kind === 'oee' ? events.filter((e) => e.kind === 'down' && e.station === timeline.bottleneck) : downs) ?? longest(events.filter((e) => e.kind === 'down'));
      return pick ? { ...lead(pick.start), station: pick.station, why: `The longest breakdown: ${pick.name}, ${num((pick.end - pick.start) / 60, 1)} min` } : null;
    }
    case 'station': {
      const pick = longest(downs);
      return pick ? { ...lead(pick.start), station, why: `Its longest breakdown: ${pick.name}` } : { t: timeline.start + 600, station, why: 'It never breaks down in this shift' };
    }
    case 'scrap': {
      const first = events.find((e) => e.kind === 'scrap');
      return first ? { ...lead(first.t, 10), station: first.station, why: `The first scrapped car (car ${first.unit})` } : null;
    }
    case 'bottleneck': {
      const at = timeline.stations.findIndex((s) => s.id === timeline.bottleneck);
      if (at <= 0) return { t: timeline.start + 600, station: timeline.bottleneck, why: 'The bottleneck at work' };
      let best = -1;
      let most = -1;
      timeline.series.t.forEach((_, k) => {
        const blocked = timeline.stations.slice(0, at).reduce((sum, s) => sum + (timeline.lanes[s.id]?.blocked[k] ?? 0), 0);
        if (blocked > most) { most = blocked; best = k; }
      });
      return { t: timeline.series.t[best] - timeline.step, station: timeline.bottleneck, why: 'The queue before the bottleneck: the stations before it are blocked' };
    }
    default:
      return null;
  }
}

/** The shift minute by minute as CSV (one row a minute; the KPIs so far and each station's shares). */
export function timelineCsv(timeline, name = timeline.scenario) {
  const s = timeline.series;
  const ids = timeline.stations.map((x) => x.id);
  const codes = timeline.stations.map((x) => x.code ?? x.id);
  const states = ['busy', 'starved', 'blocked', 'down'];
  const head = ['scenario', 'seed', 'minute', 'clock', 'good', 'scrap', 'target_pace', 'oee', 'availability', 'performance', 'quality', 'down_minutes', 'contribution', 'downtime_cost',
    ...codes.flatMap((c) => states.map((st) => `${c}_${st}`))];
  const rows = s.t.map((t, k) => [name, timeline.seed, k + 1, clock(t, timeline.start), s.good[k], s.scrap[k], s.targetPace[k], s.oee[k], s.availability[k], s.performance[k], s.quality[k], s.downMinutes[k], s.contribution[k], s.downtimeCost[k],
    ...ids.flatMap((id) => states.map((st) => timeline.lanes[id]?.[st]?.[k] ?? ''))]);
  return csv([head, ...rows]);
}

/** Two shifts on the same seed, side by side: the final KPIs and the difference. */
export function compareCsv(a, b, names = [a.scenario, b.scenario]) {
  const pick = (t) => ({ good: t.final.output.good, scrap: t.final.output.scrap, oee: t.final.oee.oee, availability: t.final.oee.availability, performance: t.final.oee.performance, quality: t.final.oee.quality, downtime_minutes: t.final.downtime.seconds / 60, contribution: t.final.money.contribution, downtime_cost: t.final.money.downtimeCost });
  const pa = pick(a);
  const pb = pick(b);
  return csv([['kpi', names[0], names[1], 'difference'], ...Object.keys(pa).map((k) => [k, pa[k], pb[k], round(pb[k] - pa[k])]), ['seed', a.seed, b.seed, '']]);
}

const round = (v) => (Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : v);
const cell = (v) => {
  const text = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
const csv = (rows) => `${rows.map((r) => r.map(cell).join(',')).join('\n')}\n`;

const escape = (text) => String(text ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * A one-page summary of the shift (and the comparison), as a printable HTML page: what ran, the
 * shift's KPIs, the difference, and the 30-shift verdict when there is one.
 */
export function summaryHtml({ line, a, b = null, aName, bName = null, verdict = null, currency = 'EUR', at = new Date() }) {
  const f = (t) => t?.final;
  const rows = [
    ['Good cars', (t) => num(f(t).output.good)],
    ['Scrapped', (t) => num(f(t).output.scrap)],
    ['Target', (t) => (f(t).output.target ? `${num(f(t).output.target)} (${f(t).output.hit ? 'reached' : 'missed'})` : '–')],
    ['OEE', (t) => pct(f(t).oee.oee)],
    ['Availability × performance × quality', (t) => `${pct(f(t).oee.availability)} × ${pct(f(t).oee.performance)} × ${pct(f(t).oee.quality)}`],
    ['Minutes down', (t) => num(f(t).downtime.seconds / 60, 1)],
    ['Contribution', (t) => cash(f(t).money.contribution, currency)],
  ];
  const head = `<tr><th></th><th>${escape(aName)}</th>${b ? `<th>${escape(bName)}</th>` : ''}</tr>`;
  const body = rows.map(([label, read]) => `<tr><td>${escape(label)}</td><td>${escape(read(a))}</td>${b ? `<td>${escape(read(b))}</td>` : ''}</tr>`).join('');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${escape(line)}: shift ${escape(a.seed)} summary</title>
<style>body{font:14px/1.5 system-ui,sans-serif;color:#15171a;max-width:760px;margin:40px auto;padding:0 24px}h1{font-size:22px;margin:0 0 4px}p.meta{color:#5b616b;margin:0 0 24px}
table{border-collapse:collapse;width:100%;margin:12px 0 24px}th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #e3e5e8}th{font-weight:600}td:not(:first-child),th:not(:first-child){text-align:right;font-variant-numeric:tabular-nums}
.verdict{border-left:3px solid #009999;padding:8px 14px;background:#f3f8f8}.foot{color:#5b616b;font-size:12px;margin-top:32px}@media print{body{margin:0}}</style></head><body>
<h1>${escape(line)}: one shift${b ? ', two settings' : ''}</h1>
<p class="meta">Shift on seed ${escape(a.seed)}${b ? ' (both on the same seed, so the difference is the change\'s alone)' : ''} · ${escape(clock(a.end, a.start))} long · written ${escape(at.toISOString().slice(0, 16).replace('T', ' '))}</p>
<table>${head}${body}</table>
${verdict ? `<p class="verdict"><strong>Over 30 shifts:</strong> ${escape(verdict)}</p>` : ''}
<p class="foot">Every number was computed by code from the line's SimPy model (twinsim: kpis.py and timeline.py); none was written by an agent.</p>
</body></html>`;
}
