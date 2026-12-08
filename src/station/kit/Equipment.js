import * as THREE from 'three';
import { addMesh, box, canvasTexture, cylinder, cylinderGeometry, group, roundedBox } from './Geometry.js';
import { createLampMaterial, setLamp } from './Materials.js';

const BELT_TILE = 0.5;
const PULLEY_RADIUS = 0.035;

/**
 * Twin-strand pallet conveyor (the standard transport of assembly lines): two narrow belts on
 * aluminium profiles carry the work carrier by its edges. Runs along +X from `start` to `end`.
 *
 * Size: `beltHeight` (belt top above the floor), `strandZ` (strand centre lines at ±strandZ),
 * `strandWidth`, and `carrierLength` (sets where the stop and the index pins sit).
 * Options: `stopX` adds a pneumatic stop and a lift-and-locate unit at that X (the station's
 * work position); `lifts` adds lift units at the given X (carrier to / from the return line);
 * `returnLine` draws the empty-carrier return strands underneath.
 * `advance(distance)` scrolls both belts and turns the pulleys by the distance a carrier moved.
 */
export function createPalletConveyor({ materials, name = 'PalletConveyor', start, end, beltHeight, strandZ, strandWidth, carrierLength, stopX = null, lifts = [], returnLine = true, drive = true }) {
  const length = end - start;
  const half = length / 2;
  const root = group(null, name, [(start + end) / 2, 0, 0]);

  const beltMaterial = materials.belt.clone();
  beltMaterial.map = materials.belt.map.clone();
  beltMaterial.map.repeat.set(length / BELT_TILE, 0.25);
  beltMaterial.map.needsUpdate = true;

  const pulleys = [];
  [-1, 1].forEach((side) => {
    const z = side * strandZ;
    roundedBox(root, [length, 0.08, 0.045], [0, beltHeight - 0.05, z + side * 0.012], materials.aluminium, 'Strand profile', 0.005);
    box(root, [length - 0.02, 0.006, strandWidth], [0, beltHeight - 0.003, z], beltMaterial, 'Strand belt');
    box(root, [length, 0.03, 0.01], [0, beltHeight + 0.012, z + side * (strandWidth / 2 + 0.012)], materials.guide, 'Side guide');
    [-1, 1].forEach((endSide) => {
      pulleys.push(addMesh(root, cylinderGeometry(PULLEY_RADIUS, strandWidth + 0.01, { axis: 'z', segments: 20 }), materials.beltReturn, 'Pulley', [endSide * (half - PULLEY_RADIUS), beltHeight - PULLEY_RADIUS, z]));
    });
  });
  // Cross ties and legs.
  const legCount = Math.max(2, Math.ceil(length / 1.4) + 1);
  for (let index = 0; index < legCount; index += 1) {
    const x = -half + 0.12 + (index * (length - 0.24)) / (legCount - 1);
    box(root, [0.05, 0.05, strandZ * 2 + 0.06], [x, beltHeight - 0.11, 0], materials.aluminium, 'Cross tie');
    [-1, 1].forEach((side) => {
      roundedBox(root, [0.05, beltHeight - 0.14, 0.05], [x, (beltHeight - 0.14) / 2 + 0.03, side * (strandZ + 0.012)], materials.aluminium, 'Leg', 0.005);
      cylinder(root, 0.035, 0.012, [x, 0.006, side * (strandZ + 0.012)], materials.rubber, 'Levelling foot', { segments: 16 });
    });
    box(root, [0.04, 0.04, strandZ * 2], [x, 0.16, 0], materials.aluminium, 'Lower tie');
  }
  if (returnLine) {
    [-1, 1].forEach((side) => {
      box(root, [length, 0.05, 0.035], [0, 0.32, side * strandZ], materials.aluminium, 'Return strand profile');
      box(root, [length - 0.02, 0.005, 0.04], [0, 0.347, side * strandZ], materials.beltReturn, 'Return belt');
    });
  }
  if (drive) {
    const motor = group(root, 'DriveMotor', [half - 0.2, beltHeight - 0.13, -strandZ - 0.12]);
    cylinder(motor, 0.045, 0.16, [0, 0, 0], materials.motor, 'Motor', { axis: 'x', segments: 20 });
    roundedBox(motor, [0.1, 0.1, 0.09], [0.12, 0, 0.02], materials.motor, 'Gearbox', 0.01);
  }

  // Pneumatic stop pin (between the strands, just ahead of the work position) and the
  // lift-and-locate plate with its two index pins.
  let stop = null;
  let locator = null;
  if (stopX !== null) {
    const localX = stopX - (start + end) / 2;
    const stopRoot = group(root, 'CarrierStop', [localX + carrierLength / 2 + 0.03, 0, 0]);
    cylinder(stopRoot, 0.03, 0.14, [0, beltHeight - 0.13, 0], materials.stainless, 'Stop cylinder', { segments: 16 });
    const pin = roundedBox(stopRoot, [0.03, 0.06, 0.08], [0, beltHeight - 0.03, 0], materials.safetyYellow, 'Stop pin', 0.004);
    stop = {
      /** 0 = retracted below the carrier, 1 = raised in its path. */
      set(raised) { pin.position.y = beltHeight - 0.045 + raised * 0.06; },
    };
    stop.set(0);
    const locate = group(root, 'LiftAndLocate', [localX, 0, 0]);
    cylinder(locate, 0.035, 0.16, [0, beltHeight - 0.2, 0], materials.stainless, 'Lift cylinder', { segments: 16 });
    const plate = group(locate, 'LocatePlate', [0, 0, 0]);
    box(plate, [0.6, 0.014, 0.3], [0, beltHeight - 0.03, 0], materials.frameDark, 'Lift plate');
    [-1, 1].forEach((side) => cylinder(plate, 0.008, 0.04, [side * (carrierLength / 2 - 0.05), beltHeight - 0.005, 0], materials.chrome, 'Index pin', { segments: 10 }));
    locator = {
      /** 0 = lowered, 1 = carrier lifted off the belts and pinned (8 mm). */
      set(raised) { plate.position.y = -0.03 + raised * 0.03; },
      lift: 0.008,
    };
    locator.set(0);
  }

  lifts.forEach((x) => {
    const lift = createLiftUnit(materials, { beltHeight, strandZ });
    lift.position.x = x - (start + end) / 2;
    root.add(lift);
  });

  let travelled = 0;
  return {
    root,
    stop,
    locator,
    advance(distance) {
      travelled += distance;
      beltMaterial.map.offset.x = -(travelled / BELT_TILE) % 1;
      pulleys.forEach((pulley) => { pulley.rotation.z = -travelled / PULLEY_RADIUS; });
    },
  };
}

/** Yellow lift-unit frame that carries carriers between the line and the return line below (sized to a pallet conveyor). */
export function createLiftUnit(materials, { beltHeight, strandZ }) {
  const lift = group(null, 'LiftUnit');
  const height = beltHeight + 0.15;
  [-1, 1].forEach((side) => {
    const z = side * (strandZ + 0.11);
    [-0.63, 0.63].forEach((x) => roundedBox(lift, [0.06, height, 0.06], [x, height / 2, z], materials.safetyYellow, 'Lift column', 0.006));
    box(lift, [1.32, 0.05, 0.05], [0, height, z], materials.safetyYellow, 'Lift header');
  });
  return lift;
}

/** Three-lamp stack light (green run, amber waiting, red alarm) on a pole. */
export function createStackLight(materials, height = 2.1) {
  const root = group(null, 'StackLight');
  cylinder(root, 0.015, height - 0.3, [0, (height - 0.3) / 2, 0], materials.stainless, 'Pole', { segments: 12 });
  cylinder(root, 0.06, 0.012, [0, 0.006, 0], materials.frameDark, 'Base', { segments: 20 });
  const lamps = {};
  [['red', 0xe8352b], ['amber', 0xf2a516], ['green', 0x39d353]].forEach(([key, color], index) => {
    const material = createLampMaterial(color);
    lamps[key] = material;
    cylinder(root, 0.04, 0.08, [0, height - 0.04 - index * 0.085, 0], material, `Lamp ${key}`, { segments: 20 });
  });
  cylinder(root, 0.042, 0.012, [0, height + 0.006, 0], materials.plasticBlack, 'Cap', { segments: 20 });
  cylinder(root, 0.042, 0.04, [0, height - 0.3, 0], materials.plasticBlack, 'Buzzer', { segments: 20 });
  let current = '';
  return {
    root,
    /** 'run' | 'wait' | 'alarm' | 'off' */
    set(mode) {
      if (mode === current) return;
      current = mode;
      setLamp(lamps.green, mode === 'run');
      setLamp(lamps.amber, mode === 'wait');
      setLamp(lamps.red, mode === 'alarm');
    },
  };
}

/**
 * Overhead station sign: number and function on a double-sided panel on two posts.
 *
 * The panel is ONE box whose front and back faces carry the text texture (the coloured border is
 * drawn into the texture). Earlier the text was a separate plane 1 mm in front of a frame box:
 * at viewing distance the depth buffer can't separate them, so the two surfaces fought and the
 * sign flickered between white and the frame colour whenever the camera moved.
 */
export function createStationSign(materials, { code, title, color = '#2c5d8f', height = 3.1 }) {
  const root = group(null, 'StationSign');
  const width = 2.0;
  const panelHeight = 0.46;
  const texture = canvasTexture(1024, 236, (context, w, h) => {
    context.fillStyle = color;
    context.fillRect(0, 0, w, h);
    context.fillStyle = '#f4f6f8';
    context.fillRect(14, 14, w - 28, h - 28);
    context.fillStyle = color;
    context.fillRect(14, 14, 150, h - 28);
    context.fillStyle = '#ffffff';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.font = 'bold 84px Arial, sans-serif';
    context.fillText(code, 89, h / 2 + 4);
    context.fillStyle = '#15212b';
    let size = 76;
    const text = title.toUpperCase();
    context.font = `bold ${size}px Arial, sans-serif`;
    const room = w - 164 - 50;
    const measured = context.measureText(text).width;
    if (measured > room) {
      size = Math.floor((size * room) / measured);
      context.font = `bold ${size}px Arial, sans-serif`;
    }
    context.fillText(text, 164 + (w - 164) / 2, h / 2 + 4);
  });
  texture.anisotropy = 8;
  const face = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6 });
  const edge = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.2 });
  // BoxGeometry material order: +X, −X, +Y, −Y, +Z (front), −Z (back). The back face's UVs
  // read correctly when seen from behind, so the same texture works on both sides.
  const panel = new THREE.Mesh(new THREE.BoxGeometry(width, panelHeight, 0.04), [edge, edge, edge, edge, face, face]);
  panel.name = 'Sign panel';
  panel.position.y = height;
  panel.castShadow = true;
  root.add(panel);
  [-1, 1].forEach((side) => cylinder(root, 0.025, height - panelHeight / 2, [side * 0.9, (height - panelHeight / 2) / 2, -0.035], materials.frame, 'Sign post', { segments: 12 }));
  return { root };
}

/** Plain work table with a steel top. Origin at floor, centre of the table. */
export function createTable(materials, { length, width, height, top = materials.stainless, name = 'Table' }) {
  const root = group(null, name);
  roundedBox(root, [length, 0.04, width], [0, height - 0.02, 0], top, 'Table top', 0.006);
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => {
    box(root, [0.05, height - 0.04, 0.05], [sx * (length / 2 - 0.06), (height - 0.04) / 2, sz * (width / 2 - 0.06)], materials.frame, 'Table leg');
  }));
  box(root, [length - 0.12, 0.04, 0.04], [0, 0.18, width / 2 - 0.06], materials.frame, 'Table rail');
  box(root, [length - 0.12, 0.04, 0.04], [0, 0.18, -width / 2 + 0.06], materials.frame, 'Table rail');
  return { root, topY: height };
}

/**
 * Pedestal monitor with a canvas screen redrawn from live data (`draw(context, w, h, data)`).
 * Faces +Z. Only redraws when the data changes.
 */
export function createStatusMonitor(materials, { name = 'Monitor', size = [0.7, 0.42], height = 1.45, draw }) {
  const root = group(null, name);
  roundedBox(root, [0.36, 0.02, 0.3], [0, 0.01, 0], materials.brushed, 'Monitor base', 0.006);
  roundedBox(root, [0.08, height - 0.2, 0.08], [0, (height - 0.2) / 2, 0], materials.stainless, 'Monitor column', 0.01);
  const head = group(root, 'MonitorHead', [0, height, 0]);
  roundedBox(head, [size[0] + 0.04, size[1] + 0.04, 0.05], [0, 0, 0], materials.plasticBlack, 'Monitor bezel', 0.01);
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = Math.round((768 * size[1]) / size[0]);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  addMesh(head, new THREE.PlaneGeometry(size[0], size[1]), new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }), 'Monitor screen', [0, 0, 0.03], { castShadow: false });
  let lastKey = '';
  return {
    root,
    update(data) {
      const key = JSON.stringify(data);
      if (key === lastKey) return;
      lastKey = key;
      draw(canvas.getContext('2d'), canvas.width, canvas.height, data);
      texture.needsUpdate = true;
    },
  };
}
