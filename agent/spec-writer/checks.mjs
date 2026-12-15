/*
 * The plain-code checks on every spec the spec writer returns (D27, D35). The model writes the
 * spec; this file decides whether it may go to the user. Same rules for every model and provider.
 *
 *   checkSpec(spec, { brief, mode, before, stations, line }) → { problems, warnings, validation }
 *
 *   line       optional: the line spec (src/spec/line-spec.schema.json) when the station is written
 *              as part of a line (D40). Its other stations are written in the same run, so they
 *              don't exist yet; they still count as neighbours.
 *
 *   problems   must be fixed (sent back to the writer; a spec with problems can't be approved)
 *   warnings   the validator's warnings: shown, sent back once, never blocking
 *
 * Layers:
 *   1. validateSpec (src/spec): the schema and the cross-checks every spec must pass;
 *   2. the brief kept (mode 'write'): the numbers and kinds the brief settled are in the spec,
 *      unless an assumption points at the value and says why it differs;
 *   3. testable: the acceptance criteria the builder loop needs are there;
 *   4. honest guesses: every topic the clarifier assumed has an assumption in the spec;
 *   5. ownership: the station id is new and never changes; neighbours are stations that exist,
 *      or stations of the same line.
 */
import { validateSpec, resolvePointer } from '../../src/spec/validateSpec.js';
import { CHECKLIST } from '../clarifier/checklist.mjs';

/** Fields only the program sets (it resets them after every reply). meta.id is fixed once a spec exists. */
export const OWNED_PATHS = ['/format', '/formatVersion', '/meta/status', '/meta/revision', '/meta/units'];

/** Code criteria every spec needs, so the builder's work can be checked without a person. */
export const REQUIRED_CHECKS = ['unitInterval', 'stateTime', 'stepOrder', 'statesSeen', 'automaticChecks', 'objectNames', 'budget'];

const NUMBER = '(\\d+(?:\\.\\d+)?)';
const near = (a, b, fraction) => Math.abs(a - b) <= Math.max(Math.abs(b) * fraction, 1e-6);

// ---- Reading numbers out of the brief's plain words ----------------------------------------------

/** '12 s per carton (300 per hour)' → 12; '450 bottles per hour' → 8. null when it names no time. */
export function briefSeconds(value) {
  const seconds = String(value).match(new RegExp(`${NUMBER}\\s*(?:s|secs?|seconds?)\\b`, 'i'));
  if (seconds) return Number(seconds[1]);
  const perHour = String(value).match(new RegExp(`${NUMBER}\\s*(?:[a-z-]+\\s+){0,2}(?:per hour|an hour|/\\s*h\\b)`, 'i'));
  return perHour && Number(perHour[1]) > 0 ? 3600 / Number(perHour[1]) : null;
}

/** '4.7 m wide x 3.5 m deep' → [4.7, 3.5]. null when it gives no width and depth. */
export function briefFloor(value) {
  const match = String(value).match(new RegExp(`${NUMBER}\\s*(?:m\\s*)?(?:wide\\s*)?(?:x|×|by)\\s*${NUMBER}\\s*m\\b`, 'i'));
  return match ? [Number(match[1]), Number(match[2])] : null;
}

/** The first 'a x b x c m' (or mm, cm) in the text, in metres. */
export function briefSize(value) {
  const unit = '\\s*(mm|cm|m)?\\s*';
  const match = String(value).match(new RegExp(`${NUMBER}${unit}[x×]\\s*${NUMBER}${unit}[x×]\\s*${NUMBER}\\s*(mm|cm|m)\\b`, 'i'));
  if (!match) return null;
  const scale = { mm: 0.001, cm: 0.01, m: 1 }[match[6].toLowerCase()];
  return [match[1], match[3], match[5]].map((number) => Number(number) * scale);
}

/** Robot kinds the text asks for, skipping ones it rules out ('instead of a SCARA'). */
export function briefRobotKinds(value) {
  const text = String(value);
  const kinds = new Set();
  const patterns = { sixAxisArm: /six[- ]axis|6[- ]axis/gi, scara: /\bscara\b/gi, cartesianGantry: /\bgantry\b/gi };
  for (const [kind, pattern] of Object.entries(patterns)) {
    for (const match of text.matchAll(pattern)) {
      const before = text.slice(Math.max(0, match.index - 25), match.index).toLowerCase();
      if (!/(no|not|instead of|rather than|without|than a|than an)\s+(an?\s+)?$/.test(before)) kinds.add(kind);
    }
  }
  return kinds;
}

/** '8 lid screws', '20 screws per housing' → 8, 20. null when no count is given. */
export function briefScrewCount(value) {
  const match = String(value).match(/(\d+)\s+(?:[a-z-]+\s+){0,2}screws\b/i);
  return match ? Number(match[1]) : null;
}

/** '2% of cartons rejected', 'no scrap', 'scrap under 1 percent' → { value, atMost }. */
export function briefScrap(value) {
  for (const sentence of String(value).split(/;|\.(?!\d)/)) {
    if (!/scrap|reject/i.test(sentence)) continue;
    if (/\bno (scrap|rejects?)\b|\bnever (scrapped|rejected)\b/i.test(sentence)) return { value: 0, atMost: false };
    const match = sentence.match(new RegExp(`(under|below|less than|up to|at most)?\\s*(?:about\\s+)?${NUMBER}\\s*(%|percent)`, 'i'));
    if (match) return { value: Number(match[2]) / 100, atMost: Boolean(match[1]) };
  }
  return null;
}

// ---- Helpers on the spec ---------------------------------------------------------------------------

function topicValue(brief, id) {
  const topic = brief?.topics?.find((entry) => entry.id === id);
  return topic && topic.source !== 'open' ? topic.value : null;
}

/** Does an assumption point at `pointer`, at something inside it or at something it is inside? */
export function assumptionCovers(spec, pointer) {
  return (spec.assumptions ?? []).some((assumption) => (assumption.refs ?? []).some((ref) => ref === pointer || ref.startsWith(`${pointer}/`) || pointer.startsWith(`${ref}/`)));
}

/** '/products/0/parts/0/looks' → a pattern matching any index: /products/3/parts/12/looks… */
function fieldPattern(field) {
  return new RegExp(`^${field.split('/').map((key) => (/^\d+$/.test(key) ? '\\d+' : key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('/')}(/|$)`);
}

/** Does a pointer fall in one of a topic's fields (either inside it, or containing it)? */
export function inTopicFields(topic, ref) {
  return topic.fills.some((field) => fieldPattern(field).test(ref) || fieldPattern(ref).test(field));
}

function footprintSize(footprint) {
  if (footprint?.shape === 'rectangle') return footprint.size;
  if (footprint?.shape === 'circle') return [2 * footprint.radius, 2 * footprint.radius];
  if (footprint?.shape === 'polygon') {
    const xs = footprint.points.map((point) => point[0]);
    const zs = footprint.points.map((point) => point[1]);
    return [Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)];
  }
  return null;
}

const sorted = (size) => [...size].sort((a, b) => a - b);
const sameSize = (a, b) => a.length === b.length && sorted(a).every((value, i) => near(value, sorted(b)[i], 0.03));

// ---- The layers ------------------------------------------------------------------------------------

/** Layer 2: the brief's settled numbers and kinds are in the spec (write mode only). */
export function checkBriefKept(spec, brief) {
  const problems = [];
  const differs = (pointer, text) => { if (!assumptionCovers(spec, pointer)) problems.push(`${pointer}: ${text}. Use the brief's value, or, if it truly can't work, add an assumption that points here and says what the brief asked, what you used and why.`); };

  const cycle = briefSeconds(topicValue(brief, 'cycleTime') ?? '');
  if (cycle != null) {
    const index = spec.acceptance.findIndex((criterion) => criterion.check?.kind === 'unitInterval');
    if (index >= 0 && !near(spec.acceptance[index].check.target, cycle, 0.02)) {
      differs(`/acceptance/${index}/check/target`, `the brief settles ${cycle} s per unit, the spec's unit interval is ${spec.acceptance[index].check.target} s`);
    }
  }

  const floor = briefFloor(topicValue(brief, 'space') ?? '');
  const size = footprintSize(spec.layout.footprint);
  if (floor && size && !(near(size[0], floor[0], 0.01) && near(size[1], floor[1], 0.01))) {
    differs('/layout/footprint', `the brief settles ${floor[0]} × ${floor[1]} m (width along the flow × depth), the footprint is ${size.map((value) => Math.round(value * 1000) / 1000).join(' × ')} m`);
  }

  const kinds = briefRobotKinds(topicValue(brief, 'handling') ?? '');
  const present = new Set(spec.equipment.map((item) => item.kind));
  for (const kind of kinds) {
    if (!present.has(kind)) problems.push(`/equipment: the brief's handling topic asks for a ${kind} and the spec has none. Robot kinds are never swapped.`);
  }

  const productSize = briefSize(topicValue(brief, 'product') ?? '');
  const product = spec.products[0];
  if (productSize) {
    const sizes = [product.size, product.carrier?.size, ...(product.containers ?? []).map((item) => item.size), ...product.parts.map((part) => part.size)].filter(Boolean);
    if (!sizes.some((candidate) => sameSize(candidate, productSize))) {
      differs('/products/0/size', `the brief's product is ${productSize.join(' × ')} m and no size in the product (product, carrier, containers or parts) matches it`);
    }
  }

  const screws = briefScrewCount(topicValue(brief, 'parts') ?? '') ?? briefScrewCount(topicValue(brief, 'operations') ?? '');
  if (screws != null) {
    const total = spec.products.flatMap((item) => item.parts).filter((part) => part.handledHere).reduce((sum, part) => sum + (part.screws?.length ?? 0), 0);
    const driven = spec.products.flatMap((item) => item.parts).reduce((sum, part) => sum + (part.screws?.length ?? 0), 0);
    if (total !== screws && driven !== screws && !(spec.assumptions ?? []).some((assumption) => assumption.refs.some((ref) => ref.includes('/screws')))) {
      problems.push(`/products/0/parts: the brief settles ${screws} screws per unit, the spec's parts have ${total} (give screws as a part's 'screws' list, never as separate parts).`);
    }
  }

  const scrap = briefScrap(topicValue(brief, 'variation') ?? '');
  if (scrap && spec.simulation.scrapRate != null) {
    const rate = spec.simulation.scrapRate;
    const ok = scrap.atMost ? rate <= scrap.value + 1e-9 : near(rate, scrap.value, 0.05);
    if (!ok) differs('/simulation/scrapRate', `the brief settles a scrap rate of ${scrap.atMost ? 'at most ' : ''}${scrap.value}, the spec has ${rate}`);
  } else if (scrap && spec.simulation.scrapRate == null) {
    problems.push(`/simulation/scrapRate: the brief settles a scrap rate (${scrap.value}); set it.`);
  }
  return problems;
}

/** Layer 3: the acceptance criteria the builder loop needs. */
export function checkTestable(spec) {
  const problems = [];
  const kinds = new Set(spec.acceptance.filter((criterion) => criterion.checkedBy === 'code').map((criterion) => criterion.check?.kind));
  for (const kind of REQUIRED_CHECKS) {
    if (!kinds.has(kind)) problems.push(`/acceptance: add a code criterion of kind '${kind}'.`);
  }
  const interval = spec.acceptance.find((criterion) => criterion.check?.kind === 'unitInterval');
  if (interval && interval.check.counter !== 'completed') problems.push(`/acceptance/${spec.acceptance.indexOf(interval)}/check/counter: the unit interval counts 'completed' (a unit counts when it has left).`);
  if (!spec.states.status.some((field) => field.key === 'completed' && field.type === 'count')) problems.push("/states/status: add the 'completed' counter (type 'count').");
  if (!spec.acceptance.some((criterion) => criterion.checkedBy === 'reviewer')) problems.push('/acceptance: add at least one reviewer criterion (what must be seen, with views and times).');
  // A part that wraps or deforms (a bag, a film) may be left out of it, so the code asks for the
  // criterion, not for every part (the instructions ask for every rigid one).
  const assembled = spec.products.flatMap((product) => product.parts).filter((part) => part.handledHere && part.end?.place === 'assembled');
  if (assembled.length && !kinds.has('partPlacement')) {
    problems.push(`/acceptance: parts are assembled here (${assembled.slice(0, 4).map((part) => part.id).join(', ')}${assembled.length > 4 ? ', …' : ''}), so add a partPlacement criterion listing them.`);
  }
  return problems;
}

/** Layer 4: every topic the clarifier assumed is on the "Things I guessed" card. */
export function checkGuessesListed(spec, brief) {
  const problems = [];
  const refs = (spec.assumptions ?? []).flatMap((assumption) => assumption.refs ?? []);
  for (const topic of CHECKLIST) {
    const entry = brief?.topics?.find((item) => item.id === topic.id);
    if (entry?.source !== 'assumed') continue;
    if (!refs.some((ref) => inTopicFields(topic, ref))) {
      problems.push(`/assumptions: the brief's '${topic.id}' topic (${topic.title}) was assumed by the clarifier ("${entry.value.slice(0, 120)}"), so an assumption must point into its fields (${topic.fills.slice(0, 3).join(', ')}…).`);
    }
  }
  return problems;
}

/**
 * Layer 5: ids and the fields the program owns. A neighbour must be a station that exists or,
 * when the station is written as part of a line, one of that line's stations (D40): those are
 * written together, so none of them exists yet. Before this, every neighbour had to exist, so a
 * line described in one brief could never be written as separate stations.
 */
export function checkOwnership(spec, { mode, before = null, stations = null, line = null }) {
  const problems = [];
  if (mode === 'write' && stations?.ids?.has(spec.meta.id)) problems.push(`/meta/id: '${spec.meta.id}' is taken; choose a new id.`);
  if (before && spec.meta.id !== before.meta.id) problems.push(`/meta/id: the station id is never changed (it was '${before.meta.id}').`);
  const lineIds = new Set((line?.stations ?? []).map((station) => station.id).filter((id) => id !== spec.meta.id));
  if (stations || lineIds.size) {
    for (const side of ['upstream', 'downstream']) {
      const neighbour = spec.connections[side];
      if (!neighbour || lineIds.has(neighbour.station)) continue;
      if (!stations?.withSpecs?.some((station) => station.id === neighbour.station)) {
        const known = lineIds.size ? `one of the existing stations listed or of this line (${[...lineIds].join(', ')})` : 'one of the existing stations listed';
        problems.push(`/connections/${side}/station: '${neighbour.station}' is not ${known}; use one of them or null.`);
      }
    }
  }
  return problems;
}

/**
 * All checks. `mode` is 'write' (a new spec from the brief: the brief must be kept) or 'change'
 * (a patch the user asked for: the user's change may override the brief).
 */
export function checkSpec(spec, { brief = null, mode = 'write', before = null, stations = null, line = null } = {}) {
  const validation = validateSpec(spec);
  const problems = validation.errors.map((error) => `${error.path || '/'}: ${error.message}`);
  // The other layers read the spec's structure, so they wait for a spec of the right shape.
  const shapeOk = validation.errors.every((error) => !/must have required property|must be (object|array)/.test(error.message));
  if (shapeOk) {
    try {
      problems.push(...checkTestable(spec));
      problems.push(...checkOwnership(spec, { mode, before, stations, line }));
      if (mode === 'write' && brief) {
        problems.push(...checkBriefKept(spec, brief));
        problems.push(...checkGuessesListed(spec, brief));
      }
    } catch (error) {
      problems.push(`/: the spec could not be read (${error.message}); check its structure against the schema.`);
    }
  }
  const warnings = validation.warnings.map((warning) => `${warning.path || '/'}: ${warning.message}`);
  return { problems, warnings, validation };
}

export { resolvePointer };
