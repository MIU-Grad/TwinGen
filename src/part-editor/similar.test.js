import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { partPath } from './partPath.js';
import { findSimilar, groupAlike, partOf, similarKeys } from './similar.js';

const named = (name, parent) => {
  const object = new THREE.Group();
  object.name = name;
  parent?.add(object);
  return object;
};

// Two stations with a belt each (named differently, as builders do), a gripper each, and a belt
// between them with a car on it.
const root = named('Line');
const station = (code, beltId, toolKind) => {
  const top = named(`${code} Station`, root);
  const belt = named(beltId, top);
  const piece = named(`${beltId} piece 1`, belt);
  const legs = [1, 2].map(() => named('Leg', piece));
  const surface = named('Belt', piece);
  const tool = named('Gripper', named(`${code}Robot`, top));
  const table = named('Table', top);
  const tableLeg = named('Leg', table);
  const spec = {
    equipment: [
      { id: beltId, name: 'Car belt', kind: 'beltConveyor', kit: 'createLineConveyor' },
      { id: `${code}Robot`, name: 'Robot', kind: 'scara', kit: 'createScaraRobot', tools: [{ id: 'Gripper', name: 'Gripper', kind: toolKind }] },
      { id: 'Table', name: 'Table', kind: 'table', kit: 'createTable' },
    ],
    products: [{ id: 'Car', name: 'Car', parts: [] }],
  };
  return { entry: { root: top, code, name: 'Station', spec }, top, belt, legs, surface, tool, tableLeg };
};
const one = station('ST1', 'StationBelt', 'parallelGripper');
const two = station('ST2', 'MainBelt', 'vacuumGripper');
const between = named('Belt 1→2', root);
const betweenSurface = named('Belt', named('Belt 1→2 piece 1', between));
const car = named('Car', root);
const stations = [one.entry, two.entry];
const path = (object) => partPath(object, { root, stations });
const similar = (object) => [...findSimilar(similarKeys(path(object))[0], { root, stations }).keys()];

describe('what can be chosen together', () => {
  it('takes every belt, whatever its name, the ones between stations too', () => {
    expect(similar(one.belt)).toEqual([one.belt, two.belt, between]);
    expect(similar(betweenSurface)).toEqual([one.belt, two.belt, between]);
    expect(similar(one.surface)).toEqual([one.surface, two.surface, between]);
  });

  it('keeps pieces of other machines, and other kinds of tools, apart', () => {
    expect(similar(one.legs[0])).toEqual([...one.legs, ...two.legs]);
    expect(similar(one.tableLeg)).toEqual([one.tableLeg, two.tableLeg]);
    expect(similar(one.tool)).toEqual([one.tool]);
  });

  it('has nothing for the product and whole stations', () => {
    expect(similarKeys(path(car))).toEqual([]);
    expect(similarKeys(path(one.top))).toEqual([]);
    expect(findSimilar(undefined, { root, stations }).size).toBe(0);
  });

  it('finds the part a pointed-at mesh belongs to, and leaves out what is hidden', () => {
    const found = findSimilar(similarKeys(path(one.belt))[0], { root, stations, shown: (object) => object !== two.belt });
    expect(partOf(one.legs[1], found)).toBe(one.belt);
    expect(partOf(betweenSurface, found)).toBe(between);
    expect(partOf(two.legs[0], found)).toBe(null);
  });

  it('takes pieces side by side as one choice', () => {
    const groups = groupAlike(findSimilar(similarKeys(path(one.legs[0]))[0], { root, stations }));
    expect(groups.map(({ path: { levels }, all }) => [levels.at(-1).object, all])).toEqual([[one.legs[0], true], [two.legs[0], true]]);
  });
});
