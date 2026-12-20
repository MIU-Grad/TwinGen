// src/station/generated/pizza-topping-opus/PizzaToppingEquipment.js
import * as THREE from 'three';
import {
  addMesh, box, canvasTexture, cylinder, cylinderBetween, group, hose, lathe, roundedBox,
} from '../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial, setLamp, textLabel } from '../../kit/Materials.js';
import { createStationBase } from '../../kit/StationBase.js';
import { createStackLight, createStationSign, createStatusMonitor } from '../../kit/Equipment.js';
import { createControlPanel } from '../../kit/ControlPanel.js';
import { PIZZA_TOPPING, STATE_COLORS } from './PizzaToppingDefinition.js';

/** Kit materials plus this station's own finishes (food, white plastic belt, lamps). */
function createPizzaMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  const kit = createKitMaterials();
  const mottle = canvasTexture(128, 128, (context, width, height) => {
    context.fillStyle = '#e9d2a6';
    context.fillRect(0, 0, width, height);
    let s = 12345;
    const random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < 260; i += 1) {
      context.fillStyle = random() < 0.5 ? 'rgba(196,160,104,0.35)' : 'rgba(250,236,205,0.45)';
      context.beginPath();
      context.arc(random() * width, random() * height, 1 + random() * 4, 0, Math.PI * 2);
      context.fill();
    }
  });
  mottle.wrapS = THREE.RepeatWrapping;
  mottle.wrapT = THREE.RepeatWrapping;
  mottle.colorSpace = THREE.SRGBColorSpace;
  const beltTexture = canvasTexture(256, 256, (context, width, height) => {
    // Brick-bond modular belt: rows of links, every other row offset by half a link.
    context.fillStyle = '#f1f1ec';
    context.fillRect(0, 0, width, height);
    context.strokeStyle = '#c9cac4';
    context.lineWidth = 3;
    const rows = 8;
    const rowH = height / rows;
    for (let r = 0; r < rows; r += 1) {
      context.beginPath();
      context.moveTo(0, r * rowH);
      context.lineTo(width, r * rowH);
      context.stroke();
      const offset = (r % 2) * (width / 4);
      for (let k = 0; k <= 2; k += 1) {
        const x = offset + k * (width / 2);
        context.beginPath();
        context.moveTo(x % width, r * rowH);
        context.lineTo(x % width, (r + 1) * rowH);
        context.stroke();
      }
    }
  });
  beltTexture.wrapS = THREE.RepeatWrapping;
  beltTexture.wrapT = THREE.RepeatWrapping;
  beltTexture.colorSpace = THREE.SRGBColorSpace;
  const { belt } = PIZZA_TOPPING;
  beltTexture.repeat.set((belt.end - belt.start - 0.1) / belt.tile, belt.width / belt.tile);
  return {
    ...kit,
    dough: standard({ color: 0xffffff, map: mottle, roughness: 0.85, metalness: 0 }),
    crust: standard({ color: 0xcf9a4e, roughness: 0.8, metalness: 0 }),
    sauce: standard({ color: 0xa8231a, roughness: 0.4, metalness: 0 }),
    sauceGloss: standard({ color: 0xb8281e, roughness: 0.2, metalness: 0 }),
    cheese: standard({ color: 0xead48a, roughness: 0.75, metalness: 0 }),
    drumGrey: standard({ color: 0x4a4e53, roughness: 0.6, metalness: 0.25 }),
    servoGrey: standard({ color: 0x3b3e42, roughness: 0.5, metalness: 0.4 }),
    cheeseSheet: new THREE.MeshStandardMaterial({ color: 0xfff3c0, roughness: 0.8, transparent: true, opacity: 0.3, depthWrite: false }),
    cheeseShred: standard({ color: 0xfbf1c4, roughness: 0.7, metalness: 0 }),
    beltWhite: standard({ color: 0xffffff, map: beltTexture, roughness: 0.55, metalness: 0 }),
    whitePlastic: standard({ color: 0xf2f2ee, roughness: 0.5, metalness: 0 }),
    pumpBlue: standard({ color: 0x5f7a92, roughness: 0.45, metalness: 0.35 }),
    cameraBody: standard({ color: 0x3a3d42, roughness: 0.5, metalness: 0.4 }),
    cable: standard({ color: 0x8a8d90, roughness: 0.6, metalness: 0.1 }),
    rejectRed: standard({ color: 0xc8302a, roughness: 0.5, metalness: 0.1 }),
  };
}

/** The white modular belt conveyor (written fresh: the kit has only a pallet conveyor). */
function createMainBelt(materials) {
  const d = PIZZA_TOPPING.belt;
  const root = group(null, 'MainBelt');
  const length = d.end - d.start;
  const beltLength = 2 * d.rollerX;
  roundedBox(root, [beltLength, d.thickness, d.width], [0, d.top - d.thickness / 2, 0], materials.beltWhite, 'Belt top run', 0.004, 1);
  box(root, [beltLength - 0.12, 0.008, d.width], [0, d.returnY - 0.004, 0], materials.beltReturn, 'Belt return run');
  const rollers = [-d.rollerX, d.rollerX].map((x, i) => {
    const roller = cylinder(root, d.rollerRadius, d.width, [x, d.top - d.rollerRadius, 0], materials.beltReturn, i ? 'Drive roller' : 'Idler roller', { axis: 'z', segments: 20 });
    cylinder(roller, 0.012, 2 * d.sidePlateZ + 0.04, [0, 0, 0], materials.chrome, i ? 'Drive roller shaft' : 'Idler roller shaft', { axis: 'y', segments: 8 })
      .rotation.x = Math.PI / 2;
    return roller;
  });
  const plateY = d.sidePlateTop - d.sidePlateHeight / 2;
  [-1, 1].forEach((side) => {
    roundedBox(root, [length, d.sidePlateHeight, d.sidePlateThickness], [0, plateY, side * d.sidePlateZ], materials.stainless, side < 0 ? 'Rear side plate' : 'Front side plate', 0.004, 1);
  });
  const legTop = d.sidePlateTop - d.sidePlateHeight;
  d.legX.forEach((x, i) => {
    [-1, 1].forEach((side) => {
      const z = side * d.sidePlateZ;
      box(root, [d.legSize, legTop - 0.03, d.legSize], [x, 0.03 + (legTop - 0.03) / 2, z], materials.stainless, `Belt leg ${i + 1}${side < 0 ? 'R' : 'F'}`);
      cylinder(root, 0.035, 0.03, [x, 0.015, z], materials.rubber, `Belt foot ${i + 1}${side < 0 ? 'R' : 'F'}`, { segments: 12 });
    });
    box(root, [0.03, 0.03, 2 * d.sidePlateZ - d.legSize], [x, d.braceY, 0], materials.stainless, `Belt cross brace ${i + 1}`);
  });
  // Drive: geared motor under the frame on the right, belt guard up to the drive roller.
  const [mx, my, mz] = d.motor.position;
  cylinder(root, d.motor.radius, d.motor.length, [mx, my, mz], materials.machineGrey, 'Belt drive motor', { axis: 'z', segments: 20 });
  roundedBox(root, [0.12, 0.12, 0.08], [mx, my, mz - d.motor.length / 2 - 0.03], materials.machineGrey, 'Belt drive gearbox', 0.008, 1);
  roundedBox(root, [0.16, 0.34, 0.04], [mx, 0.73, -d.sidePlateZ - 0.04], materials.stainless, 'Belt drive guard', 0.008, 1);
  cylinder(root, 0.02, 0.1, [mx, my, mz + d.motor.length / 2 + 0.05], materials.plasticBlack, 'Motor cable gland', { axis: 'z', segments: 8 });

  const map = materials.beltWhite.map;
  return {
    root,
    /** Scrolls the belt texture and turns the rollers by the distance moved this frame. */
    advance(distance) {
      map.offset.x -= distance / d.tile;
      rollers.forEach((roller) => { roller.rotation.z -= distance / d.rollerRadius; });
    },
  };
}

/** Stainless sauce tank behind the belt, with pump, sight glass and hose to the head's junction. */
function createSauceTank(materials) {
  const d = PIZZA_TOPPING.tank;
  const root = group(null, 'SauceTank', d.position);
  lathe(root, [[0, d.bodyBottom], [d.radius - 0.02, d.bodyBottom], [d.radius, d.bodyBottom + 0.02], [d.radius, d.bodyTop], [0, d.bodyTop]],
    [0, 0, 0], materials.stainless, 'Tank body', { segments: 28 });
  lathe(root, [[0, d.bodyTop + 0.06], [0.12, d.bodyTop + 0.05], [0.22, d.bodyTop + 0.02], [d.radius + 0.01, d.bodyTop], [d.radius + 0.01, d.bodyTop - 0.01], [0, d.bodyTop - 0.01]],
    [0, 0, 0], materials.brushed, 'Tank domed lid', { segments: 28 });
  cylinder(root, 0.07, 0.015, [-0.1, d.bodyTop + 0.045, -0.05], materials.stainless, 'Lid hatch', { segments: 16 }).rotation.z = 0.08;
  box(root, [0.03, 0.02, 0.04], [-0.17, d.bodyTop + 0.04, -0.05], materials.chrome, 'Hatch hinge');
  [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([sx, sz], i) => {
    const x = sx * d.radius * 0.62;
    const z = sz * d.radius * 0.62;
    cylinder(root, 0.02, d.bodyBottom - 0.015, [x, 0.015 + (d.bodyBottom - 0.015) / 2, z], materials.stainless, `Tank leg ${i + 1}`, { segments: 10 });
    cylinder(root, 0.03, 0.015, [x, 0.0075, z], materials.rubber, `Tank foot ${i + 1}`, { segments: 10 });
  });
  // Sight glass on the front (+Z) face, with the red sauce level behind it.
  roundedBox(root, [0.06, 0.44, 0.02], [0, 0.5, d.radius + 0.005], materials.stainless, 'Sight glass frame', 0.005, 1);
  box(root, [0.04, 0.24, 0.012], [0, 0.42, d.radius + 0.012], materials.sauce, 'Sauce level');
  box(root, [0.04, 0.4, 0.004], [0, 0.5, d.radius + 0.02], materials.sightGlass, 'Sight glass');
  // Pump on the lid with its outlet fitting.
  const pump = [d.pump[0] - d.position[0], d.pump[1], d.pump[2] - d.position[2]];
  roundedBox(root, [0.15, 0.1, 0.15], pump, materials.pumpBlue, 'Sauce pump', 0.01, 2);
  cylinder(root, 0.04, 0.06, [pump[0], pump[1], pump[2] - 0.1], materials.motor, 'Pump motor', { axis: 'z', segments: 14 });
  cylinder(root, 0.026, 0.03, [pump[0], d.outlet[1] - 0.015, pump[2]], materials.chrome, 'Pump outlet fitting', { segments: 12 });
  return root;
}

/** The 2-axis sauce head over the work position. Returns its root and the moving axes. */
function createSauceHead(materials, root) {
  const d = PIZZA_TOPPING.head;
  const head = group(root, 'SauceHead');
  d.posts.forEach(([x, z], i) => {
    roundedBox(head, [d.postSize, d.postHeight - 0.01, d.postSize], [x, 0.01 + (d.postHeight - 0.01) / 2, z], materials.stainless, `Head post ${i + 1}`, 0.004, 1);
    box(head, [0.12, 0.01, 0.12], [x, 0.005, z], materials.brushed, `Head post plate ${i + 1}`);
  });
  [-0.4, 0.4].forEach((z) => {
    roundedBox(head, [0.64, d.railSize, d.railSize], [0, d.railY, z], materials.stainless, z < 0 ? 'Rear rail' : 'Front rail', 0.004, 1);
  });
  const bridge = group(head, 'Head bridge', [0, 0, 0]);
  roundedBox(bridge, [d.bridgeSize, d.bridgeSize, 0.86], [0, d.bridgeY, 0], materials.stainless, 'Bridge beam', 0.005, 1);
  [-0.4, 0.4].forEach((z) => {
    roundedBox(bridge, [0.09, 0.07, 0.07], [0, d.railY - 0.005, z], materials.machineGrey, z < 0 ? 'Rear slider' : 'Front slider', 0.006, 1);
  });
  cylinder(bridge, 0.025, 0.08, [0, d.railY + 0.07, 0.4], materials.servoGrey, 'X servo motor', { segments: 14 });
  const carriage = group(bridge, 'Head carriage', [0, 0, 0]);
  roundedBox(carriage, d.carriageSize, [0, d.carriageY, 0], materials.machineGrey, 'Carriage block', 0.008, 2);
  cylinder(carriage, 0.025, 0.07, [0.085, d.carriageY, 0], materials.servoGrey, 'Z servo motor', { axis: 'x', segments: 14 });
  const nozzle = group(carriage, 'SauceNozzle', [0, 0, 0]);
  cylinder(nozzle, d.tubeRadius, d.tubeTop - d.tubeBottom, [0, (d.tubeTop + d.tubeBottom) / 2, 0], materials.stainless, 'Drop tube', { segments: 14 });
  cylinder(nozzle, 0.012, d.tubeBottom - d.nozzleTip, [0, (d.tubeBottom + d.nozzleTip) / 2, 0], materials.stainless, 'Nozzle cone', { radiusBottom: 0.004, segments: 14 });
  cylinder(carriage, 0.012, 0.03, [-0.065, d.carriageY, 0], materials.chrome, 'Carriage hose fitting', { axis: 'x', segments: 10 });
  const streamLength = d.nozzleTip - (PIZZA_TOPPING.belt.top + 0.014);
  const stream = cylinder(nozzle, 0.0035, streamLength, [0, d.nozzleTip - streamLength / 2, 0], materials.sauceGloss, 'Sauce stream', { segments: 8 });
  stream.visible = false;

  // Junction on the left rear post's -X face, and a riser up to the hose fitting at its top.
  const [jx, jy, jz] = d.junction;
  roundedBox(head, [0.05, 0.05, 0.05], [jx - 0.02, jy, jz], materials.stainless, 'Hose junction', 0.005, 1);
  cylinder(head, 0.009, 0.45, [jx - 0.02, jy + 0.025 + 0.225, jz], materials.stainless, 'Junction riser', { segments: 10 });
  cylinder(head, 0.016, 0.04, [jx - 0.02, jy + 0.49, jz], materials.chrome, 'Head hose fitting', { segments: 10 });

  // Flexible hose from the fitting at the post top, along the bridge, to the carriage.
  const headHose = addMesh(head, new THREE.BufferGeometry(), materials.hose, 'Nozzle feed hose', [0, 0, 0]);
  const hosePoints = (x, z) => [
    new THREE.Vector3(jx - 0.02, jy + 0.51, jz),
    new THREE.Vector3(jx - 0.03, jy + 0.64, jz + 0.02),
    new THREE.Vector3((x - 0.35) / 2, 1.72, (z - 0.4) / 2),
    new THREE.Vector3(x - 0.12, 1.6, z),
    new THREE.Vector3(x - 0.13, 1.47, z),
    new THREE.Vector3(x - 0.08, d.carriageY, z),
  ];
  let lastHose = '';
  function setNozzle(x, z) {
    bridge.position.x = x;
    carriage.position.z = z;
    const key = `${x.toFixed(4)},${z.toFixed(4)}`;
    if (key === lastHose) return;
    lastHose = key;
    headHose.geometry.dispose();
    headHose.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hosePoints(x, z)), 24, d.headHoseRadius, 6, false);
  }
  setNozzle(0, 0);
  return { root: head, setNozzle, setStream(on) { stream.visible = on; } };
}

/** A flat trapezoid plate in the XY plane (for the hopper's tapered end walls). */
function trapezoidGeometry(topWidth, bottomWidth, height, thickness) {
  const shape = new THREE.Shape();
  shape.moveTo(-bottomWidth / 2, 0);
  shape.lineTo(bottomWidth / 2, 0);
  shape.lineTo(topWidth / 2, height);
  shape.lineTo(-topWidth / 2, height);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  geometry.translate(0, 0, -thickness / 2);
  return geometry;
}

/** Waterfall cheese dispenser: frame, hopper, ribbed drum, falling curtain and catch tray. */
function createCheeseDispenser(materials) {
  const d = PIZZA_TOPPING.dispenser;
  const root = group(null, 'CheeseDispenser', [d.x, 0, 0]);
  d.posts.forEach(([x, z], i) => {
    roundedBox(root, [0.05, d.postHeight - 0.01, 0.05], [x - d.x, 0.01 + (d.postHeight - 0.01) / 2, z], materials.stainless, `Dispenser post ${i + 1}`, 0.004, 1);
    box(root, [0.12, 0.01, 0.12], [x - d.x, 0.005, z], materials.brushed, `Dispenser post plate ${i + 1}`);
  });
  [0.43, 0.87].forEach((x, i) => {
    roundedBox(root, [0.05, 0.05, 0.85], [x - d.x, d.postHeight + 0.025, 0], materials.stainless, `Hopper cross beam ${i + 1}`, 0.004, 1);
  });
  // Hopper: open-top box with lugs on the beams, tapered lower section down to the drum.
  const [hw, hh, hd] = d.hopper.size;
  const hy = d.hopper.center[1];
  const wall = 0.01;
  [-1, 1].forEach((side) => {
    roundedBox(root, [hw, hh, wall], [0, hy, side * (hd / 2 - wall / 2)], materials.stainless, side < 0 ? 'Hopper rear wall' : 'Hopper front wall', 0.003, 1);
    roundedBox(root, [wall, hh, hd], [side * (hw / 2 - wall / 2), hy, 0], materials.stainless, side < 0 ? 'Hopper left wall' : 'Hopper right wall', 0.003, 1);
    box(root, [0.1, 0.015, 0.06], [side * 0.22, d.postHeight + 0.0575, side * 0.15], materials.brushed, side < 0 ? 'Hopper lug left' : 'Hopper lug right');
    box(root, [0.1, 0.015, 0.06], [side * 0.22, d.postHeight + 0.0575, -side * 0.15], materials.brushed, side < 0 ? 'Hopper lug left 2' : 'Hopper lug right 2');
  });
  const bottom = d.hopper.taperBottom;
  const top = hy - hh / 2;
  const taperH = top - bottom;
  const dx = (hw - d.hopper.taperWidth) / 2;
  const slope = Math.hypot(dx, taperH);
  [-1, 1].forEach((side) => {
    const plate = roundedBox(root, [wall, slope, hd], [side * (hw / 2 - dx / 2), bottom + taperH / 2, 0], materials.stainless, side < 0 ? 'Hopper taper left' : 'Hopper taper right', 0.003, 1);
    plate.rotation.z = side * Math.atan2(dx, taperH);
    addMesh(root, trapezoidGeometry(hw, d.hopper.taperWidth, taperH, wall), materials.stainless, side < 0 ? 'Hopper taper rear' : 'Hopper taper front', [0, bottom, side * (hd / 2 - wall / 2)]);
  });
  // Pile of cheese visible at the open top.
  const pile = addMesh(root, new THREE.SphereGeometry(1, 18, 6, 0, Math.PI * 2, 0, Math.PI / 2), materials.cheese, 'Hopper cheese pile', [0, hy + hh / 2 - 0.05, 0]);
  pile.scale.set(hw / 2 - 0.015, 0.06, hd / 2 - 0.015);

  // Drum frame: bars between the posts on each side, shaft through drum and motor.
  const dy = d.drum.y;
  [-0.4, 0.4].forEach((z) => {
    box(root, [0.39, 0.04, 0.03], [0, dy, z], materials.stainless, z < 0 ? 'Drum bar rear' : 'Drum bar front');
  });
  cylinder(root, 0.012, 0.8, [0, dy, 0], materials.chrome, 'Drum shaft', { axis: 'z', segments: 8 });
  const drum = group(root, 'SpreadDrum', [0, dy, 0]);
  cylinder(drum, d.drum.radius, d.drum.length, [0, 0, 0], materials.drumGrey, 'Drum body', { axis: 'z', segments: 20 });
  for (let i = 0; i < d.drum.ribs; i += 1) {
    const a = (i / d.drum.ribs) * Math.PI * 2;
    const rib = box(drum, [0.012, 0.016, d.drum.length], [Math.cos(a) * (d.drum.radius + 0.006), Math.sin(a) * (d.drum.radius + 0.006), 0], materials.drumGrey, `Drum rib ${i + 1}`);
    rib.rotation.z = a;
  }
  cylinder(root, 0.04, 0.1, [0, dy, 0.3], materials.machineGrey, 'Drum motor', { axis: 'z', segments: 16 });

  // Curtain: falling shreds, shown only while a pizza passes.
  const c = d.curtain;
  const shredGeometry = new THREE.BoxGeometry(0.006, 0.002, 0.002);
  const curtainShred = new THREE.BoxGeometry(0.004, 0.0015, 0.014);
  const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.03, c.top - c.bottom, c.width), materials.cheeseSheet);
  sheet.name = 'Cheese sheet';
  sheet.position.set(0, (c.top + c.bottom) / 2, 0);
  sheet.visible = false;
  root.add(sheet);
  const curtain = new THREE.InstancedMesh(curtainShred, materials.cheeseShred, 450);
  curtain.name = 'Cheese curtain';
  curtain.castShadow = false;
  curtain.frustumCulled = false;
  curtain.visible = false;
  root.add(curtain);
  let s = 4242;
  const random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const shreds = Array.from({ length: 450 }, () => ({ x: (random() - 0.5) * 0.026, z: (random() - 0.5) * c.width, phase: random(), spin: random() * Math.PI }));
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const one = new THREE.Vector3(1, 1, 1);
  const point = new THREE.Vector3();
  const zero = new THREE.Vector3(0, 0, 0);
  function setCurtain(on, time, offset = 0) {
    curtain.visible = on;
    sheet.visible = on;
    if (!on) return;
    const fall = c.top - c.bottom;
    shreds.forEach((shred, i) => {
      const f = (time / c.fallTime + shred.phase) % 1;
      point.set(shred.x, c.top - f * f * fall, shred.z);
      euler.set(shred.spin + time * 6, shred.spin, time * 4 + shred.phase * 6);
      quaternion.setFromEuler(euler);
      // Shreds only exist above the pizza: none fall onto the bare belt.
      const lands = shred.z * shred.z + offset * offset < 0.125 * 0.125;
      matrix.compose(point, quaternion, lands ? one : zero);
      curtain.setMatrixAt(i, matrix);
    });
    curtain.instanceMatrix.needsUpdate = true;
  }

  // Catch tray under the belt, on two brackets from the side plates.
  const [tw, th, td] = d.tray.size;
  const ty = d.tray.center[1];
  box(root, [tw, 0.005, td], [0, ty - th / 2 + 0.0025, 0], materials.stainless, 'Catch tray floor');
  [-1, 1].forEach((side) => {
    box(root, [tw, th, 0.01], [0, ty, side * (td / 2 - 0.005)], materials.stainless, side < 0 ? 'Catch tray rear wall' : 'Catch tray front wall');
    box(root, [0.01, th, td], [side * (tw / 2 - 0.005), ty, 0], materials.stainless, side < 0 ? 'Catch tray left wall' : 'Catch tray right wall');
    const plateOuter = PIZZA_TOPPING.belt.sidePlateZ + PIZZA_TOPPING.belt.sidePlateThickness / 2;
    box(root, [0.04, 0.82 - 0.62, 0.01], [0, 0.72, side * (plateOuter + 0.005)], materials.stainless, side < 0 ? 'Tray bracket rear' : 'Tray bracket front');
  });

  return { root, drum, shredGeometry, setCurtain };
}

/** Coverage camera in a stainless hood, with ring light and result lamp strip. */
function createCoverageCamera(materials) {
  const d = PIZZA_TOPPING.camera;
  const root = group(null, 'CoverageCamera', [d.x, 0, 0]);
  const [hx, hz] = d.hood.size;
  [-1, 1].forEach((side) => {
    const z = side * d.postZ;
    roundedBox(root, [0.04, d.postHeight - 0.01, 0.04], [0, 0.01 + (d.postHeight - 0.01) / 2, z], materials.stainless, side < 0 ? 'Camera post rear' : 'Camera post front', 0.004, 1);
    box(root, [0.1, 0.01, 0.1], [0, 0.005, z], materials.brushed, side < 0 ? 'Camera post plate rear' : 'Camera post plate front');
    box(root, [0.04, 0.04, d.postZ - hz / 2], [0, 1.3, side * (d.postZ + hz / 2) / 2], materials.stainless, side < 0 ? 'Hood arm rear' : 'Hood arm front');
  });
  const hood = group(root, 'Camera hood');
  roundedBox(hood, [hx, 0.02, hz], [0, d.hood.topY, 0], materials.stainless, 'Hood top plate', 0.004, 1);
  const skirtH = d.hood.topY - 0.01 - d.hood.bottomY;
  const skirtY = d.hood.bottomY + skirtH / 2;
  [-1, 1].forEach((side) => {
    roundedBox(hood, [hx, skirtH, 0.02], [0, skirtY, side * (hz / 2 - 0.01)], materials.stainless, side < 0 ? 'Hood skirt rear' : 'Hood skirt front', 0.004, 1);
    roundedBox(hood, [0.02, skirtH, hz - 0.04], [side * (hx / 2 - 0.01), skirtY, 0], materials.stainless, side < 0 ? 'Hood skirt left' : 'Hood skirt right', 0.004, 1);
  });
  cylinder(root, 0.04, 0.12, [0, 1.41, 0], materials.cameraBody, 'Camera body', { segments: 18 });
  cylinder(root, 0.025, 0.1, [0, 1.30, 0], materials.lens, 'Camera lens', { segments: 16 });
  const ringMaterial = createLampMaterial(0xffffff);
  const ring = addMesh(root, new THREE.TorusGeometry(0.085, 0.015, 8, 28), ringMaterial, 'Ring light', [0, d.ringY, 0], { castShadow: false });
  ring.rotation.x = Math.PI / 2;
  const lampMaterial = new THREE.MeshStandardMaterial({ color: 0x777a7e, roughness: 0.4, emissive: 0x000000 });
  const [lx, ly, lz] = d.lampStrip;
  roundedBox(root, [0.2, 0.03, 0.012], [lx - d.x, ly, lz - 0.004], lampMaterial, 'Result lamp strip', 0.004, 1);
  // Data cable from the camera body down the rear post to a junction box.
  hose(root, [[0.04, 1.44, 0], [0.08, 1.45, -0.08], [0.06, 1.37, -0.25], [0.03, 1.28, -d.postZ], [0.026, 0.9, -d.postZ], [0.026, 0.33, -d.postZ]],
    0.006, materials.cable, 'Camera data cable', { segments: 24, radialSegments: 5 });
  roundedBox(root, [0.04, 0.06, 0.06], [0.04, 0.3, -d.postZ], materials.machineGrey, 'Camera junction box', 0.004, 1);

  const colors = { PASS: [0x2fd05a, 0x23c44a], FAIL: [0xe23a2a, 0xd4241a] };
  return {
    root,
    setRing(on) { setLamp(ringMaterial, on, 2.2); },
    setResult(result) {
      const color = colors[result];
      lampMaterial.color.setHex(color ? color[0] : 0x777a7e);
      lampMaterial.emissive.setHex(color ? color[1] : 0x000000);
      lampMaterial.emissiveIntensity = color ? 1.4 : 0;
    },
  };
}

/** Pneumatic reject pusher behind the belt. */
function createRejectPusher(materials) {
  const d = PIZZA_TOPPING.pusher;
  const root = group(null, 'RejectPusher', [d.x, 0, 0]);
  roundedBox(root, [0.34, 0.02, 0.4], [0, 0.01, -0.6], materials.stainless, 'Pusher base plate', 0.004, 1);
  roundedBox(root, [0.1, 0.88, 0.1], [0, 0.02 + 0.44, -0.6], materials.stainless, 'Pusher column', 0.006, 1);
  cylinder(root, 0.04, 0.35, [0, d.cylinderY, -0.575], materials.pumpBlue, 'Pusher cylinder', { axis: 'z', segments: 18 });
  [-0.73, -0.42].forEach((z, i) => cylinder(root, 0.045, 0.025, [0, d.cylinderY, z], materials.aluminium, `Cylinder end cap ${i + 1}`, { axis: 'z', segments: 18 }));
  roundedBox(root, [0.11, 0.06, 0.06], [0, 0.92, -0.6], materials.brushed, 'Cylinder clamp', 0.005, 1);
  const rod = cylinder(root, 0.012, 1, [0, d.cylinderY, 0], materials.chrome, 'Pusher rod', { axis: 'z', segments: 10 });
  const [pw, ph, pd] = d.paddle;
  const paddle = roundedBox(root, [pw, ph, pd], [0, 0.955, d.restZ], materials.whitePlastic, 'PusherPaddle', 0.004, 1);
  // Air lines from fittings at both cylinder ends down the column to the valve block.
  [-0.71, -0.44].forEach((z, i) => {
    cylinder(root, 0.009, 0.02, [0, d.cylinderY + 0.045, z], materials.chrome, `Air fitting ${i + 1}`, { segments: 8 });
    const zc = i ? -0.57 : -0.63;
    hose(root, [[0, d.cylinderY + 0.055, z], [0.03, d.cylinderY + 0.07, z + (i ? -0.02 : 0.03)], [0.057, 0.86, zc], [0.057, 0.5, zc], [0.057, 0.335, zc]],
      0.006, materials.airLine, `Air line ${i + 1}`, { segments: 16, radialSegments: 5 });
  });
  roundedBox(root, [0.06, 0.06, 0.08], [0.08, 0.3, -0.6], materials.machineBlue, 'Valve block', 0.005, 1);

  function setPaddle(z) {
    paddle.position.z = z;
    const back = -0.4;
    const front = z - pd / 2;
    rod.scale.z = Math.max(0.001, front - back);
    rod.position.z = (front + back) / 2;
  }
  setPaddle(d.restZ);
  return { root, setPaddle };
}

/** Stainless reject bin with chute, in front of the belt on the output side. */
function createRejectBin(materials) {
  const d = PIZZA_TOPPING.bin;
  const [bx, bz] = d.center;
  const root = group(null, 'RejectBin', [bx, 0, bz]);
  const [w, h, dep] = d.size;
  const y0 = d.feet;
  const yc = y0 + h / 2;
  box(root, [w, d.wall, dep], [0, y0 + d.wall / 2, 0], materials.stainless, 'Bin floor');
  [-1, 1].forEach((side) => {
    roundedBox(root, [w, h, d.wall], [0, yc, side * (dep / 2 - d.wall / 2)], materials.stainless, side < 0 ? 'Bin rear wall' : 'Bin front wall', 0.003, 1);
    roundedBox(root, [d.wall, h, dep], [side * (w / 2 - d.wall / 2), yc, 0], materials.stainless, side < 0 ? 'Bin left wall' : 'Bin right wall', 0.003, 1);
  });
  [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([sx, sz], i) => {
    cylinder(root, 0.02, y0, [sx * (w / 2 - 0.04), y0 / 2, sz * (dep / 2 - 0.04)], materials.stainless, `Bin foot ${i + 1}`, { segments: 10 });
  });
  const label = new THREE.MeshStandardMaterial({ map: textLabel({ width: 512, height: 96, background: '#c8302a', color: '#ffffff', lines: [{ text: 'REJECT', size: 64, y: 0.55 }] }), roughness: 0.5 });
  box(root, [w - 0.04, 0.08, 0.006], [0, 0.4, dep / 2 + 0.003], label, 'Reject band');
  cylinderBetween(root, [-0.1, 0.27, dep / 2 + 0.035], [0.1, 0.27, dep / 2 + 0.035], 0.008, materials.chrome, 'Bin handle', 10);
  [-0.1, 0.1].forEach((x, i) => box(root, [0.012, 0.012, 0.035], [x, 0.27, dep / 2 + 0.0175], materials.chrome, `Handle post ${i + 1}`));
  // Chute from just below the belt edge down into the bin.
  const from = new THREE.Vector3(0, 0.88, 0.30 - bz);
  const to = new THREE.Vector3(0, 0.6, 0.42 - bz);
  const length = from.distanceTo(to);
  const chute = box(root, [w, 0.008, length], [0, (from.y + to.y) / 2, (from.z + to.z) / 2], materials.stainless, 'Reject chute');
  chute.rotation.x = Math.atan2(from.y - to.y, to.z - from.z);
  [-1, 1].forEach((side) => {
    cylinderBetween(root, [side * (w / 2 - 0.03), to.y - 0.005, to.z], [side * (w / 2 - 0.03), y0 + h, -dep / 2 + 0.005], 0.006, materials.stainless, side < 0 ? 'Chute strut left' : 'Chute strut right', 8);
  });
  // Raised catch tray inside the bin, so the rejects lie in view.
  const trayY = 0.4;
  box(root, [w - 0.03, 0.01, dep - 0.03], [0, trayY - 0.005, 0], materials.stainless, 'Bin tray');
  return { root, floorY: trayY };
}

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Sauce head', status.sauceHead],
      ['Camera', status.camera],
      ['Last coverage', `${status.coverage} %`],
      ['Pizzas done', status.completed],
      ['Rejects', status.rejects],
    ],
    bar: { fraction: status.sauceGrams / 80, label: `Sauce ${status.sauceGrams} / 80 g   ·   Speed ${status.speed}×` },
  };
}

function drawMonitor(context, width, height, data) {
  context.fillStyle = '#10161d';
  context.fillRect(0, 0, width, height);
  context.textAlign = 'center';
  context.fillStyle = '#9fb3c8';
  context.font = `bold ${Math.round(height * 0.09)}px sans-serif`;
  context.fillText('PZ1 · COVERAGE CHECK', width / 2, height * 0.13);
  const color = data.result === 'PASS' ? '#2fd05a' : data.result === 'FAIL' ? '#ff4433' : '#6b7785';
  context.fillStyle = color;
  context.font = `bold ${Math.round(height * 0.34)}px sans-serif`;
  context.fillText(data.result, width / 2, height * 0.5);
  context.fillStyle = '#e8eef4';
  context.font = `bold ${Math.round(height * 0.11)}px sans-serif`;
  context.fillText(`Coverage ${data.coverage} %   ·   ${data.unit}`, width / 2, height * 0.7);
  context.fillStyle = '#9fb3c8';
  context.font = `${Math.round(height * 0.09)}px sans-serif`;
  context.fillText(`Done ${data.completed}   ·   Rejects ${data.rejects}`, width / 2, height * 0.88);
}

/**
 * PZ1 Topping
 * ├── StationBase (slab, walkway, rear fence) · StationSign · ControlPanel · StackLight · StatusMonitor
 * ├── MainBelt (top run, return run, rollers, side plates, legs, drive motor)
 * ├── SauceTank (body, lid, pump, sight glass) ── feed hose ──▶ SauceHead's hose junction
 * ├── SauceHead (posts, rails) › Head bridge › Head carriage › SauceNozzle (drop tube, cone, stream)
 * ├── CheeseDispenser (frame, hopper, SpreadDrum, Cheese curtain, catch tray)
 * ├── CoverageCamera (posts, Camera hood, body, lens, Ring light, Result lamp strip, cable)
 * ├── RejectPusher (stand, cylinder, rod, PusherPaddle, air lines) · RejectBin (bin, chute)
 * └── Pizza (made by the cycle; see PizzaProduct.js)
 */
export function buildPizzaTopping(definition = PIZZA_TOPPING) {
  const materials = createPizzaMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: definition.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const belt = createMainBelt(materials);
  root.add(belt.root);
  root.add(createSauceTank(materials));
  const head = createSauceHead(materials, root);
  const dispenser = createCheeseDispenser(materials);
  root.add(dispenser.root);
  const camera = createCoverageCamera(materials);
  root.add(camera.root);
  const pusher = createRejectPusher(materials);
  root.add(pusher.root);
  const bin = createRejectBin(materials);
  root.add(bin.root);

  // Feed hose from the pump outlet up and across to the head's junction (never in mid-air).
  const { outlet } = definition.tank;
  const [jx, jy, jz] = definition.head.junction;
  hose(root, [outlet, [outlet[0], outlet[1] + 0.15, outlet[2]], [-1.2, 1.15, -0.66], [-0.75, 1.12, -0.48], [-0.48, 1.02, -0.41], [jx - 0.045, jy, jz]],
    definition.head.hoseRadius, materials.hose, 'Sauce feed hose', { segments: 32, radialSegments: 8 });

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: definition.color });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, definition.sign.z);
  root.add(sign.root);

  const controlPanel = createControlPanel({ materials, title: 'PZ1 · TOPPING', describe, stateColors: STATE_COLORS });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(...definition.controlPanel.position);
  controlPanel.root.rotation.y = definition.controlPanel.yaw;
  root.add(controlPanel.root);

  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(...definition.stackLight);
  root.add(stackLight.root);

  const monitor = createStatusMonitor(materials, { name: 'StatusMonitor', size: definition.monitor.size, height: definition.monitor.height, draw: drawMonitor });
  monitor.root.position.set(...definition.monitor.position);
  monitor.root.rotation.y = -0.2;
  root.add(monitor.root);

  return {
    root, materials, belt, head, dispenser, camera, pusher, bin, controlPanel, stackLight, monitor,
    shredGeometry: (() => { const g = new THREE.BoxGeometry(...definition.pizza.cheese.shredSize); g.userData.shared = true; return g; })(),
    /** Every frame after the cycle: the monitor shows the last camera result. */
    update(delta, cycle) {
      if (!cycle) return;
      const { status } = cycle;
      monitor.update({ result: cycle.lastResult ?? '—', coverage: status.coverage, unit: cycle.lastUnit ?? '—', completed: status.completed, rejects: status.rejects });
    },
  };
}

