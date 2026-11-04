import * as THREE from 'three';
import { box, cylinder, group, roundedBox } from '../../station-1/OilGeometry.js';
import { createLampMaterial, setLamp } from '../../station-1/OilMaterials.js';
import { createTable } from '../common/LineEquipment.js';
import { PART_NUMBERS, PART_LABELS, createPartCopy, partPose, rotationFor } from '../common/PrinterModel.js';
import { textLabel } from '../common/PrinterMaterials.js';
import { PRINTER_LINE } from '../common/PrinterLineDefinition.js';
import { createScaraRobot } from '../common/Robots.js';
import { KITTING_DEFINITION } from './KittingDefinition.js';

const BIN_COLORS = [0x2d62ad, 0xd9a81e, 0xb8302a, 0x2f9a4a];
/** Height of each part's centre above the surface it rests on, in its kit orientation. */
const restHeight = (name) => partPose(name, 'kit').at.y - PRINTER_LINE.tray.floor;

function partLabel(name, width = 0.09) {
  const texture = textLabel({
    width: 256,
    height: 96,
    background: '#ffffff',
    color: '#111',
    lines: [{ text: PART_NUMBERS[name], size: 40, y: 0.35 }, { text: PART_LABELS[name], size: 22, y: 0.75, bold: false }],
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, width * 0.375), new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  mesh.name = `Location label ${PART_NUMBERS[name]}`;
  return mesh;
}

/** Pick-to-light module: a lamp with its own material (one per location). */
function pickLight(parent, materials, position) {
  const lamp = createLampMaterial(0x39d353);
  const module = group(parent, 'Pick-to-light', position);
  roundedBox(module, [0.05, 0.022, 0.018], [0, 0, 0], materials.plasticBlack, 'PTL housing', 0.004);
  roundedBox(module, [0.03, 0.012, 0.004], [0, 0, 0.009], lamp, 'PTL lamp', 0.002);
  return lamp;
}

/** Open-top plastic tote (inner size `w` × `d`), origin at the floor of its inside. */
function createTote(materials, { w, d, height = 0.08 }) {
  const root = group(null, 'Tote');
  const wall = 0.006;
  box(root, [w + wall * 2, 0.006, d + wall * 2], [0, -0.003, 0], materials.toteBlue, 'Tote floor');
  [-1, 1].forEach((side) => {
    box(root, [w + wall * 2, height, wall], [0, height / 2 - 0.006, side * (d / 2 + wall / 2)], materials.toteBlue, 'Tote wall');
    box(root, [wall, height, d], [side * (w / 2 + wall / 2), height / 2 - 0.006, 0], materials.toteBlue, 'Tote wall');
  });
  return root;
}

/** Gravity flow rack with coloured part bins behind the cell (the supermarket's stock). */
function createFlowRack(materials, { x, z, length }) {
  const root = group(null, 'FlowRack', [x, 0, z]);
  const depth = 0.7;
  const height = 1.9;
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => {
    roundedBox(root, [0.05, height, 0.05], [sx * (length / 2), height / 2, sz * (depth / 2)], materials.machineBlue, 'Rack upright', 0.006);
  }));
  [0.45, 0.95, 1.45].forEach((y, level) => {
    const shelf = group(root, `Shelf ${level + 1}`, [0, y, 0]);
    shelf.rotation.x = -0.12;
    box(shelf, [length, 0.02, depth], [0, 0, 0], materials.aluminium, 'Roller track');
    const bins = 5;
    for (let index = 0; index < bins; index += 1) {
      const bx = -length / 2 + (index + 0.5) * (length / bins);
      const colour = new THREE.MeshStandardMaterial({ color: BIN_COLORS[(index + level) % BIN_COLORS.length], roughness: 0.55 });
      roundedBox(shelf, [length / bins - 0.04, 0.16, depth - 0.1], [bx, 0.09, 0], colour, 'Stock bin', 0.008);
    }
  });
  return { root };
}

/**
 * ST1's supermarket and robot. Every location holds real copies of its part, resting in the
 * same orientation as in the kit tray, so the robot never re-orients a part on the way.
 */
export function addKittingEquipment(parts, definition = KITTING_DEFINITION) {
  const { root, materials } = parts;
  const { toteTable, totes, cradle, bedNest, frameNest } = definition;
  const sources = {};
  const lamps = {};
  const addSource = (name, container, slots, lampPosition) => {
    const copies = slots.map(() => {
      const copy = createPartCopy(name, materials);
      container.add(copy);
      return copy;
    });
    sources[name] = { container, slots, copies };
    lamps[name] = pickLight(container, materials, lampPosition);
  };

  // Tote table: one tote per small part, two parts per tote, a part-number label on each.
  const table = createTable(materials, { length: toteTable.length, width: toteTable.width, height: toteTable.height, name: 'ToteTable' });
  table.root.position.set(toteTable.x, 0, toteTable.z);
  root.add(table.root);
  Object.entries(totes).forEach(([name, tote]) => {
    const container = group(root, `Tote ${PART_NUMBERS[name]}`, [tote.x, toteTable.height + 0.006, tote.z]);
    container.add(createTote(materials, { w: tote.size[0], d: tote.size[1] }));
    const pitch = tote.size[0] / 2;
    const h = restHeight(name);
    const slots = [[-pitch / 2, h, 0], [pitch / 2, h, 0]].map(([x, y, z]) => new THREE.Vector3(x, y, z));
    addSource(name, container, slots, [0, 0.03, tote.size[1] / 2 + 0.018]);
    const label = partLabel(name, 0.08);
    label.position.set(-tote.size[0] / 2 + 0.045, 0.035, tote.size[1] / 2 + 0.0065);
    container.add(label);
  });

  // Long-part cradle: two V-saddle bars across the lanes; each part rests on both saddles.
  const cradleTable = createTable(materials, { length: cradle.length, width: cradle.width, height: cradle.height, name: 'LongPartCradle' });
  cradleTable.root.position.set(cradle.x, 0, cradle.z);
  root.add(cradleTable.root);
  [-0.15, 0.15].forEach((dz) => {
    const saddle = group(root, 'V-saddle bar', [cradle.x, cradle.height, cradle.z + dz]);
    box(saddle, [cradle.length - 0.04, 0.012, 0.04], [0, 0.006, 0], materials.printedBlack, 'Saddle bar');
    Object.values(cradle.lanes).forEach((laneX) => {
      [-1, 1].forEach((side) => box(saddle, [0.008, 0.012, 0.04], [laneX - cradle.x + side * 0.03, 0.018, 0], materials.printedBlack, 'Saddle lip'));
    });
  });
  Object.entries(cradle.lanes).forEach(([name, laneX]) => {
    const container = group(root, `Cradle lane ${PART_NUMBERS[name]}`, [laneX, cradle.height + 0.012, cradle.z]);
    addSource(name, container, [new THREE.Vector3(0, restHeight(name), 0)], [0, -0.03, cradle.width / 2 + 0.005]);
    const label = partLabel(name, 0.07);
    label.position.set(0, -0.045, cradle.width / 2 + 0.002);
    container.add(label);
  });

  // Bed nest: four corner posts on a stand, beds stacked.
  const bedStand = createTable(materials, { length: 0.34, width: 0.34, height: bedNest.height, name: 'BedNest' });
  bedStand.root.position.set(bedNest.x, 0, bedNest.z);
  root.add(bedStand.root);
  const bedContainer = group(root, 'Bed stack', [bedNest.x, bedNest.height, bedNest.z]);
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => box(bedContainer, [0.02, 0.2, 0.02], [sx * 0.13, 0.1, sz * 0.13], materials.safetyYellow, 'Nest corner post')));
  const bedH = restHeight('Bed');
  addSource('Bed', bedContainer, Array.from({ length: bedNest.stack }, (_, index) => new THREE.Vector3(0, bedH + index * 0.092, 0)).reverse(), [0, 0.04, 0.17]);
  const bedLabel = partLabel('Bed', 0.08);
  bedLabel.position.set(0, -0.06, 0.171);
  bedContainer.add(bedLabel);

  // Base frame nest (fed from the Y-axis pre-assembly cell): plate with locating blocks.
  const frameStand = createTable(materials, { length: 0.56, width: 0.5, height: frameNest.height, name: 'FrameNest' });
  frameStand.root.position.set(frameNest.x, 0, frameNest.z);
  root.add(frameStand.root);
  const frameContainer = group(root, 'Frame nest', [frameNest.x, frameNest.height, frameNest.z]);
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => box(frameContainer, [0.044, 0.008, 0.044], [sx * 0.16, 0.004, sz * 0.18], materials.printedBlack, 'Frame locator')));
  addSource('BaseFrame', frameContainer, [new THREE.Vector3(0, partPose('BaseFrame', 'asm').at.y, 0)], [0.23, 0.02, 0.25]);
  const frameLabel = partLabel('BaseFrame', 0.09);
  frameLabel.position.set(-0.15, -0.02, 0.251);
  frameContainer.add(frameLabel);

  const flowRack = createFlowRack(materials, { x: 0.2, z: definition.rack.z, length: 1.7 });
  root.add(flowRack.root);

  const scara = createScaraRobot({ materials, ...definition.scara });
  root.add(scara.root);
  cylinder(root, 0.2, 0.02, [definition.scara.position[0], 0.01, definition.scara.position[2]], materials.safetyYellow, 'Robot keep-out ring', { segments: 28 });

  const kitRotation = (name) => (name === 'BaseFrame' ? { yaw: 0, swing: 0 } : partPose(name, 'kit'));

  const equipment = {
    scara,
    sources,

    /** Puts every location back to full (kanban replenishment). */
    restock() {
      Object.entries(sources).forEach(([name, source]) => {
        const { yaw, swing } = kitRotation(name);
        source.copies.forEach((copy, index) => {
          source.container.add(copy);
          copy.position.copy(source.slots[index]);
          copy.quaternion.copy(rotationFor(yaw, swing));
          copy.visible = true;
        });
        source.next = 0;
      });
    },

    /** Station-space source pose of the next copy of a part: { point (grasp), yaw, swing, copy }. */
    sourceOf(name) {
      const source = sources[name];
      const copy = source.copies[source.next % source.copies.length];
      source.next += 1;
      const { yaw, swing } = kitRotation(name);
      root.updateMatrixWorld(true);
      const point = copy.localToWorld(copy.userData.grasp.clone());
      root.worldToLocal(point);
      return { point, yaw, swing, copy };
    },

    setPickLight(name) {
      Object.entries(lamps).forEach(([key, lamp]) => setLamp(lamp, key === name, 2));
    },
  };
  equipment.restock();
  equipment.setPickLight(null);
  return equipment;
}
