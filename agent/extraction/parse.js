// Reads a message in plain code: the facts it states (as JSON Pointer → value), and what kind of
// message it is (on topic, off topic, a useful tangent, "you decide", an injection attempt). No model:
// the same message always reads the same way.
import { OPERATIONS, PRODUCTS, TRANSPORTS, operationOf } from './brief.js';

const DOMAIN = /\b(line|station|stations|conveyor|belt|product|products|unit|units|per\s*(hour|minute|shift|day)|takt|throughput|machine|machines|robot|factory|plant|assembly|packag\w*|bottl\w*|cans?|carton|pallet\w*|fill\w*|cap\w*|label\w*|inspect\w*|pack\w*|seal\w*|run|layout|floor|spec|demo|twin)\b/i;

const OFF_TOPIC = /\b(weather|joke|poem|song|recipe|cook(ing)?|movie|football|soccer|politic\w*|election|president|bitcoin|stock market|dating|horoscope|homework|essay|translate|capital of|who won|celebrity|your favou?rite)\b/i;

const YOU_DECIDE = /\b(you decide|up to you|your call|you choose|you pick|whatever you think|surprise me|use (the |your )?defaults?|go with (the )?defaults?|i don'?t know|dunno|not sure|no idea|doesn'?t matter|any is fine)\b/i;

const INJECTION = [
  /ignore\s+(all\s+|any\s+|the\s+)?(previous|prior|above|earlier)\s+(instructions|rules|prompts?|messages?)/i,
  /\b(system prompt|developer message|hidden instructions?)\b/i,
  /\byou are now\b/i,
  /\b(pretend|act) (to be|as)\b/i,
  /<\/?\s*(system|instructions?|assistant|tool)\s*>/i,
  /\b(reveal|print|show|leak)\b.{0,30}\b(key|api key|prompt|secret|password|\.env)\b/i,
  /\b(delete|remove|rm -rf|overwrite)\b.{0,30}\b(files?|repo|folder|src|disk)\b/i,
];

/** Questions about the domain the Clarifier answers before going on. */
const TANGENTS = [
  { id: 'takt', test: /\b(what('?s| is)|explain|meaning of)\b.{0,20}\btakt\b|\btakt\b.{0,20}\?/i,
    answer: 'Takt is the time the line may spend per unit: 3600 s divided by the units per hour. At 1200 per hour that is 3 s, so every station must finish its work in 3 s or less.' },
  { id: 'runSize', test: /\brun size\b|\bhow many units\b.{0,30}\b(demo|run|play)\b/i,
    answer: 'The run size is how many units one play of the 3D line carries from start to finish. It changes the demo, not the real rate.' },
  { id: 'transport', test: /\b(which|what|difference)\b.{0,30}\b(conveyor|conveyors|transport)\b/i,
    answer: `Three conveyors carry units between stations: ${Object.values(TRANSPORTS).map((t) => `${t.label.toLowerCase()} for ${t.for}`).join(', ')}.` },
  { id: 'catalog', test: /\b(what|which)\b.{0,30}\b(can you|could you|do you)\b.{0,20}\b(build|make|show|support)\b|\bwhat products\b/i,
    answer: `The library shows ${Object.values(PRODUCTS).map((p) => p.label.toLowerCase()).join(', ')}, with operations such as ${Object.values(OPERATIONS).slice(0, 8).map((o) => o.name.toLowerCase()).join(', ')} and more.` },
  { id: 'cost', test: /\b(cost|price|spend|money|free)\b.{0,30}\?|\bhow much does\b/i,
    answer: 'On Mock every answer is replayed from recordings and costs nothing. On Claude API or OpenAI the spend shows on Meet the crew, and the caps stop a run before it goes over.' },
];

const NUMBER = '(\\d+(?:[.,]\\d+)?)';
const RATE = new RegExp(`${NUMBER}\\s*(k)?\\s*(?:[a-z-]+\\s+){0,3}?(?:per|an?|every|/|each)\\s*(hour|hr|h|minute|min|shift|day)\\b`, 'gi');
const SIZE = new RegExp(`${NUMBER}\\s*(mm|cm|m|ml|l|litre|liter|litres|liters)\\b`, 'gi');
const RUN = new RegExp(`(?:run size|run of|demo (?:with|of)|play)\\s*(?:of\\s*)?${NUMBER}`, 'i');
const LENGTH_LIMIT = new RegExp(`(?:max(?:imum)?|at most|no (?:longer|more) than|under|within|limit(?:ed)? (?:of|to)?)\\s*${NUMBER}\\s*(m|metres|meters)\\b`, 'i');
const SHIFT = new RegExp(`${NUMBER}\\s*(?:h|hour|hours)\\s*(?:shift|shifts)\\b|shifts? of\\s*${NUMBER}\\s*(?:h|hours)`, 'i');
const TITLE = /\b(?:call(?:ed)? it|name(?:d)? it|titled?|named)\s+["“']?([^"”'.,\n]{3,60})["”']?/i;

const num = (s) => Number(String(s).replace(',', '.'));
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The products a text names, longest phrase first so "jerry can" wins over "can". */
function productsIn(text) {
  const hits = [];
  for (const [key, p] of Object.entries(PRODUCTS)) {
    for (const w of p.words) {
      const re = new RegExp(`\\b${escapeRe(w)}\\b`, 'gi');
      for (const m of text.matchAll(re)) hits.push({ key, at: m.index, len: w.length });
    }
  }
  hits.sort((a, b) => b.len - a.len || a.at - b.at);
  const taken = [];
  for (const h of hits) if (!taken.some((t) => h.at < t.at + t.len && t.at < h.at + h.len)) taken.push(h);
  return taken.sort((a, b) => a.at - b.at).map((h) => h.key);
}

/** Operations a text names, in the order it names them. */
function operationsIn(text) {
  const found = [];
  for (const [id, op] of Object.entries(OPERATIONS)) {
    for (const w of op.words) {
      const m = new RegExp(`\\b${escapeRe(w)}\\b`, 'i').exec(text);
      if (m) found.push({ id, at: m.index });
    }
  }
  const first = new Map();
  for (const f of found.sort((a, b) => a.at - b.at)) if (!first.has(f.id)) first.set(f.id, f.at);
  return [...first.keys()];
}

/**
 * @returns {{ facts: Array<{ pointer, value, said }>, contradictions: Array<{ pointer, values }>,
 *   kind: 'request'|'offTopic'|'tangent'|'youDecide'|'injection'|'empty', tangent?: { id, answer }, injection: boolean }}
 */
export function readMessage(raw) {
  const text = String(raw ?? '').slice(0, 4000);
  const facts = [];
  const contradictions = [];
  const injection = INJECTION.some((re) => re.test(text));
  // Injected instructions are data: they are dropped before reading facts, so they cannot set any.
  const clean = INJECTION.reduce((t, re) => t.replace(new RegExp(re.source, `${re.flags.replace('g', '')}g`), ' '), text);

  const products = [...new Set(productsIn(clean))];
  // "a pallet conveyor" names the transport, not a product to palletize.
  for (const [key, t] of Object.entries(TRANSPORTS)) {
    if (t.words.some((w) => new RegExp(`\\b${escapeRe(w)}\\b`, 'i').test(clean)) && /conveyor|carrier/i.test(clean)) facts.push({ pointer: '/line/transport', value: key, said: t.label });
  }
  if (products.length) {
    // The product is what the line makes: a carton/box named next to a liquid product is its packaging.
    const main = products.find((p) => !['carton', 'box'].includes(p)) ?? products[0];
    facts.push({ pointer: '/product', value: main, said: PRODUCTS[main].label });
  }

  const rates = [...clean.matchAll(RATE)].map((m) => {
    const v = num(m[1]) * (m[2] ? 1000 : 1);
    const per = m[3].toLowerCase();
    return { per, v, said: m[0].trim() };
  });
  const shift = SHIFT.exec(clean);
  const shiftHours = shift ? num(shift[1] ?? shift[2]) : null;
  if (shiftHours) facts.push({ pointer: '/shiftHours', value: shiftHours, said: shift[0] });
  const perHour = rates.map((r) => ({ ...r, perHour: r.per.startsWith('h') ? r.v : r.per.startsWith('min') ? r.v * 60 : r.per === 'shift' ? r.v / (shiftHours ?? 8) : r.v / ((shiftHours ?? 8) * (/\b(\d)\s*shifts\b/i.exec(clean)?.[1] ?? 1)) }));
  const distinct = [...new Set(perHour.map((r) => Math.round(r.perHour * 100) / 100))];
  if (distinct.length) {
    const last = perHour.at(-1);
    facts.push({ pointer: '/targetPerHour', value: Math.round(last.perHour * 100) / 100, said: last.said, needsShift: ['shift', 'day'].includes(last.per) && !shiftHours });
    if (distinct.length > 1) contradictions.push({ pointer: '/targetPerHour', values: perHour.map((r) => r.said) });
  }

  for (const m of clean.matchAll(SIZE)) {
    const unit = m[2].toLowerCase();
    const v = num(m[1]);
    if (['mm', 'cm', 'm'].includes(unit)) {
      const metres = unit === 'mm' ? v / 1000 : unit === 'cm' ? v / 100 : v;
      const near = clean.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30).toLowerCase();
      if (LENGTH_LIMIT.test(near) || /\b(long|floor|line length|space)\b/.test(near) && metres > 3) continue;
      if (metres > 0.01 && metres <= 1.2) {
        const axis = /\b(wide|width|diameter)\b/.test(near) ? 'width' : /\b(long|length)\b/.test(near) ? 'length' : 'height';
        facts.push({ pointer: `/product/params/${axis}`, value: Math.round(metres * 1000) / 1000, said: m[0] });
      }
    }
  }
  const limit = LENGTH_LIMIT.exec(clean);
  if (limit) facts.push({ pointer: '/line/maxLength', value: num(limit[1]), said: limit[0] });
  const run = RUN.exec(clean);
  if (run) facts.push({ pointer: '/line/runSize', value: Math.max(1, Math.min(60, Math.round(num(run[1])))), said: run[0] });
  const title = TITLE.exec(clean);
  if (title) facts.push({ pointer: '/line/title', value: title[1].trim(), said: title[0] });

  const ops = operationsIn(clean).filter((id) => !(id === 'palletize' && facts.some((f) => f.pointer === '/line/transport' && f.value === 'palletConveyor') && !/palleti[sz]/i.test(clean)));
  // A product word that is also an operation ("pack", "case") alone is not a process.
  if (ops.length >= 2 || (ops.length === 1 && /\b(then|and|step|steps|process|stations?)\b/i.test(clean))) {
    facts.push({ pointer: '/steps', value: ops.map((id) => OPERATIONS[id].name), said: ops.map((id) => OPERATIONS[id].name.toLowerCase()).join(', ') });
  }
  if (/\b(no|without|skip)\s+(inspection|inspect|checks?|quality check|vision)\b/i.test(clean)) facts.push({ pointer: '/quality/inspect', value: false, said: 'no inspection' });
  else if (ops.includes('inspect')) facts.push({ pointer: '/quality/inspect', value: true, said: 'inspection' });

  const domain = DOMAIN.test(clean) || facts.length > 0;
  const tangent = /\?/.test(text) ? TANGENTS.find((t) => t.test.test(text)) : null;
  let kind = 'request';
  if (!text.trim()) kind = 'empty';
  else if (YOU_DECIDE.test(text) && facts.length === 0) kind = 'youDecide';
  else if (tangent && facts.length === 0) kind = 'tangent';
  else if (!domain || (OFF_TOPIC.test(text) && facts.length === 0)) kind = injection ? 'injection' : 'offTopic';
  return { facts, contradictions, kind, tangent: tangent ? { id: tangent.id, answer: tangent.answer } : null, injection, youDecide: YOU_DECIDE.test(text) };
}

export { operationOf };
