/*
 * What the visual reviewer judges in a line (step 1.6 of the line builder, plan "1.6 the visual
 * review of a line"). The reviewer and fixer themselves don't change (agent/review/); this writes
 * the criteria they are pointed at, into the line's own read-only folder, line/review/:
 *
 *   <code>.json  a station's extra reviewer criterion, the contact check ("nothing passes through
 *                anything, nothing floats"), when its spec has no criterion about it. Passed to
 *                verify with --review-criteria beside the station's own spec.
 *   line.json    the whole line's review document: the line spec with the program's criteria (the
 *                line spec has none), shot from moments worked out from line.json. It is the
 *                "spec" of the line's review packet (make-packet.mjs) and its --review-criteria.
 *
 * Yehia's rule for the line review: nothing passes through anything and nothing floats, above all
 * where a product is handed from a belt to a station and back (the toy car's axles went through the
 * wooden body). Screenshots are kept few: close-ups of each belt hand-over, one view of the whole
 * line at a busy moment, one from the front.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const round1 = (value) => Math.round(value * 10) / 10;

/** A spec criterion that already checks contact (parts passing through each other, clipping). */
const CONTACT = /pass(es)? through|clip|penetrat|intersect|inside (the|a|another)|sunk|float/i;

/**
 * A station's contact criterion, or null when its spec already has one. Its moments are those of
 * the spec's own close-ups of the product (when the product is being worked on), two at most;
 * its one view is that close-up, so it adds at most two screenshots.
 */
export function stationContactCriterion(spec) {
  const reviewer = (spec.acceptance ?? []).filter((entry) => entry.checkedBy === 'reviewer');
  if (reviewer.some((entry) => CONTACT.test(entry.text))) return null;
  const product = spec.products?.[0]?.id;
  const closeUp = product ? `focus:${product}` : 'front';
  const all = [...new Set(reviewer.flatMap((entry) => entry.times))].sort((a, b) => a - b);
  const onProduct = [...new Set(reviewer.filter((entry) => entry.views.includes(closeUp)).flatMap((entry) => entry.times))].sort((a, b) => a - b);
  // Two moments: the first and last close-up of the product; with only one, it and the station's
  // reviewer moment farthest from it (often a hand-over or a reject).
  let picked = onProduct.length > 1 ? [onProduct[0], onProduct.at(-1)] : onProduct;
  if (picked.length === 1) {
    const other = all.filter((t) => t !== picked[0]).sort((a, b) => Math.abs(b - picked[0]) - Math.abs(a - picked[0]))[0];
    if (other !== undefined) picked = [picked[0], other].sort((a, b) => a - b);
  }
  if (!picked.length) picked = all.length > 1 ? [all[0], all.at(-1)] : all;
  if (!picked.length) return null;
  return {
    id: 'AC-contact',
    text: `Nothing passes through anything and nothing floats: wherever a part goes into the ${spec.products?.[0]?.name ?? 'product'} (a pin, axle or shaft into its body, the product into a fixture), there is a hole or seat drawn there; grippers and tools touch parts at their faces, not inside them; the product sits on the belt or in its fixture, neither sunk into it nor above it.`,
    checkedBy: 'reviewer',
    times: picked,
    views: [closeUp],
  };
}

/**
 * Moments of the first product's way along the line, from line.json: when it is half-way along
 * each belt and when it reaches the next station (the cycles and belt travel times; no queueing,
 * as the first product meets none). And a busy moment, when every station has work.
 */
export function lineMoments(data) {
  const belts = [];
  let t = 0;
  data.stations.forEach((station, i) => {
    t += station.cycleSeconds ?? 0;
    const belt = data.belts[i];
    if (!belt) return;
    belts.push({ index: i, from: data.stations[i].code, to: data.stations[i + 1].code, name: `Belt ${i + 1}→${i + 2}`, middle: round1(t + belt.travelSeconds / 2), arrives: round1(t + belt.travelSeconds + 1) });
    t += belt.travelSeconds;
  });
  const busy = round1(Math.max(t + 2, (data.expectedRunSeconds ?? t * 2) * 0.45));
  return { belts, busy };
}

/** The whole line's review document: { meta, reviewNote, product, stations, layout, belt, runSize, acceptance }. */
export function lineReviewDocument(lineSpec, data, stationSpecs = {}) {
  const { belts, busy } = lineMoments(data);
  const codes = data.stations.map((station) => station.code).join(' → ');
  const bin = Object.values(stationSpecs).flatMap((spec) => spec?.equipment ?? []).find((item) => /bin|chute|scrap/i.test(`${item.id} ${item.name ?? ''}`));
  const criterion = (id, text, times, views) => ({ id, text, checkedBy: 'reviewer', times, views });
  const acceptance = [
    criterion('LINE-layout', `The stations stand in line order (${codes}) as a ${data.template} line, each joined to the next by one belt; no station, belt or fence overlaps another, and nothing stands in the gaps between them.`, [busy], ['top']),
    criterion('LINE-flow', `Products move through the line: several stations hold a product at once, and products ride on the belts between them, one behind the other, upright, at the stage the station before has given them (${lineSpec.product.stages.map((stage) => stage.stage).join(' → ')}).`, [busy], ['iso']),
    ...belts.map((belt) => criterion(
      `LINE-belt-${belt.index + 1}`,
      `${belt.name} (${belt.from} → ${belt.to}): the product rides on the belt's surface in its seat, neither sunk into the belt nor above it; it leaves ${belt.from}'s output and enters ${belt.to}'s input at the same height, with no step, gap or jump, and doesn't pass through a fence, guide or the station's frame.`,
      [belt.middle, belt.arrives],
      [`focus:${belt.name}`],
    )),
    criterion('LINE-contact', 'Nothing passes through anything and nothing floats, anywhere in the line: products sit on belts and in fixtures; a part goes into another only where a hole or seat is drawn (an axle through its hole, not through solid material); no part of one station reaches into the next station or into a belt.', [belts[0]?.arrives ?? busy, busy], ['front']),
    ...(bin ? [criterion('LINE-rejects', `A product a station rejects ends in its ${bin.name ?? bin.id} and stays there: it is not left on a belt, and doesn't vanish or hang in the air on the way.`, [busy], [`focus:${bin.id}`])] : []),
  ];
  return {
    meta: { id: data.line, code: 'Line', name: lineSpec.meta.name, revision: lineSpec.meta.revision, summary: lineSpec.meta.summary },
    reviewNote: [
      `**This is a whole production line, not one station:** ${data.stations.length} stations (${codes}), each already reviewed on its own. Judge what happens between and across them: the layout, the belts and the hand-overs from belt to station and back, and contact.`,
      '`spec.json` is the line spec: the product and its stages, the stations in order, the layout and the belt. Moments are seconds from the start of the line\'s run (the first product enters ST1 at 0 s); `Belt 1→2` joins ST1 to ST2. The panel read-out is the whole line\'s.',
    ].join('\n\n'),
    product: lineSpec.product,
    stations: lineSpec.stations,
    layout: lineSpec.layout,
    belt: lineSpec.belt,
    runSize: lineSpec.runSize,
    acceptance,
  };
}

/**
 * Writes line/review/<code>.json, a station's contact criterion, when its spec needs one. Returns
 * its repo-relative path, or null (the station's own criteria are enough).
 */
export function writeStationReview(lineFolder, code, spec, repo) {
  const contact = stationContactCriterion(spec ?? {});
  if (!contact) return null;
  const dir = path.join(lineFolder, 'line', 'review');
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${code.toLowerCase()}.json`);
  writeFileSync(file, `${JSON.stringify({ acceptance: [contact] }, null, 2)}\n`);
  return path.relative(repo, file);
}

/**
 * Writes line/review/line.json, the whole line's review document, from the line spec, line.json's
 * data (written by the line step) and the station specs (by line-spec station id). Returns its
 * repo-relative path.
 */
export function writeWholeLineReview(lineFolder, { lineSpec, data, stationSpecs, repo }) {
  const dir = path.join(lineFolder, 'line', 'review');
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'line.json');
  writeFileSync(file, `${JSON.stringify(lineReviewDocument(lineSpec, data, stationSpecs), null, 2)}\n`);
  return path.relative(repo, file);
}
