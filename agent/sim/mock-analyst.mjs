/*
 * The Analyst on Mock (D18, D52): no call to Claude. Plain rules read the question and plan the
 * experiment, and the report is written from the results code worked out, so every number in it
 * is one of theirs. It answers in the same JSON a model does, so the real checklist, the real
 * experiment and the real number check run on it, on any line.
 *
 *   rulesAnalystCall({ params, thread, saved, overview }) → async (text) → { output, costUsd, ms }
 *     text with <results>: the report on them; any other text: a plan (or a question back)
 *   planFor(question, { params, saved, overview })        → the reply JSON, for the tests
 *   reportFor(plan, compact)                              → the report JSON
 *
 * What it understands: an investment ("should we buy the second ST2?"), the bottleneck, what
 * breakdowns cost, whether the line makes its target, and a what-if on one station: faster or
 * slower (by a %, or to a time in seconds), one more machine, more or less scrap, quicker repairs,
 * fewer breakdowns. A saved scenario named in the question is run as it is.
 */
import { checkScenario } from './analyst.mjs';

const round = (value, digits = 4) => Number(Number(value).toFixed(digits));
const lower = (text) => String(text ?? '').toLowerCase();
/** 'Second ST2 Cap screwing machine' → 'second ST2 Cap screwing machine' */
const lead = (text) => String(text).replace(/^[A-Z](?![A-Z0-9])/, (c) => c.toLowerCase());

const ASK = 'On Mock I plan from plain rules, so ask one of these: "Should we buy the second machine?", "Which station is the bottleneck?", "What do breakdowns cost us a week?", "Can we reach the target every shift?", or a what-if on one station, such as "What if ST2 were 20 % faster?", "What if ST3 had a second machine?", "What if repairs at ST1 took half as long?" or "What if ST3 scrapped 2 %?".';

/** The station a question names (ST2, "the bottleneck", or a station's name), as its index. */
function stationIn(q, params, overview) {
  const code = q.match(/\bst\s?(\d+)\b/i);
  if (code) {
    const index = params.stations.findIndex((station) => lower(station.code) === `st${code[1]}`);
    if (index >= 0) return index;
  }
  const named = params.stations.findIndex((station) => station.name && q.includes(lower(station.name)));
  if (named >= 0) return named;
  if (/\bbottleneck|slowest\b/.test(q) && overview?.bottleneck) return params.stations.findIndex((station) => station.id === overview.bottleneck);
  return -1;
}

/** "20 %" → 0.2 */
const percentIn = (q) => { const m = q.match(/(\d+(?:\.\d+)?)\s*(%|percent)/); return m ? Number(m[1]) / 100 : null; };
const secondsIn = (q) => { const m = q.match(/(\d+(?:\.\d+)?)\s*(s|sec|secs|seconds?)\b/); return m ? Number(m[1]) : null; };
const workPhase = (station) => (station.phases.work ? 'work' : Object.keys(station.phases)[0]);

/** One what-if on one station from the question: { id, name, set } or null. */
function whatIfIn(q, params, index) {
  const station = params.stations[index];
  const code = station.code;
  const at = `/stations/${index}`;
  const tag = lower(code).replace(/\s+/g, '');
  const phase = workPhase(station);
  const p = station.phases[phase];
  const resource = p?.resource;
  if (/\b(second|another|extra|one more|two|double|add(?:ed)? a)\b.*\b(machine|cell|robot|unit|station)\b|\b(machine|cell)s?\b.*\b(two|2|double)\b/.test(q) && resource) {
    const now = station.resources[resource].capacity;
    return { id: `more-machines-${tag}`, name: `${code}: ${now + 1} machines instead of ${now}`, set: { [`${at}/resources/${resource}/capacity`]: now + 1 } };
  }
  if (/\bscrap|reject|defect|quality\b/.test(q)) {
    const share = percentIn(q);
    const value = share != null ? share : station.scrapRate > 0 ? station.scrapRate / 2 : null;
    if (value == null || value === station.scrapRate || !(value >= 0 && value < 1)) return null;
    return { id: `${value < station.scrapRate ? 'less' : 'more'}-scrap-${tag}`, name: `${code} scrap rate ${round(station.scrapRate * 100, 2)} % → ${round(value * 100, 2)} %`, set: { [`${at}/scrapRate`]: round(value) } };
  }
  const breakdown = station.breakdowns[0];
  if (breakdown && /\b(repair|fix|mttr|recover)/.test(q)) {
    const seconds = secondsIn(q);
    const value = seconds ?? round(breakdown.mttr * (/\bhalf|twice as fast|double speed\b/.test(q) || !percentIn(q) ? 0.5 : 1 - percentIn(q)), 2);
    if (!(value > 0) || value === breakdown.mttr) return null;
    return { id: `quicker-repair-${tag}`, name: `${code} ${breakdown.name}: repairs ${breakdown.mttr} s → ${value} s`, set: { [`${at}/breakdowns/0/mttr`]: value } };
  }
  if (breakdown && /\b(mtbf|fewer|less often|breakdowns?|breaks? down|jams?|failures?)\b/.test(q)) {
    const never = /\b(no|never|without|zero)\b/.test(q);
    const value = never ? breakdown.mtbf * 100 : round(breakdown.mtbf * (percentIn(q) ? 1 + percentIn(q) : 2), 1);
    return { id: `fewer-breakdowns-${tag}`, name: `${code} ${breakdown.name}: ${never ? 'practically never' : `every ${breakdown.mtbf} s → every ${value} s`}`, set: { [`${at}/breakdowns/0/mtbf`]: value } };
  }
  if (p && /\b(faster|quicker|slower|speed|cycle|work time|takes?|seconds?|time)\b/.test(q)) {
    const seconds = secondsIn(q);
    const slower = /\bslower\b/.test(q);
    const factor = seconds ? seconds / p.typical : slower ? 1 + (percentIn(q) ?? 0.2) : 1 - (percentIn(q) ?? 0.2);
    if (!(factor > 0) || factor === 1) return null;
    const set = { [`${at}/phases/${phase}/min`]: round(p.min * factor), [`${at}/phases/${phase}/typical`]: round(p.typical * factor), [`${at}/phases/${phase}/max`]: round(p.max * factor) };
    return { id: `${factor < 1 ? 'faster' : 'slower'}-${tag}`, name: `${code} ${phase} ${round(p.typical, 2)} s → ${round(p.typical * factor, 2)} s`, set };
  }
  return null;
}

function assumptionsOf(params) {
  return [
    params.operations?.assumed && 'The shift and the target are placeholders until you set them on the Settings tab.',
    params.economics?.assumed && 'The margin, the scrap cost and the downtime rate are placeholders until you set them, so any money figure is only as good as they are.',
  ].filter(Boolean);
}

const plan = (message, body) => ({ reply: 'plan', message, plan: { runs: 30, assumptions: [], ...body } });

/** The plan for the user's question, as the Analyst's reply JSON. */
export function planFor(question, { params, saved = [], overview = null }) {
  const q = lower(question);
  const runs = Number(q.match(/(\d+)\s*(shifts|runs)\b/)?.[1]) || 30;
  const horizon = /\bweek|weekly\b/.test(q) ? 'week' : 'shift';
  const common = { question: String(question).trim().replace(/\s+/g, ' ').slice(0, 200), runs: Math.min(100, Math.max(10, runs)), horizon, assumptions: assumptionsOf(params) };
  const investments = params.economics?.investments ?? [];

  const named = saved.find((item) => q.includes(lower(item.name)));
  if (named) {
    return plan(`I'll run your saved scenario "${named.name}" against the base case over ${common.runs} shifts on the same seeds, and compare good output, OEE and the money.`,
      { ...common, type: 'whatif', kpis: ['output', 'oee', 'contribution', 'hit'], scenarios: [{ id: 'saved-scenario', name: named.name, set: named.set }] });
  }
  const index = stationIn(q, params, overview);
  const change = index >= 0 ? whatIfIn(q, params, index) : null;
  const buying = /\b(buy|invest|investment|purchase|worth|pay(?:s|back)?)\b/.test(q);
  const investment = investments.find((item) => q.includes(lower(item.name)) || q.includes(item.id))
    ?? (buying ? investments.find((item) => index >= 0 && lower(item.name).includes(lower(params.stations[index].code))) ?? (index < 0 ? investments[0] : null) : null);
  if (investment && (buying || !change)) {
    return plan(`I'll run the base case and the ${lead(investment.name)} from your investments over ${common.runs} shifts each on the same seeds, and compare good output, OEE, the contribution and the payback.`,
      { ...common, horizon: 'week', type: 'investment', kpis: ['output', 'oee', 'contribution', 'hit'], scenarios: [{ investment: investment.id }] });
  }
  if (change && !checkScenario(params, change.set)) {
    return plan(`I'll run the base case and one change, ${change.name}, over ${common.runs} shifts each on the same seeds, and compare good output, OEE and the money, with the 95 % range of each difference.`,
      { ...common, type: 'whatif', kpis: ['output', 'oee', 'contribution', 'hit', 'throughputPerHour'], scenarios: [{ id: change.id, name: change.name, set: change.set }] });
  }
  if (/\b(bottleneck|slowest|limits?|holds? (?:the line )?back|constrain)/.test(q)) {
    return plan(`The base case answers this: I'll run it over ${common.runs} shifts and show which station limits the line, how busy each one is and how long they wait.`,
      { ...common, type: 'bottleneck', kpis: ['output', 'oee', 'throughputPerHour'], scenarios: [] });
  }
  if (/\b(breakdowns?|downtime|down time|stops?|failures?|repairs?|jams?)\b/.test(q)) {
    return plan(`I'll run the base case and the same line without breakdowns over ${common.runs} shifts each, so the difference is what breakdowns cost, in units and in money.`,
      { ...common, type: 'breakdowns', kpis: ['output', 'downtimeCost', 'downtimeMinutes', 'stops'], scenarios: [] });
  }
  if (/\b(target|capacity|how (?:many|much)|output|throughput|reach|make|produce)\b/.test(q)) {
    return plan(`I'll run the base case over ${common.runs} shifts and compare its good output with the target, shift by shift.`,
      { ...common, type: 'capacity', kpis: ['output', 'attainment', 'hit', 'throughputPerHour'], scenarios: [] });
  }
  return { reply: 'ask', message: index >= 0 ? `What should change at ${params.stations[index].code}? ${ASK}` : ASK };
}

// ---- The report, from the results ------------------------------------------------------------

/** A number as the results hold it, with thousands grouped: the number check reads it back. */
const n = (value) => (value == null ? '–' : Number(value).toLocaleString('en-US', { maximumFractionDigits: 3 }));
/** A share as a percentage, one decimal (0.926 → 92.6 %). */
const pc = (share) => `${n(round(share * 100, 1))} %`;
const money = (value, currency) => `${currency} ${n(value)}`;
const sizeWord = (value, up, down) => (value >= 0 ? up : down);

/** What a scenario is, in words without numbers (its name may hold numbers the results don't). */
function label(scenario) {
  if (scenario.kind === 'investment') return `the ${lead(scenario.name)}`;
  const [, kind, code] = scenario.id.match(/^(more-machines|less-scrap|more-scrap|quicker-repair|fewer-breakdowns|faster|slower|saved-scenario)-?(.*)$/) ?? [];
  const at = code ? code.toUpperCase() : '';
  return {
    'more-machines': `one more machine at ${at}`, 'less-scrap': `less scrap at ${at}`, 'more-scrap': `more scrap at ${at}`,
    'quicker-repair': `quicker repairs at ${at}`, 'fewer-breakdowns': `fewer breakdowns at ${at}`, faster: `a faster ${at}`, slower: `a slower ${at}`,
    'saved-scenario': 'your saved scenario',
  }[kind] ?? 'the change';
}

function changeReport(compact, base, scenario, currency) {
  const what = label(scenario);
  const vs = scenario.vsBase?.output;
  const out = scenario.kpis.output;
  if (!vs || !out) return null;
  const clear = vs.low > 0 ? 'up' : vs.high < 0 ? 'down' : null;
  const gain = Math.abs(vs.mean);
  const share = vs.changePercent != null && Math.abs(vs.changePercent) >= 0.1 ? `, or ${n(Math.abs(vs.changePercent))} %` : '';
  const With = `With ${what}`;
  const answer = clear === 'up'
    ? `${Math.abs(vs.changePercent ?? 100) < 1 ? 'Yes, but barely' : 'Yes'}. ${With}, good output rises from ${n(base.kpis.output.mean)} to ${n(out.mean)} units a shift: ${n(gain)} more (95 % range ${n(vs.low)} to ${n(vs.high)})${share}.`
    : clear === 'down'
      ? `No. ${With}, good output falls from ${n(base.kpis.output.mean)} to ${n(out.mean)} units a shift: ${n(gain)} fewer (95 % range ${n(Math.abs(vs.high))} to ${n(Math.abs(vs.low))} fewer)${share}.`
      : `Not clearly. ${With}, good output is ${n(out.mean)} units a shift against ${n(base.kpis.output.mean)}, and the 95 % range of the difference (${n(vs.low)} to ${n(vs.high)}) includes no change at all.`;
  const sections = [];
  const contribution = scenario.vsBase?.contribution;
  if (contribution && scenario.kpis.contribution && base.kpis.contribution) {
    sections.push({ heading: 'Money', text: `The contribution goes from ${money(base.kpis.contribution.mean, currency)} to ${money(scenario.kpis.contribution.mean, currency)} a shift, ${sizeWord(contribution.mean, 'a gain', 'a loss')} of ${money(Math.abs(contribution.mean), currency)}.${scenario.price ? (scenario.payback ? ` The ${money(scenario.price, currency)} it costs pays back in ${n(scenario.payback.shifts)} shifts, about ${n(scenario.payback.weeks)} week${scenario.payback.weeks === 1 ? '' : 's'}.` : ` At this gain the ${money(scenario.price, currency)} it costs never pays back.`) : ''}` });
  }
  const moved = (a, b) => pc(a) !== pc(b);
  if (scenario.kpis.oee && base.kpis.oee) sections.push({ heading: 'OEE', text: moved(base.kpis.oee.mean, scenario.kpis.oee.mean) ? `OEE at the bottleneck goes from ${pc(base.kpis.oee.mean)} to ${pc(scenario.kpis.oee.mean)}.` : `OEE at the bottleneck stays at ${pc(base.kpis.oee.mean)}.` });
  if (scenario.kpis.hit && base.kpis.hit && compact.target != null) sections.push({ heading: 'The target', text: moved(base.kpis.hit.mean, scenario.kpis.hit.mean) ? `The target of ${n(compact.target)} units is reached in ${pc(scenario.kpis.hit.mean)} of the shifts, against ${pc(base.kpis.hit.mean)} in the base case.` : `The target of ${n(compact.target)} units is reached in ${pc(base.kpis.hit.mean)} of the shifts either way.` });
  return { answer, sections };
}

function bottleneckReport(compact) {
  const neck = compact.stations.find((station) => station.code === compact.bottleneck) ?? compact.stations[0];
  const others = compact.stations.filter((station) => station !== neck);
  return {
    answer: `${neck.code} is the bottleneck: it works ${pc(neck.utilisation)} of the shift${neck.bottleneckShare != null ? ` and limits the line ${pc(neck.bottleneckShare)} of the time` : ''}.`,
    sections: [
      { heading: 'The other stations', text: others.map((station) => `${station.code} works ${pc(station.utilisation)}, waits for work ${pc(station.starvedShare)} and is blocked ${pc(station.blockedShare)} of the shift.`).join(' ') || 'There is only one station.' },
      { heading: 'What to try', text: `Output follows ${neck.code}: a what-if that makes it faster, adds a machine there or shortens its repairs shows how much more the line can make.` },
    ],
  };
}

function breakdownReport(compact, base, currency) {
  const cost = compact.breakdownCost;
  const worst = [...compact.stations].sort((a, b) => b.downMinutes - a.downMinutes)[0];
  return {
    answer: cost
      ? `Breakdowns cost ${n(cost.unitsPerShift?.mean)} good units a shift (95 % range ${n(cost.unitsPerShift?.low)} to ${n(cost.unitsPerShift?.high)}), about ${money(cost.moneyPerShift, currency)} a shift and ${money(cost.moneyPerWeek, currency)} a week.`
      : `The line makes ${n(base.kpis.output.mean)} good units a shift with its breakdowns.`,
    sections: worst ? [{ heading: 'Where', text: `${worst.code} is down longest, ${n(worst.downMinutes)} minutes a shift.${base.kpis.downtimeMinutes ? ` The whole line is down ${n(base.kpis.downtimeMinutes.mean)} minutes a shift.` : ''}` }] : [],
  };
}

function capacityReport(compact, base) {
  const out = base.kpis.output;
  const hit = base.kpis.hit;
  return {
    answer: compact.target != null && hit
      ? `The line makes ${n(out.mean)} good units a shift (95 % range ${n(out.low)} to ${n(out.high)}) against a target of ${n(compact.target)}, and reaches it in ${pc(hit.mean)} of the shifts.`
      : `The line makes ${n(out.mean)} good units a shift (95 % range ${n(out.low)} to ${n(out.high)}).`,
    sections: [
      base.kpis.throughputPerHour && { heading: 'An hour', text: `That is ${n(base.kpis.throughputPerHour.mean)} good units a working hour.` },
      { heading: 'What limits it', text: `${compact.bottleneck} is the bottleneck: making it faster is what lifts output.` },
    ].filter(Boolean),
  };
}

/** The report on the results (compactResults in analyst.mjs), as the Analyst's report JSON. */
export function reportFor(planned, compact) {
  const currency = compact.currency;
  const base = compact.scenarios.find((scenario) => scenario.kind === 'base') ?? compact.scenarios[0];
  const changes = compact.scenarios.filter((scenario) => !['base', 'reference'].includes(scenario.kind));
  let body;
  if (changes.length) {
    const parts = changes.map((scenario) => changeReport(compact, base, scenario, currency)).filter(Boolean);
    body = parts.length ? { answer: parts.map((part) => part.answer).join(' '), sections: parts.flatMap((part) => part.sections) } : capacityReport(compact, base);
  } else if (planned.type === 'bottleneck') body = bottleneckReport(compact);
  else if (planned.type === 'breakdowns') body = breakdownReport(compact, base, currency);
  else body = capacityReport(compact, base);
  const caveats = [
    compact.ratesAssumed && 'The money rates are placeholders until you set them on the Settings tab.',
    compact.targetAssumed && 'The target is a placeholder until you set it.',
    'Written by the Mock Analyst from plain rules; every number comes from the results, and the number check read them.',
  ].filter(Boolean);
  return { ...body, caveats };
}

/** The JSON block between <tag …> and </tag> of a prompt. */
function block(text, tag) {
  const start = text.indexOf(`<${tag}>`) >= 0 ? text.indexOf(`<${tag}>`) : text.indexOf(`<${tag} `);
  const end = text.indexOf(`</${tag}>`);
  if (start < 0 || end < 0) return null;
  const inside = text.slice(text.indexOf('\n', start) + 1, end);
  try { return JSON.parse(inside); } catch { return null; }
}

export function rulesAnalystCall({ params, thread = () => [], saved = () => [], overview = () => null, pace = 1 }) {
  return async (text) => {
    const ms = Math.round((text.includes('<results>') ? 1800 : 1100) * pace);
    await new Promise((resolve) => { setTimeout(resolve, ms); });
    if (text.includes('<results>')) {
      const value = reportFor(block(text, 'plan') ?? {}, block(text, 'results'));
      return { output: JSON.stringify(value), costUsd: 0, ms, usage: null, recordedCostUsd: null };
    }
    const question = [...thread()].reverse().find((turn) => turn.role === 'user')?.text ?? '';
    return { output: JSON.stringify(planFor(question, { params, saved: saved(), overview: overview() })), costUsd: 0, ms, usage: null, recordedCostUsd: null };
  };
}
