// ST3 equipment. Hierarchy (all in the station frame, origin on the belt centre line, floor y = 0):
// CheckWheels
// ├── StationBase · StationSign · ControlPanel · StackLight
// ├── LineBelt (kit line conveyor; side rails cut open around x = 0 for the paddle)
// ├── CameraPost (base plate + post)
// ├── CameraHead (riser, arm, junction box, cable) › WheelCamera (body, lens, ring light, lamps)
// ├── PusherPaddle (cylinder, rod, PaddlePlate, stand, valve block, air lines)
// └── RejectBin (chute plates + walls, supports, crate with REJECTS label)
import * as THREE from 'three';
import { box, cylinder, group, hose, lathe, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial, textLabel } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { CHECK } from './CheckWheelsDefinition.js';

function createMaterials() {
  return {
    ...createKitMaterials(),
    crate: new THREE.MeshStandardMaterial({ color: 0x2f6fb0, metalness: 0.05, roughness: 0.6 }),
    chute: new THREE.MeshStandardMaterial({ color: 0x8a9096, metalness: 0.3, roughness: 0.5 }),
    ringLight: createLampMaterial(0xfff6e0),
    lampPass: createLampMaterial(0x2fd06a),
    lampFail: createLampMaterial(0xe0392f),
  };
}

function describe(status) {
  return {
    rows: [
      ['Car', status.unit],
      ['Camera', status.camera],
      ['Wheels found', `${status.wheelsFound} / ${status.wheelTotal}`],
      ['Cars passed', status.passed],
      ['Cars rejected', status.rejected],
    ],
    bar: { fraction: status.wheelsChecked / status.wheelTotal, label: `Wheels checked ${status.wheelsChecked}/${status.wheelTotal}   ·   Speed ${status.speed}×` },
  };
}

/** The kit belt, with both side rails cut open around x = 0 so the paddle can push a car off. */
function createBelt(materials) {
  const { bounds, beltHeight, beltWidth, railGap } = CHECK;
  const path = new LinePath([{ kind: 'line', from: [bounds.minX, 0], to: [bounds.maxX, 0] }]);
  const conveyor = createLineConveyor({ materials, path, beltHeight, width: beltWidth, name: 'LineBelt' });
  const rails = [];
  conveyor.root.traverse((o) => { if (o.name === 'Side rail') rails.push(o); });
  rails.forEach((rail) => {
    const parent = rail.parent;
    const { y, z } = rail.position;
    rail.removeFromParent();
    rail.geometry.dispose();
    const lengths = [[bounds.minX, -railGap], [railGap, bounds.maxX]];
    lengths.forEach(([a, b], i) => {
      roundedBox(parent, [b - a, 0.07, 0.03], [(a + b) / 2, y, z], materials.aluminium, 'Side rail', 0.004, 1).userData.piece = i;
    });
  });
  return conveyor;
}

function createCameraPost(materials) {
  const { post } = CHECK.camera;
  const root = group(null, 'CameraPost');
  root.position.set(post.x, 0, post.z);
  box(root, [0.2, 0.01, 0.2], [0, 0.005, 0], materials.frameDark, 'Post base plate');
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => cylinder(root, 0.008, 0.012, [sx * 0.08, 0.016, sz * 0.08], materials.chrome, 'Anchor bolt', { segments: 8 })));
  roundedBox(root, [post.size, post.height - 0.01, post.size], [0, 0.01 + (post.height - 0.01) / 2, 0], materials.machineGrey, 'Square post', 0.004, 1);
  return root;
}

function createCameraHead(materials) {
  const { post, armY, body, lens, ring } = CHECK.camera;
  const root = group(null, 'CameraHead');
  roundedBox(root, [0.04, 0.15, 0.04], [post.x, 1.325, post.z], materials.machineGrey, 'Riser', 0.004, 1);
  roundedBox(root, [0.04, 0.04, post.z + 0.02], [post.x, armY, post.z / 2 - 0.01 + 0.01], materials.machineGrey, 'Arm along Z', 0.004, 1);
  roundedBox(root, [0.54, 0.04, 0.04], [-0.25, armY, 0], materials.machineGrey, 'Arm along X', 0.004, 1);
  roundedBox(root, [0.04, 0.05, 0.04], [post.x + 0.04, 1.32, post.z], materials.plasticBlack, 'Junction box', 0.004, 1);
  hose(root, [[0.03, 1.36, 0], [0.05, 1.40, 0], [0.05, 1.465, 0], [-0.5, 1.465, 0], [-0.5, 1.465, 0.2], [-0.47, 1.43, 0.3], [-0.46, 1.345, 0.3]], 0.004, materials.hose, 'Camera cable');

  const camera = group(root, 'WheelCamera', [0, 0, 0]);
  const [bw, bh, bd] = body.size;
  roundedBox(camera, [bw, bh, bd], [0, body.y0 + bh / 2, 0], materials.plasticBlack, 'Camera body', 0.005, 1);
  cylinder(camera, lens.radius, lens.length, [0, body.y0 - lens.length / 2, 0], materials.lens, 'Camera lens', { segments: 20 });
  const lamp = lathe(camera, [[ring.inner, 0], [ring.outer, 0], [ring.outer, ring.thick], [ring.inner, ring.thick], [ring.inner, 0]], [0, ring.y, 0], materials.ringLight, 'Ring light', { segments: 28 });
  const pass = box(camera, [0.014, 0.014, 0.004], [-0.014, body.y0 + 0.09, bd / 2 + 0.002], materials.lampPass, 'Pass lamp');
  const fail = box(camera, [0.014, 0.014, 0.004], [0.014, body.y0 + 0.09, bd / 2 + 0.002], materials.lampFail, 'Fail lamp');
  return { root, camera, lamp, pass, fail };
}

function createPaddle(materials) {
  const { paddle } = CHECK;
  const root = group(null, 'PusherPaddle');
  const y = paddle.plateY;
  const bodyLength = paddle.capRearZ - paddle.capFrontZ;
  cylinder(root, 0.025, bodyLength, [0, y, (paddle.capFrontZ + paddle.capRearZ) / 2], materials.aluminium, 'Cylinder body', { axis: 'z', segments: 24 });
  [paddle.capFrontZ + 0.01, paddle.capRearZ - 0.01].forEach((z, i) => cylinder(root, 0.028, 0.02, [0, y, z], materials.plasticBlack, `Cylinder end cap ${i + 1}`, { axis: 'z', segments: 20 }));
  const rod = cylinder(root, 0.01, 1, [0, y, 0.17], materials.chrome, 'Paddle rod', { axis: 'z', segments: 12 });
  const plate = roundedBox(root, paddle.plate, [0, y, paddle.restZ], materials.machineBlue, 'PaddlePlate', 0.003, 1);
  roundedBox(root, [0.05, 0.9, 0.06], [0, 0.45, 0.61], materials.machineGrey, 'Paddle stand', 0.004, 1);
  box(root, [0.15, 0.01, 0.12], [0, 0.005, 0.61], materials.frameDark, 'Stand foot plate');
  roundedBox(root, [0.05, 0.07, 0.05], [0.055, 0.7, 0.61], materials.plasticBlack, 'Valve block', 0.004, 1);
  [[paddle.capFrontZ, 0.03], [paddle.capRearZ - 0.02, -0.03]].forEach(([z, dx], i) => {
    cylinder(root, 0.007, 0.016, [dx, y + 0.032, z + (i ? 0 : 0.01)], materials.chrome, `Air fitting ${i + 1}`, { segments: 10 });
  });
  hose(root, [[0.055, 0.735, 0.62], [0.08, 0.85, 0.5], [0.07, 1.0, 0.4], [0.03, 1.0, 0.3], [0.03, y + 0.04, paddle.capFrontZ + 0.01]], 0.003, materials.airLine, 'Air line front');
  hose(root, [[0.055, 0.735, 0.6], [0.06, 0.9, 0.58], [-0.03, 1.0, paddle.capRearZ - 0.02], [-0.03, y + 0.04, paddle.capRearZ - 0.02]], 0.003, materials.airLine, 'Air line rear');
  const set = (zc) => {
    plate.position.z = zc;
    rod.scale.z = paddle.capFrontZ - zc - 0.005;
    rod.position.z = (paddle.capFrontZ + zc + 0.005) / 2;
  };
  set(paddle.restZ);
  return { root, plate, set };
}

/** A sloped plate between two [z, y] points of the chute surface, its top face on the line. */
function slab(parent, materials, [z1, y1], [z2, y2], name, widthX, thick, centreX = 0, lift = 0) {
  const dz = z1 - z2;
  const dy = y1 - y2;
  const length = Math.hypot(dz, dy);
  const angle = -Math.atan2(dy, dz);
  const normal = new THREE.Vector3(0, Math.cos(angle), Math.sin(angle));
  const mid = new THREE.Vector3(centreX, (y1 + y2) / 2, (z1 + z2) / 2).addScaledVector(normal, lift - thick / 2);
  const mesh = box(parent, [widthX, thick, length], [mid.x, mid.y, mid.z], materials.chute, name);
  mesh.rotation.x = angle;
  return mesh;
}

function createBin(materials) {
  const { chute, bin } = CHECK;
  const root = group(null, 'RejectBin');
  const chuteGroup = group(root, 'Reject chute');
  for (let i = 0; i < chute.length - 1; i += 1) {
    slab(chuteGroup, materials, chute[i], chute[i + 1], 'Chute plate', 0.2, 0.01);
    [-1, 1].forEach((side) => slab(chuteGroup, materials, chute[i], chute[i + 1], 'Chute side wall', 0.01, 0.04, side * 0.095, 0.04));
  }
  [-1, 1].forEach((side) => {
    box(chuteGroup, [0.03, 0.7, 0.03], [side * 0.09, 0.35, -0.2], materials.machineGrey, 'Chute support leg');
    box(chuteGroup, [0.06, 0.01, 0.06], [side * 0.09, 0.005, -0.2], materials.frameDark, 'Chute foot');
  });
  const [cx, cz] = bin.center;
  const [bw, bh, bd] = bin.size;
  const w = bin.wall;
  const crate = group(root, 'Reject crate', [cx, 0, cz]);
  roundedBox(crate, [bw, w, bd], [0, w / 2, 0], materials.crate, 'Crate floor', 0.004, 1);
  [-1, 1].forEach((s) => {
    roundedBox(crate, [bw, bh, w], [0, bh / 2, s * (bd / 2 - w / 2)], materials.crate, s > 0 ? 'Crate front wall' : 'Crate back wall', 0.004, 1);
    roundedBox(crate, [w, bh, bd], [s * (bw / 2 - w / 2), bh / 2, 0], materials.crate, 'Crate side wall', 0.004, 1);
  });
  const label = new THREE.MeshStandardMaterial({ map: textLabel({ width: 256, height: 80, background: '#f2c200', color: '#111', lines: [{ text: 'REJECTS', size: 56, y: 0.5 }] }), roughness: 0.6 });
  box(crate, [0.2, 0.06, 0.006], [0, 0.3, bd / 2 + 0.003], label, 'REJECTS label');
  root.userData.labelMaterial = label;
  return root;
}

export function buildCheckWheels() {
  const materials = createMaterials();
  const { bounds } = CHECK;
  const root = group(null, `${CHECK.code} ${CHECK.title}`);

  const base = createStationBase({ materials, bounds, walkwayZ: CHECK.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const conveyor = createBelt(materials);
  root.add(conveyor.root);

  root.add(createCameraPost(materials));
  const head = createCameraHead(materials);
  root.add(head.root);
  const paddle = createPaddle(materials);
  root.add(paddle.root);
  const bin = createBin(materials);
  root.add(bin);

  const sign = createStationSign(materials, { code: CHECK.code, title: CHECK.title, color: CHECK.color });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, bounds.minZ + 0.45);
  root.add(sign.root);

  const controlPanel = createControlPanel({
    materials,
    title: 'ST3 · CHECK WHEELS',
    describe,
    stateColors: { INFEED: '#4fb3e8', CHECKING: '#5d8de0', REJECTING: '#e05a4f', OUTPUT: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516', IDLE: '#f2a516' },
  });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(-1.3, 0, 0.95);
  controlPanel.root.rotation.y = 0.3;
  root.add(controlPanel.root);

  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(1.5, 0, -0.6);
  root.add(stackLight.root);

  return { root, materials, conveyor, head, paddle, bin, controlPanel, stackLight };
}
