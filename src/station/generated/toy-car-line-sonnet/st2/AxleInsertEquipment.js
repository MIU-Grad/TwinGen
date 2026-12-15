import * as THREE from 'three';
import { box, cylinder, group, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial, setLamp } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign, createTable } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { createScaraRobot } from '../../../kit/Robots.js';
import { createAxle } from '../product/index.js';
import { AXLE_INSERT, STATE_COLORS } from './AxleInsertDefinition.js';

function createMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    tray: standard({ color: 0x2f6fb0, metalness: 0.05, roughness: 0.6 }),
    pin: standard({ color: 0xc9ced3, metalness: 0.9, roughness: 0.25 }),
    cylinderBody: standard({ color: 0x8b9298, metalness: 0.5, roughness: 0.4 }),
    sensor: standard({ color: 0x1b1d20, metalness: 0.3, roughness: 0.5 }),
    spring: standard({ color: 0xb8bcc0, metalness: 0.8, roughness: 0.3 }),
  };
}

/** Tray position of a slot, in the tray's own frame. */
export function slotPosition(index) {
  return [AXLE_INSERT.tray.axleX[index], AXLE_INSERT.tray.axleY, 0];
}

/** Station-frame position of the tray slot (0-based) an axle lies in. */
export function slotPoint(index) {
  const { position } = AXLE_INSERT.tray;
  const [x, y, z] = slotPosition(index);
  return [position[0] + x, position[1] + y, position[2] + z];
}

function describe(status) {
  return {
    rows: [['Car', status.unit], ['Robot', status.robot], ['Gripper', status.gripper], ['Press force', status.force], ['Cars done', status.completed]],
    bar: { fraction: status.axles / status.axleTotal, label: `Axles ${status.axles}/${status.axleTotal} · Speed ${status.speed}×` },
  };
}

/** Blue plastic tray with its chocks; the axle assemblies are added by the cycle and here. */
function buildTray(materials, parent) {
  const { position, size, floor, rim, rimWall, axleX, chockX } = AXLE_INSERT.tray;
  const tray = group(parent, 'AxleTray', position);
  roundedBox(tray, [size[0], floor, size[1]], [0, floor / 2, 0], materials.tray, 'Tray floor', 0.004, 1);
  [-1, 1].forEach((side) => {
    roundedBox(tray, [size[0], rim, rimWall], [0, floor + rim / 2, side * (size[1] / 2 - rimWall / 2)], materials.tray, 'Tray rim long', 0.002, 1);
    roundedBox(tray, [rimWall, rim, size[1]], [side * (size[0] / 2 - rimWall / 2), floor + rim / 2, 0], materials.tray, 'Tray rim short', 0.002, 1);
  });
  axleX.forEach((x, index) => [-1, 1].forEach((side) => {
    box(tray, [0.004, 0.005, 0.044], [x + side * chockX, floor + 0.0025, 0], materials.tray, `Chock ${index + 1}${side < 0 ? 'a' : 'b'}`);
  }));
  // The two slots the robot does not use hold spare assemblies.
  [2, 3].forEach((index) => {
    const spare = createAxle(`Tray axle ${index + 1}`);
    spare.position.set(...slotPosition(index));
    tray.add(spare);
  });
  return tray;
}

/** The car stop: a pneumatic cylinder beside the belt with a steel pin that goes out across z. */
function buildStop(materials, parent) {
  const { x, z, height, tipZ, travel } = AXLE_INSERT.stop;
  const y = AXLE_INSERT.belt.height;
  const stop = group(parent, 'CarStop', [x, 0, 0]);
  cylinder(stop, 0.02, 0.05, [0, y + height, z], materials.cylinderBody, 'Stop cylinder body', { axis: 'z', segments: 20 });
  roundedBox(stop, [0.03, y - 0.02, 0.04], [0, (y - 0.02) / 2 + 0.012, z + 0.005], materials.frame, 'Stop post', 0.004, 1);
  roundedBox(stop, [0.06, 0.012, 0.08], [0, 0.006, z + 0.005], materials.frameDark, 'Stop foot', 0.003, 1);
  cylinder(stop, 0.014, 0.006, [0, y + height, z - 0.028], materials.chrome, 'Stop cylinder gland', { axis: 'z', segments: 16 });
  const pin = group(stop, 'Stop pin', [0, y + height, 0]);
  const length = z - 0.025 - tipZ + travel;
  cylinder(pin, 0.005, length, [0, 0, tipZ + length / 2], materials.pin, 'Stop pin rod', { axis: 'z', segments: 12 });
  pin.userData.out = 0;
  return {
    root: stop,
    /** 1 = pin out (holds the car), 0 = retracted. */
    set(fraction) { pin.position.z = travel * (1 - fraction); },
  };
}

/** The pusher on the robot's tool: a spring plunger and a force-sensor ring with a green lamp. */
function buildPushTool(materials, tool) {
  const push = group(tool, 'PushTool');
  const plunger = group(push, 'Plunger', [0, AXLE_INSERT.plunger.rest, 0]);
  cylinder(plunger, 0.006, 0.15, [0, 0.075, 0], materials.chrome, 'Plunger rod', { segments: 12 });
  cylinder(push, 0.02, 0.03, [0, 0.19, 0], materials.sensor, 'Force sensor ring', { segments: 20 });
  cylinder(push, 0.012, 0.012, [0, 0.215, 0], materials.spring, 'Sensor cap', { segments: 12 });
  const lamp = createLampMaterial('#3cff6a');
  setLamp(lamp, false);
  const lampMesh = cylinder(push, 0.005, 0.004, [0, 0.19, 0.0215], lamp, 'Force lamp', { axis: 'z', segments: 10 });
  return {
    root: push,
    /** extension 0–1: plunger travel; lamp on or off. */
    set(extension, lampOn) {
      const { rest, pressed } = AXLE_INSERT.plunger;
      plunger.position.y = rest + (pressed - rest) * extension;
      setLamp(lamp, lampOn);
    },
    lampMesh,
  };
}

/**
 * AxleInsertStation
 * ├── StationBase · StationSign · ControlPanel · StackLight
 * ├── Belt (kit line conveyor) · CarStop (cylinder + pin)
 * ├── AxleRobot (SCARA) › Tool › AxleGripper + PushTool (plunger, force ring, lamp)
 * └── AxleTable › AxleTray (spares; the cycle puts AxleA / AxleB in the picked slots)
 */
export function buildAxleInsert(definition = AXLE_INSERT) {
  const materials = createMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: 0.9 });
  base.root.name = 'StationBase';
  root.add(base.root);

  const { start, end, height, width } = definition.belt;
  const conveyor = createLineConveyor({ materials, path: new LinePath([{ kind: 'line', from: [start, 0], to: [end, 0] }]), beltHeight: height, width, name: 'MainBelt' });
  root.add(conveyor.root);
  const stop = buildStop(materials, root);

  const robot = createScaraRobot({ materials, position: definition.robot.position, links: definition.robot.links, armHeight: definition.robot.armHeight, maxGap: definition.robot.maxGap, name: 'AxleRobot' });
  robot.gripper.root.name = 'AxleGripper';
  root.add(robot.root);
  const pusher = buildPushTool(materials, robot.tool);

  const t = definition.table;
  const table = createTable(materials, { length: t.length, width: t.width, height: t.height, name: 'AxleTable' });
  table.root.position.set(...t.position);
  root.add(table.root);
  const tray = buildTray(materials, root);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: definition.color });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, definition.bounds.minZ + 0.45);
  root.add(sign.root);
  const controlPanel = createControlPanel({ materials, title: `${definition.code} · ${definition.title.toUpperCase()}`, describe, stateColors: STATE_COLORS });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(-1.3, 0, 0.95);
  controlPanel.root.rotation.y = (17.2 * Math.PI) / 180;
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(1.4, 0, -0.6);
  root.add(stackLight.root);

  return { root, materials, conveyor, stop, robot, pusher, tray, controlPanel, stackLight };
}
