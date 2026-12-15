/**
 * Line layout (D11, D40): where each station of a line stands, and the belt paths between them.
 * Plain maths, no three.js objects: the line (Line.js) builds from the result.
 *
 * Each station is described in its own frame (flow along +X, z = 0 the belt's centre line, +Z the
 * operator side, as every station is built), by numbers its spec already holds:
 *   { footprint: { center: [x, z], size: [x, z] },
 *     input:  { at: [x, y, z], edge: [x, y, z] },   at = where a product stands when it arrives,
 *     output: { at: [x, y, z], edge: [x, y, z] } }  edge = where the belt leaves the footprint.
 *
 * The line is laid out on the floor in the line's frame. Templates:
 *   'straight'  every station after the last, along +X.
 *   'L'         one quarter turn towards the operator side after station `turnAfter`.
 *   'U'         two quarter turns there: the second leg comes back, its stations facing the first
 *               leg's, with `aisle` metres of walkway between the two legs' fronts (one operator
 *               can tend both).
 * Between two stations the belt runs from one's output edge to the next's input edge: `gap`
 * metres when straight; at a turn a lead-in of gap / 2, a curve of `radius` (its centre line),
 * and as much straight belt as keeps the stations `aisle` metres apart.
 *
 * Headings follow the kit's rotation rule: a heading h points along (cos h, −sin h) in (x, z), and
 * a station turned by h about +Y maps its +X onto that direction. A turn towards the operator side
 * lowers the heading by 90°.
 */

const QUARTER = Math.PI / 2;
const STEP = 0.05;
const MAX_STEPS = 400;

/** Local (x, z) of a station turned by `heading` and standing at `position`, in the line's frame. */
export function toLine([px, pz], heading, [x, z]) {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  return [px + x * c + z * s, pz - x * s + z * c];
}

const headingOf = (from, to) => Math.atan2(-(to[1] - from[1]), to[0] - from[0]);
const ahead = (point, heading, distance) => [point[0] + Math.cos(heading) * distance, point[1] - Math.sin(heading) * distance];
const xz = (point) => [point[0], point[2]];

/**
 * A path on the floor: straight pieces and quarter-turn curves, one after the other.
 * Segments: { kind: 'line', from: [x, z], to: [x, z] } or
 *           { kind: 'arc', center: [x, z], radius, from: heading, to: heading } (a point at heading
 *           φ is center − radius · (sin φ, cos φ); the heading runs from `from` to `to`).
 */
export class LinePath {
  constructor(segments) {
    this.segments = segments.filter((segment) => segmentLength(segment) > 1e-9);
    this.lengths = this.segments.map(segmentLength);
    this.length = this.lengths.reduce((sum, length) => sum + length, 0);
  }

  /** The point `s` metres along the path (clamped to its ends) and the heading there. */
  pointAt(s) {
    let rest = Math.min(Math.max(s, 0), this.length);
    for (let index = 0; index < this.segments.length; index += 1) {
      const segment = this.segments[index];
      const length = this.lengths[index];
      if (rest <= length + 1e-9 || index === this.segments.length - 1) {
        const t = length > 0 ? Math.min(rest / length, 1) : 0;
        if (segment.kind === 'line') {
          return {
            x: segment.from[0] + (segment.to[0] - segment.from[0]) * t,
            z: segment.from[1] + (segment.to[1] - segment.from[1]) * t,
            heading: headingOf(segment.from, segment.to),
          };
        }
        const phi = segment.from + (segment.to - segment.from) * t;
        return { x: segment.center[0] - segment.radius * Math.sin(phi), z: segment.center[1] - segment.radius * Math.cos(phi), heading: phi };
      }
      rest -= length;
    }
    return { x: 0, z: 0, heading: 0 };
  }

  /** The same path, joined to more segments (this one's first). */
  concat(...segments) {
    return new LinePath([...this.segments, ...segments]);
  }
}

function segmentLength(segment) {
  if (segment.kind === 'line') return Math.hypot(segment.to[0] - segment.from[0], segment.to[1] - segment.from[1]);
  return Math.abs(segment.to - segment.from) * segment.radius;
}

/** A quarter turn towards the operator side, starting at `point` with `heading`. */
function quarterTurn(point, heading, radius) {
  const center = [point[0] + radius * Math.sin(heading), point[1] + radius * Math.cos(heading)];
  const to = heading - QUARTER;
  const end = [center[0] - radius * Math.sin(to), center[1] - radius * Math.cos(to)];
  return { segment: { kind: 'arc', center, radius, from: heading, to }, end, heading: to };
}

/** The footprint's box in the line's frame (stations turn in quarter turns, so the box is exact). */
function footprintBox(station, position, heading) {
  const { center, size } = station.footprint;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => toLine(position, heading, [center[0] + (sx * size[0]) / 2, center[1] + (sz * size[1]) / 2]));
  const xs = corners.map((corner) => corner[0]);
  const zs = corners.map((corner) => corner[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

const overlaps = (a, b, clearance) => a.minX < b.maxX + clearance - 1e-9 && b.minX < a.maxX + clearance - 1e-9 && a.minZ < b.maxZ + clearance - 1e-9 && b.minZ < a.maxZ + clearance - 1e-9;

/** How many quarter turns the belt makes before station `index` (index ≥ 1). */
function turnsBefore(template, index, turnAfter) {
  if (index !== turnAfter + 1) return 0;
  return template === 'L' ? 1 : template === 'U' ? 2 : 0;
}

export const LINE_TEMPLATES = Object.freeze(['straight', 'L', 'U']);

/**
 * Lays out a line. Returns
 *   { stations: [{ position: [x, z], heading, box }],   box = the footprint in the line's frame
 *     joins: [{ belt: LinePath, travel: LinePath }],     belt: edge to edge (what is built);
 *                                                        travel: output `at` to the next input `at`
 *                                                        (the way a product goes)
 *     bounds: { minX, maxX, minZ, maxZ },
 *     problems: [sentence…] }                            empty when the layout works.
 */
export function layoutLine(stations, { template = 'straight', gap = 1.2, radius = 0.8, aisle = 1.5, turnAfter = Math.ceil(stations.length / 2) - 1 } = {}) {
  const problems = [];
  if (!LINE_TEMPLATES.includes(template)) problems.push(`unknown template "${template}" (use ${LINE_TEMPLATES.join(', ')})`);
  if (stations.length < 1) problems.push('a line needs at least one station');
  if (template !== 'straight' && stations.length < 2) problems.push(`an ${template} line needs at least two stations`);
  if (template !== 'straight' && (turnAfter < 0 || turnAfter > stations.length - 2)) problems.push(`turnAfter must be between 0 and ${stations.length - 2}`);
  if (gap < 0.2) problems.push('gap must be at least 0.2 m');
  if (radius < 0.3) problems.push('radius must be at least 0.3 m');
  if (problems.length) return { stations: [], joins: [], bounds: null, problems };

  const placed = [{ position: [0, 0], heading: 0 }];
  placed[0].box = footprintBox(stations[0], placed[0].position, 0);
  const joins = [];

  for (let index = 1; index < stations.length; index += 1) {
    const before = stations[index - 1];
    const station = stations[index];
    const previous = placed[index - 1];
    const start = toLine(previous.position, previous.heading, xz(before.output.edge));
    const turns = turnsBefore(template, index, turnAfter);

    // The belt from the output edge, with `extra` metres of straight belt where the stations
    // need room (after the turn of an L, between the turns of a U).
    const route = (extra) => {
      const segments = [];
      let point = start;
      let heading = previous.heading;
      const straight = (length) => {
        const end = ahead(point, heading, length);
        segments.push({ kind: 'line', from: point, to: end });
        point = end;
      };
      const turn = () => {
        const curve = quarterTurn(point, heading, radius);
        segments.push(curve.segment);
        point = curve.end;
        heading = curve.heading;
      };
      if (turns === 0) straight(gap);
      else if (turns === 1) { straight(gap / 2); turn(); straight(gap / 2 + extra); }
      else { straight(gap / 2); turn(); straight(extra); turn(); straight(gap / 2); }
      const position = (() => {
        const [ex, ez] = xz(station.input.edge);
        const offset = toLine([0, 0], heading, [ex, ez]);
        return [point[0] - offset[0], point[1] - offset[1]];
      })();
      return { segments, position, heading, box: footprintBox(station, position, heading) };
    };

    let found = route(0);
    if (turns > 0) {
      // Lengthen the straight belt until the new station keeps the aisle from every other one.
      let steps = 0;
      while (placed.some((other) => overlaps(found.box, other.box, aisle)) && steps < MAX_STEPS) {
        steps += 1;
        found = route(steps * STEP);
      }
      if (steps >= MAX_STEPS) problems.push(`station ${index + 1} can't be placed clear of the others`);
    }
    placed.push({ position: found.position, heading: found.heading, box: found.box });

    const belt = new LinePath(found.segments);
    const from = toLine(previous.position, previous.heading, xz(before.output.at));
    const to = toLine(found.position, found.heading, xz(station.input.at));
    const end = toLine(found.position, found.heading, xz(station.input.edge));
    const travel = new LinePath([{ kind: 'line', from, to: start }, ...belt.segments, { kind: 'line', from: end, to }]);
    joins.push({ belt, travel });
  }

  // Stations that overlap (clearance 0) are a problem whatever the template.
  for (let a = 0; a < placed.length; a += 1) {
    for (let b = a + 1; b < placed.length; b += 1) {
      if (overlaps(placed[a].box, placed[b].box, 0)) problems.push(`stations ${a + 1} and ${b + 1} overlap`);
    }
  }

  const boxes = placed.map((entry) => entry.box);
  const bounds = {
    minX: Math.min(...boxes.map((box) => box.minX)),
    maxX: Math.max(...boxes.map((box) => box.maxX)),
    minZ: Math.min(...boxes.map((box) => box.minZ)),
    maxZ: Math.max(...boxes.map((box) => box.maxZ)),
  };
  return { stations: placed, joins, bounds, problems };
}
