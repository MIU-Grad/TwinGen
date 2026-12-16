import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { objectAt, partPath, specObjects, stepsTo } from './partPath.js';

const named = (name, parent) => {
  const object = new THREE.Group();
  object.name = name;
  parent?.add(object);
  return object;
};

// A line of one station: a robot with a gripper, a belt with three legs, a car on it and a car on
// the line's own belt.
const spec = {
  equipment: [{ id: 'AxleRobot', name: 'Axle insertion robot', tools: [{ id: 'AxleGripper', name: 'Parallel gripper' }] }, { id: 'MainBelt', name: 'Car belt' }],
  products: [{ id: 'ToyCar', name: 'Wooden toy car', parts: [{ id: 'AxleA', name: 'Axle 1' }] }],
};
const root = named('Line');
const stationRoot = named('ST2 Insert axles', root);
const gripper = named('AxleGripper', named('Tool', named('AxleRobot', stationRoot)));
const finger = named('Finger', gripper);
const belt = named('MainBelt', stationRoot);
const legs = [1, 2, 3].map(() => named('Leg', belt));
const axle = named('AxleA', named('ToyCar', stationRoot));
const wheelOnLine = named('WheelRearNear', named('ToyCar', root));
const lineBelt = named('Side rail', named('Belt 1→2', root));
const stations = [{ root: stationRoot, code: 'ST2', name: 'Insert axles', spec }];
const path = (object) => partPath(object, { root, stations });

describe('the path of a clicked part', () => {
  it('goes from the station to the part, in the spec\'s words', () => {
    const found = path(finger);
    expect(found.levels.map((level) => level.name)).toEqual(['ST2 Insert axles', 'Axle insertion robot', 'Parallel gripper', 'Finger']);
    expect(found.levels.map((level) => level.kind)).toEqual(['station', 'equipment', 'tool', 'part']);
    expect(found).toMatchObject({ place: 'station', product: false, entry: { id: 'AxleGripper' }, station: { code: 'ST2' } });
  });

  it('shows the joint group when the part hangs from it, not on the way to a tool', () => {
    const link = named('Arm link', gripper.parent);
    expect(path(link).levels.map((level) => level.name)).toEqual(['ST2 Insert axles', 'Axle insertion robot', 'Tool', 'Arm link']);
  });

  it('counts the parts beside it with the same name', () => {
    expect(path(legs[1]).levels.at(-1).alike).toEqual(legs);
    expect(path(finger).levels.at(-1).alike).toEqual([finger]);
  });

  it('knows the product, in a station and on the line\'s belts', () => {
    expect(path(axle)).toMatchObject({ product: true, entry: { id: 'AxleA' } });
    expect(path(wheelOnLine)).toMatchObject({ product: true, station: null, place: 'station', entry: { id: 'ToyCar' } });
    expect(path(wheelOnLine).levels.at(-1).name).toBe('Wheel rear near');
  });

  it('tells the line\'s own belts apart, and ignores what is outside the line', () => {
    expect(path(lineBelt)).toMatchObject({ place: 'line', station: null, entry: null });
    expect(path(named('Floor'))).toBe(null);
    expect(path(root)).toBe(null);
  });

  it('reads every scene name out of a spec', () => {
    expect([...specObjects(spec).keys()]).toEqual(['AxleRobot', 'AxleGripper', 'MainBelt', 'ToyCar', 'AxleA']);
    expect(specObjects(undefined).size).toBe(0);
  });

  it('leads to the same part again, by names and places beside each other', () => {
    const steps = stepsTo(legs[1], { root, stations });
    expect(steps.station).toBe(stations[0]);
    expect(steps.path).toEqual([{ name: 'MainBelt', index: 0 }, { name: 'Leg', index: 1 }]);
    expect(objectAt(stationRoot, steps.path)).toBe(legs[1]);
    expect(objectAt(stationRoot, [{ name: 'MainBelt', index: 0 }, { name: 'Leg', index: 7 }])).toBe(null);
    expect(stepsTo(wheelOnLine, { root, stations })).toMatchObject({ station: null, path: [{ name: 'ToyCar', index: 0 }, { name: 'WheelRearNear', index: 0 }] });
  });
});
