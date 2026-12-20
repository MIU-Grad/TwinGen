// src/station/generated/bluetooth-speaker-line-opus/st3/SoundTestEquipment.js
import * as THREE from 'three';
import { box, cylinder, cylinderBetween, group, hose, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial, textLabel } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createSixAxisArm } from '../../../kit/Robots.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { SOUND_TEST, STATE_COLORS } from './SoundTestDefinition.js';

/** Kit materials plus this station's own finishes. */
function createSoundTestMaterials(definition) {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    boxGrey: standard({ color: 0x9aa0a6, metalness: 0.1, roughness: 0.55 }),
    standGrey: standard({ color: 0x6d737a, metalness: 0.45, roughness: 0.45 }),
    topDark: standard({ color: 0x3c4146, metalness: 0.3, roughness: 0.5 }),
    foam: standard({ color: 0x2a2c30, metalness: 0, roughness: 0.95 }),
    padYellow: standard({ color: 0xf2c230, metalness: 0.05, roughness: 0.5 }),
    chuteRed: standard({ color: new THREE.Color(definition.chute.color), metalness: 0.2, roughness: 0.45 }),
    binGrey: standard({ color: 0x45494e, metalness: 0.15, roughness: 0.7 }),
    binLabel: standard({
      map: textLabel({ width: 512, height: 320, background: '#45494e', color: '#e03b2c', lines: [{ text: 'REJECT', size: 120, y: 0.5 }] }),
      metalness: 0.1,
      roughness: 0.7,
    }),
    boxLabel: standard({
      map: textLabel({ width: 512, height: 96, background: '#16181b', color: '#d8dadd', lines: [{ text: 'SOUND TEST', size: 56, y: 0.5 }] }),
      metalness: 0.1,
      roughness: 0.6,
    }),
    greenLamp: createLampMaterial(0x2fd65a),
    redLamp: createLampMaterial(0xe8352a),
  };
}

/**
 * TrayStop: a stop blade that rises through the belt at x = 0.076 and two yellow locating pads
 * on the belt edges, each pushed by a short grey air cylinder. Origin at the belt top over x = 0.
 */
function createTrayStop(materials, definition) {
  const { blade, pad, cylinder: air } = definition.trayStop;
  const root = group(null, 'TrayStop', [definition.workX, definition.belt.height, 0]);
  const bladeMesh = roundedBox(root, blade.size, [blade.x, blade.raisedTop - definition.belt.height - blade.size[1] / 2, 0], materials.brushed, 'Stop blade', 0.002, 1);
  box(root, [0.05, 0.04, 0.14], [blade.x, -0.05, 0], materials.frameDark, 'Stop blade actuator');
  const pads = [-1, 1].map((side) => {
    const padMesh = roundedBox(root, pad.size, [0, pad.y - definition.belt.height, side * pad.openZ], materials.padYellow, `Locating pad ${side < 0 ? 'rear' : 'front'}`, 0.003, 1);
    const cylinderZ = side * (pad.openZ + pad.size[2] / 2 + 0.01 + air.length / 2);
    cylinder(root, air.radius, air.length, [0, pad.y - definition.belt.height, cylinderZ], materials.machineGrey, `Pad cylinder ${side < 0 ? 'rear' : 'front'}`, { axis: 'z', segments: 14 });
    const rod = cylinder(root, 0.004, 0.03, [0, pad.y - definition.belt.height, side * (pad.openZ + pad.size[2] / 2 + 0.01)], materials.chrome, `Pad rod ${side < 0 ? 'rear' : 'front'}`, { axis: 'z', segments: 8 });
    box(root, [0.05, 0.035, 0.012], [0, pad.y - definition.belt.height - 0.01, side * (pad.openZ + pad.size[2] / 2 + 0.016 + air.length)], materials.aluminium, `Pad bracket ${side < 0 ? 'rear' : 'front'}`);
    return { mesh: padMesh, rod, side };
  });
  const raisedY = bladeMesh.position.y;
  return {
    root,
    /** 0 = flush with the belt top, 1 = raised. */
    setBlade(t) { bladeMesh.position.y = raisedY - blade.size[1] * (1 - t); },
    /** 0 = open, 1 = closed on the tray's sides. */
    setPads(t) {
      pads.forEach(({ mesh, rod, side }) => {
        const z = side * (pad.openZ + (pad.closedZ - pad.openZ) * t);
        mesh.position.z = z;
        rod.position.z = z + side * (pad.size[2] / 2 + 0.01);
      });
    },
  };
}

/**
 * TestBox: a grey sound test box on a steel stand, with a clear front window, a lid hinged on its
 * left edge and a light bar with a green and a red lamp. Origin on the floor under its centre.
 */
function createTestBox(materials, definition) {
  const d = definition.testBox;
  const root = group(null, 'TestBox', d.position);
  const stand = group(root, 'Test box stand');
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => {
    roundedBox(stand, d.leg.size, [sx * d.leg.at, d.leg.size[1] / 2, sz * d.leg.at], materials.standGrey, 'Stand leg', 0.004, 1);
    cylinder(stand, 0.03, 0.012, [sx * d.leg.at, 0.006, sz * d.leg.at], materials.rubber, 'Stand foot', { segments: 12 });
  }));
  box(stand, [0.34, 0.03, 0.03], [0, 0.12, -d.leg.at], materials.standGrey, 'Stand rail rear');
  box(stand, [0.03, 0.03, 0.34], [-d.leg.at, 0.12, 0], materials.standGrey, 'Stand rail left');
  box(stand, [0.03, 0.03, 0.34], [d.leg.at, 0.12, 0], materials.standGrey, 'Stand rail right');
  roundedBox(stand, d.top.size, [0, d.top.y, 0], materials.topDark, 'Stand top plate', 0.006, 2);

  const body = group(root, 'Test box body');
  roundedBox(body, d.floor.size, [0, d.floor.y, 0], materials.boxGrey, 'Box floor', 0.004, 1);
  [-1, 1].forEach((side) => {
    roundedBox(body, [d.wall.thickness, d.wall.height, 0.35], [side * d.wall.sideX, d.wall.y, 0], materials.boxGrey, `Box side wall ${side < 0 ? 'left' : 'right'}`, 0.004, 1);
  });
  roundedBox(body, [0.31, d.wall.height, d.wall.thickness], [0, d.wall.y, d.wall.rearZ], materials.boxGrey, 'Box rear wall', 0.004, 1);
  // Front window in a thin dark frame.
  box(body, d.window.size, [0, d.window.y, d.wall.frontZ], materials.guard, 'Front window');
  box(body, [0.31, 0.02, 0.024], [0, 0.59, d.wall.frontZ], materials.plasticBlack, 'Window frame bottom');
  box(body, [0.31, 0.02, 0.024], [0, 0.94, d.wall.frontZ], materials.plasticBlack, 'Window frame top');
  [-1, 1].forEach((side) => box(body, [0.012, 0.37, 0.024], [side * 0.149, d.window.y, d.wall.frontZ], materials.plasticBlack, 'Window frame side'));
  // Inside: acoustic foam on the rear wall and a measuring microphone on a bracket.
  box(body, [0.27, 0.3, 0.02], [0, 0.76, d.wall.rearZ + 0.02], materials.foam, 'Acoustic foam');
  cylinder(body, 0.008, 0.07, [0.1, 0.8, d.wall.rearZ + 0.065], materials.chrome, 'Microphone', { axis: 'z', segments: 12 });
  box(body, [0.02, 0.04, 0.02], [0.1, 0.8, d.wall.rearZ + 0.035], materials.plasticBlack, 'Microphone bracket');

  // Lid, hinged on its left edge (x = -0.175, y = 0.95).
  const hinge = group(root, 'Lid hinge', [d.lid.hingeX, d.lid.hingeY, 0]);
  cylinder(hinge, 0.008, 0.28, [0, 0, d.lid.centreZ], materials.chrome, 'Hinge pin', { axis: 'z', segments: 10 });
  const lid = group(hinge, 'Lid');
  roundedBox(lid, d.lid.size, [d.lid.size[0] / 2, d.lid.size[1] / 2, d.lid.centreZ], materials.boxGrey, 'Lid plate', 0.004, 1);
  roundedBox(lid, [0.1, 0.02, 0.025], [d.lid.size[0] - 0.08, d.lid.size[1] + 0.01, d.lid.centreZ], materials.plasticBlack, 'Lid handle', 0.004, 1);

  // Light bar on the front top edge, with the two result lamps.
  roundedBox(root, d.lightBar.size, [0, d.lightBar.y, d.lightBar.z], materials.boxLabel, 'Light bar', 0.004, 1);
  const green = cylinder(root, d.lamps.radius, d.lamps.height, [d.lamps.greenX, d.lamps.y, d.lamps.z], materials.greenLamp, 'Green lamp', { segments: 16 });
  const red = cylinder(root, d.lamps.radius, d.lamps.height, [d.lamps.redX, d.lamps.y, d.lamps.z], materials.redLamp, 'Red lamp', { segments: 16 });
  green.castShadow = false;
  red.castShadow = false;

  // Junction box on the rear right leg and its cable up to the rear wall.
  roundedBox(root, [0.08, 0.1, 0.05], [d.leg.at, 0.35, -d.leg.at - 0.045], materials.darkPanel, 'Junction box', 0.006, 1);
  hose(root, [[d.leg.at, 0.4, -d.leg.at - 0.045], [d.leg.at, 0.47, -0.25], [0.12, 0.6, -0.25], [0.12, 0.68, -0.19], [0.12, 0.72, -0.176]], 0.007, materials.hose, 'Test cable', { segments: 16, radialSegments: 6 });

  return {
    root,
    setLid(open) { hinge.rotation.z = d.lid.openAngle * open; },
  };
}

/** RejectChute: a red sloping plate with side walls and an end plate, on two grey legs. */
function createRejectChute(materials, definition) {
  const c = definition.chute;
  const [cx] = c.position;
  const root = group(null, 'RejectChute', c.position);
  const angle = Math.atan2(c.topY - c.lowY, c.lowX - c.topX);
  const length = Math.hypot(c.lowX - c.topX, c.topY - c.lowY);
  const normal = new THREE.Vector2(Math.sin(angle), Math.cos(angle));
  const midX = (c.topX + c.lowX) / 2 - cx;
  const midY = (c.topY + c.lowY) / 2;
  const slope = group(root, 'Chute slope', [midX, midY, 0]);
  slope.rotation.z = -angle;
  roundedBox(slope, [length, c.plate.thickness, c.plate.width], [0, -c.plate.thickness / 2, 0], materials.chuteRed, 'Chute plate', 0.003, 1);
  [-1, 1].forEach((side) => {
    roundedBox(slope, [length, c.wall.height, c.wall.thickness], [0, c.wall.height / 2 - c.plate.thickness, side * c.wall.z], materials.chuteRed, `Chute side wall ${side < 0 ? 'rear' : 'front'}`, 0.003, 1);
  });
  roundedBox(root, [c.endPlate.size[0], c.endPlate.size[1], c.endPlate.size[2] + 2 * c.wall.thickness], [c.endPlate.x - cx, c.topY + c.endPlate.size[1] / 2 - 0.03, 0], materials.chuteRed, 'Chute end plate', 0.003, 1);
  const surfaceAt = (x) => c.topY + ((x - c.topX) / (c.lowX - c.topX)) * (c.lowY - c.topY);
  c.legs.forEach((leg, index) => {
    const top = surfaceAt(leg.x) - c.plate.thickness / Math.cos(angle) - 0.005;
    roundedBox(root, [0.04, top, 0.04], [leg.x - cx, top / 2, 0], materials.standGrey, `Chute leg ${index + 1}`, 0.004, 1);
    box(root, [0.1, 0.01, 0.1], [leg.x - cx, 0.005, 0], materials.frameDark, `Chute foot ${index + 1}`);
  });
  const [a, b] = c.legs;
  cylinderBetween(root, [a.x - cx, 0.25, 0], [b.x - cx, surfaceAt(b.x) - 0.06, 0], 0.01, materials.standGrey, 'Chute brace', 8);
  return { root, angle, normal, surfaceAt };
}

/** RejectBin: a dark grey open-top bin with a red REJECT label on its front face. */
function createRejectBin(materials, definition) {
  const { position, size: [w, h, d], wall } = definition.bin;
  const root = group(null, 'RejectBin', position);
  box(root, [w, wall, d], [0, wall / 2, 0], materials.binGrey, 'Bin floor');
  box(root, [w, h, wall], [0, h / 2, d / 2 - wall / 2], [materials.binGrey, materials.binGrey, materials.binGrey, materials.binGrey, materials.binLabel, materials.binGrey], 'Bin front wall');
  box(root, [w, h, wall], [0, h / 2, -d / 2 + wall / 2], materials.binGrey, 'Bin rear wall');
  [-1, 1].forEach((side) => box(root, [wall, h, d - 2 * wall], [side * (w / 2 - wall / 2), h / 2, 0], materials.binGrey, `Bin side wall ${side < 0 ? 'left' : 'right'}`));
  return { root };
}

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Arm', status.robot],
      ['Last result', status.result],
      ['Good speakers', status.good],
      ['Rejected', status.rejected],
    ],
    bar: {
      fraction: status.testTotal ? Math.min(1, status.testElapsed / status.testTotal) : 0,
      label: `Test ${status.testElapsed} / ${status.testTotal} s   ·   Speed ${status.speed}×`,
    },
  };
}

/**
 * ST3 Sound test & sorting
 * ├── StationBase (slab, markings, rear fence) · StationSign · ControlPanel · StackLight
 * ├── MainBelt (straight line conveyor, z = 0, belt top 0.9 m)
 * ├── TrayStop (stop blade, two locating pads with air cylinders)
 * ├── TestBox (stand › body, window, Lid hinge › Lid, light bar, green and red lamps)
 * ├── TestArm (six-axis arm › … › SpeakerGripper)
 * ├── RejectChute (red sloping plate on two legs)
 * └── RejectBin
 * Products (BluetoothSpeaker › SpeakerTray, SpeakerHousing) are added by the cycle.
 */
export function buildSoundTest(definition = SOUND_TEST) {
  const materials = createSoundTestMaterials(definition);
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: definition.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const { belt } = definition;
  const conveyor = createLineConveyor({ materials, name: 'MainBelt', path: new LinePath([{ kind: 'line', from: [belt.from, 0], to: [belt.to, 0] }]), beltHeight: belt.height, width: belt.width });
  root.add(conveyor.root);

  const trayStop = createTrayStop(materials, definition);
  root.add(trayStop.root);

  const testBox = createTestBox(materials, definition);
  root.add(testBox.root);

  const arm = createSixAxisArm({ materials, position: definition.arm.position, heading: definition.arm.heading, maxGap: definition.arm.maxGap, name: definition.arm.name });
  arm.gripper.root.name = definition.arm.tool;
  root.add(arm.root);

  const chute = createRejectChute(materials, definition);
  root.add(chute.root);
  const bin = createRejectBin(materials, definition);
  root.add(bin.root);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: definition.color, height: definition.sign.height });
  sign.root.name = 'StationSign';
  sign.root.position.set(...definition.sign.position);
  root.add(sign.root);

  const controlPanel = createControlPanel({ materials, title: `${definition.code} · ${definition.title.toUpperCase()}`, describe, stateColors: STATE_COLORS });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(...definition.controlPanel.position);
  controlPanel.root.rotation.y = definition.controlPanel.yaw;
  root.add(controlPanel.root);

  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(...definition.stackLight.position);
  root.add(stackLight.root);

  return { root, materials, conveyor, trayStop, testBox, arm, chute, bin, controlPanel, stackLight };
}
