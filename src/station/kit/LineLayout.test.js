import { describe, expect, it } from 'vitest';
import { LinePath, layoutLine, toLine } from './LineLayout.js';

// A station 2.4 m long and 2 m deep: belt from x = −1.2 to 1.2, products at ±0.9.
const station = (depthFront = 1, depthBack = 1) => ({
  footprint: { center: [0, (depthFront - depthBack) / 2], size: [2.4, depthFront + depthBack] },
  input: { at: [-0.9, 0.9, 0], edge: [-1.2, 0.9, 0] },
  output: { at: [0.9, 0.9, 0], edge: [1.2, 0.9, 0] },
});
const close = (a, b, digits = 6) => expect(a).toBeCloseTo(b, digits);

describe('LinePath', () => {
  it('measures and walks straight pieces and quarter turns', () => {
    const path = new LinePath([
      { kind: 'line', from: [0, 0], to: [2, 0] },
      { kind: 'arc', center: [2, 1], radius: 1, from: 0, to: -Math.PI / 2 },
    ]);
    close(path.length, 2 + Math.PI / 2);
    const start = path.pointAt(0);
    close(start.x, 0); close(start.z, 0); close(start.heading, 0);
    // The end of the turn: 1 m on from the corner towards +Z, heading towards +Z.
    const end = path.pointAt(path.length);
    close(end.x, 3); close(end.z, 1); close(end.heading, -Math.PI / 2);
    // Clamped past the ends.
    close(path.pointAt(99).x, 3);
    close(path.pointAt(-1).x, 0);
  });

  it('maps a station frame into the line frame by the kit rotation rule', () => {
    const [x, z] = toLine([5, 0], -Math.PI / 2, [1, 0]);
    close(x, 5); close(z, 1); // turned towards +Z, the station's +X points along +Z
  });
});

describe('layoutLine', () => {
  it('puts a straight line end to end with the gap between belt edges', () => {
    const { stations, joins, problems } = layoutLine([station(), station(), station()], { template: 'straight', gap: 1.2 });
    expect(problems).toEqual([]);
    expect(stations.map((s) => s.position[0])).toEqual([0, 3.6, 7.2].map((v) => expect.closeTo(v, 6)));
    stations.forEach((s) => close(s.heading, 0));
    close(joins[0].belt.length, 1.2);
    close(joins[0].travel.length, 0.3 + 1.2 + 0.3); // at → edge, the belt, edge → at
  });

  it('turns an L once towards the operator side and keeps the aisle', () => {
    const { stations, joins, problems } = layoutLine([station(), station(), station()], { template: 'L', gap: 1.2, radius: 0.8, aisle: 1.5 });
    expect(problems).toEqual([]);
    close(stations[1].heading, 0);
    close(stations[2].heading, -Math.PI / 2);
    // Station 3 runs along +Z; its footprint starts at least the aisle past station 2's.
    expect(stations[2].box.minZ).toBeGreaterThanOrEqual(stations[1].box.maxZ + 1.5 - 1e-6);
    // The belt ends at station 3's input edge, going its way.
    const end = joins[1].belt.pointAt(joins[1].belt.length);
    const [ex, ez] = toLine(stations[2].position, stations[2].heading, [-1.2, 0]);
    close(end.x, ex); close(end.z, ez); close(end.heading, -Math.PI / 2);
  });

  it('brings a U back with the two legs facing across the aisle', () => {
    const { stations, problems } = layoutLine([station(), station(), station(), station()], { template: 'U', aisle: 1.5 });
    expect(problems).toEqual([]);
    expect(stations.map((s) => Math.round((s.heading / Math.PI) * 2))).toEqual([0, 0, -2, -2]);
    // The second leg is in front of the first (+Z), with the aisle between their fronts.
    const gapBetweenLegs = Math.min(stations[2].box.minZ, stations[3].box.minZ) - Math.max(stations[0].box.maxZ, stations[1].box.maxZ);
    expect(gapBetweenLegs).toBeGreaterThanOrEqual(1.5 - 1e-6);
    // Station 3 sits opposite station 2 (the line turns back on itself).
    expect(Math.abs(stations[2].position[0] - stations[1].position[0])).toBeLessThan(1.5);
  });

  it('reports what cannot work instead of laying it out', () => {
    expect(layoutLine([station()], { template: 'L' }).problems).toEqual(expect.arrayContaining([expect.stringContaining('at least two')]));
    expect(layoutLine([station(), station()], { template: 'Z' }).problems[0]).toMatch(/unknown template/);
    // A footprint that reaches past its belt edge collides with the next station.
    const wide = { ...station(), footprint: { center: [0, 0], size: [5, 2] } };
    expect(layoutLine([wide, wide], { gap: 0.4 }).problems).toEqual(['stations 1 and 2 overlap']);
  });
});
