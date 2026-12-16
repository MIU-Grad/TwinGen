// What the Simulation step shows (step 5; simulation crew batch 7), worked out from the server's
// view(build).simulation without any DOM, so it can be tested. Every number here is read from
// results.json (sim/FORMAT.md): the page never computes a KPI, only picks, rounds and lays out.

/** A number as the page writes it: whole units with separators, else `digits` decimals. */
export function num(value, digits = 0) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '–';
  return Number(value).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** A share (0.926) as a percentage ("92.6 %"). */
export const pct = (share, digits = 1) => (share === null || share === undefined ? '–' : `${num(share * 100, digits)} %`);

const SYMBOL = { EUR: '€', USD: '$', GBP: '£' };
/** Money in the line's currency: €8,155 or 8,155 EGP. */
export function cash(value, currency = 'EUR', digits = 0) {
  if (value === null || value === undefined) return '–';
  const sign = value < 0 ? '−' : '';
  const amount = num(Math.abs(value), digits);
  return SYMBOL[currency] ? `${sign}${SYMBOL[currency]}${amount}` : `${sign}${amount} ${currency}`;
}

/** A signed difference: +427.6 or −3.2. */
export const signed = (value, digits = 1) => (value === null || value === undefined ? '–' : `${value > 0 ? '+' : value < 0 ? '−' : '±'}${num(Math.abs(value), digits)}`);

/** A signed amount of money: +€2,095. */
export const signedCash = (value, currency) => `${value > 0 ? '+' : value < 0 ? '−' : '±'}${cash(Math.abs(value), currency)}`;

/** The base case of an experiment's results. */
export const baseOf = (results) => results?.scenarios?.find((s) => s.kind === 'base') ?? null;

/** A station's code from its id (ST3), as the page names stations. */
export const codeOf = (stations, id) => stations?.find((s) => s.id === id)?.code ?? id ?? '–';

/**
 * The KPI cards of the base case: what a shift makes against its target, OEE as its three
 * factors, the money, what breakdowns cost, and the bottleneck.
 */
export function simCards(results, stations) {
  const base = baseOf(results);
  if (!base) return [];
  const k = base.kpis;
  const currency = results.economics.currency;
  const target = results.target?.perShift ?? null;
  const bottleneck = results.bottleneck;
  const share = base.stations?.[bottleneck]?.bottleneckShare?.mean ?? null;
  return [
    {
      id: 'output', label: 'Good output a shift', value: num(k.output.mean), unit: 'units',
      range: `95 % range ${num(k.output.low)}–${num(k.output.high)}`,
      note: target ? `Target ${num(target)}${results.target.assumed ? ' (assumed)' : ''}: ${pct(k.hit.mean, 0)} of shifts reach it` : null,
      tone: target ? (k.hit.mean >= 0.9 ? 'good' : k.hit.mean >= 0.5 ? 'warn' : 'bad') : null,
    },
    {
      id: 'oee', label: 'OEE at the bottleneck', value: pct(k.oee.mean), unit: '',
      range: `95 % range ${pct(k.oee.low)}–${pct(k.oee.high)}`,
      note: `Availability ${pct(k.availability.mean)} × performance ${pct(k.performance.mean)} × quality ${pct(k.quality.mean)}`,
    },
    {
      id: 'contribution', label: 'Contribution a shift', value: cash(k.contribution.mean, currency), unit: '',
      range: `95 % range ${cash(k.contribution.low, currency)}–${cash(k.contribution.high, currency)}`,
      note: `${cash(results.week?.contribution?.mean, currency)} a week (${results.shiftsPerWeek} shifts)${results.economics.assumed ? ', rates assumed' : ''}`,
    },
    {
      id: 'breakdowns', label: 'What breakdowns cost', value: cash(results.breakdownCost?.moneyPerShift, currency), unit: 'a shift',
      range: `${num(results.breakdownCost?.unitsPerShift?.mean, 1)} units lost, ${num(k.downtimeMinutes.mean, 1)} min down a shift`,
      note: `${cash(results.breakdownCost?.moneyPerWeek, currency)} a week: lost margin and downtime cost, against the run without breakdowns`,
    },
    {
      id: 'bottleneck', label: 'Bottleneck', value: codeOf(stations, bottleneck), unit: '',
      range: share !== null ? `limits the line ${pct(share, 0)} of the time` : null,
      note: stations?.find((s) => s.id === bottleneck)?.name ?? null,
    },
  ];
}

/**
 * Where the bottleneck's capacity went (sim/KPIS.md, losses): its capacity, each loss taken
 * off in turn, and the good output left. Each row has `from` and `to` on one scale (units).
 */
export function lossSteps(results) {
  const k = baseOf(results)?.kpis;
  if (!k) return null;
  const losses = [
    ['Breakdowns', k.lossBreakdowns.mean, 'the bottleneck was down'],
    ['Starved', k.lossStarved.mean, 'it had nothing to take'],
    ['Blocked', k.lossBlocked.mean, 'the belt after it was full'],
    ['Speed', k.lossSpeed.mean, 'cycles slower than ideal'],
    ['After the bottleneck', k.lossAfterBottleneck.mean, 'scrap at or after it, units still on their way'],
  ];
  const capacity = k.output.mean + losses.reduce((sum, [, value]) => sum + value, 0);
  let level = capacity;
  const rows = [{ name: 'Capacity', kind: 'total', from: 0, to: capacity, value: capacity, why: 'planned time ÷ the bottleneck\'s ideal cycle' }];
  losses.forEach(([name, value, why]) => {
    rows.push({ name, kind: 'loss', from: level - value, to: level, value, why });
    level -= value;
  });
  rows.push({ name: 'Good output', kind: 'good', from: 0, to: k.output.mean, value: k.output.mean, why: 'what came out good' });
  return { capacity, rows };
}

/** Each shift's good output (the 30 runs), sorted, with whether it reached the target. */
export function shiftStrip(results) {
  const base = baseOf(results);
  if (!base?.perRun?.length) return null;
  const target = results.target?.perShift ?? null;
  const points = base.perRun.map((run) => ({ seed: run.seed, output: run.output, hit: target === null || run.output >= target }));
  const values = points.map((p) => p.output).concat(target ?? []);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = Math.max(1, (hi - lo) * 0.08);
  return { points, target, min: Math.floor(lo - pad), max: Math.ceil(hi + pad), hits: points.filter((p) => p.hit).length, mean: base.kpis.output.mean };
}

/** The station table of the base case, in line order. */
export function stationRows(results, stations) {
  const base = baseOf(results);
  if (!base) return [];
  return (stations ?? []).filter((s) => base.stations[s.id]).map((s) => {
    const row = base.stations[s.id];
    return {
      id: s.id, code: s.code, name: s.name, bottleneck: s.id === results.bottleneck,
      utilisation: row.utilisation.mean, starved: row.starvedShare.mean, blocked: row.blockedShare.mean,
      downMinutes: row.downMinutes.mean, stops: row.stops.mean, oee: row.oee.mean, bottleneckShare: row.bottleneckShare?.mean ?? 0,
    };
  });
}

/** The breakdown causes, longest first, as minutes down a shift. */
export function downtimeRows(results, stations) {
  const base = baseOf(results);
  return (base?.downtime ?? []).map((d) => ({ code: codeOf(stations, d.station), cause: d.cause, minutes: d.minutes.mean, low: d.minutes.low, high: d.minutes.high, stops: d.stops.mean }))
    .sort((a, b) => b.minutes - a.minutes);
}

/**
 * A scenario against the base case (an investment, a what-if, the analyst's): its output, the
 * paired gain with its 95 % range, the change in %, the contribution's gain, the payback.
 */
export function versus(scenario, base, currency) {
  if (!scenario?.vsBase) return null;
  const gain = scenario.vsBase.output;
  const money = scenario.vsBase.contribution;
  const before = base?.kpis?.output?.mean ?? null;
  const significant = gain.low > 0 || gain.high < 0;
  return {
    id: scenario.id, name: scenario.name, kind: scenario.kind,
    output: scenario.kpis.output.mean,
    gain: gain.mean, low: gain.low, high: gain.high,
    change: before ? (gain.mean / before) * 100 : null,
    contribution: money ? { mean: money.mean, low: money.low, high: money.high } : null,
    payback: scenario.payback ?? null,
    price: scenario.price ?? null,
    verdict: !significant ? 'same' : gain.mean > 0 ? 'better' : 'worse',
    text: !significant
      ? `No clear change: ${signed(gain.mean)} units a shift, and the 95 % range (${signed(gain.low)} to ${signed(gain.high)}) includes 0.`
      : `${signed(gain.mean)} units a shift (${signed(gain.low)} to ${signed(gain.high)}), ${signed(before ? (gain.mean / before) * 100 : 0)} %${money ? `; ${signedCash(money.mean, currency)} contribution a shift` : ''}.`,
  };
}

/** The investments of an overview, each against the base case. */
export function investmentRows(results) {
  const base = baseOf(results);
  return (results?.scenarios ?? []).filter((s) => s.kind === 'investment').map((s) => versus(s, base, results.economics.currency));
}

/** "Play in 3D": the twin's address that plays a run of this scenario (?simlog=, src/sim/address.js). */
export function playHref(line, buildId, scenario = 'base', seed = 1) {
  const log = `/agent-api/builds/${encodeURIComponent(buildId)}/sim/log?scenario=${encodeURIComponent(scenario)}&seed=${seed}`;
  return `/?scene=${encodeURIComponent(line)}&simlog=${encodeURIComponent(log)}`;
}

/** Whether the overview needs running: never run, or run before the settings changed. */
export function overviewStale(simulation) {
  const o = simulation?.overview;
  return !o || (o.status !== 'running' && o.rev !== simulation.rev);
}

const ANALYST_STATUS = {
  idle: null,
  thinking: 'The Analyst is reading your question',
  planned: 'The plan is ready: check it, then run it',
  running: 'Code is running the plan\'s shifts',
  writing: 'The Analyst is writing the report; the number check reads it',
  reported: null,
  failed: null,
};
/** What the Analyst's card says it is doing, or null. */
export const analystNow = (analyst) => ANALYST_STATUS[analyst?.status] ?? null;

/** The plan's scenarios as the plan card lists them, with whether each plays in 3D. */
export function planScenarios(analyst) {
  return (analyst?.plan?.scenarios ?? []).map((s) => ({
    id: s.id, name: s.name, kind: s.kind, price: s.price ?? null, playable: Boolean(analyst.playable?.[s.id]),
    changes: Object.entries(s.set ?? {}).map(([pointer, value]) => `${pointer} = ${JSON.stringify(value)}`),
  }));
}

/** The report's number check as a badge: { ok, text }. */
export function numberCheckBadge(analyst) {
  if (!analyst?.report) return null;
  const rewrites = Math.max(0, (analyst.rounds ?? 1) - 1);
  if (!analyst.unknown?.length) return { ok: true, text: `Number check passed: every number is in the results${rewrites ? ` (after ${rewrites} rewrite${rewrites === 1 ? '' : 's'})` : ''}` };
  return { ok: false, text: `Number check: ${analyst.unknown.length} number${analyst.unknown.length === 1 ? ' is' : 's are'} not in the results (${analyst.unknown.join(', ')}). Don't rely on ${analyst.unknown.length === 1 ? 'it' : 'them'}.` };
}

/** A text split so the numbers the check couldn't find can be marked: [{ text, unknown }]. */
export function markUnknown(text, unknown = []) {
  if (!unknown.length) return [{ text, unknown: false }];
  const escaped = unknown.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp(`(?<![\\d.,])(${escaped.join('|')})(?![\\d])`, 'g');
  const parts = [];
  let at = 0;
  for (const match of String(text).matchAll(pattern)) {
    if (match.index > at) parts.push({ text: text.slice(at, match.index), unknown: false });
    parts.push({ text: match[0], unknown: true });
    at = match.index + match[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), unknown: false });
  return parts;
}
