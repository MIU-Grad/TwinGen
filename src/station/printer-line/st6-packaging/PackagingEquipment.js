import * as THREE from 'three';
import { addMesh, box, cylinder, group, roundedBox } from '../../kit/Geometry.js';
import { createCardboardCaseFactory, getCardboardMaterials } from '../../station-2/CardboardCase.js';
import { createProceduralPallet } from '../../station-3/ProceduralPallet.js';
import { createCartesianGantry } from '../../kit/Robots.js';
import { createTable } from '../../kit/Equipment.js';
import { serialLabel } from '../common/PrinterLineDefinition.js';
import { textLabel } from '../../kit/Materials.js';
import { PACKAGING_DEFINITION } from './PackagingDefinition.js';

/** Roller conveyor along +X (carton line). */
function createRollerConveyor(materials, { start, end, z, beltHeight }) {
  const length = end - start;
  const root = group(null, 'CartonConveyor', [(start + end) / 2, 0, z]);
  [-1, 1].forEach((side) => roundedBox(root, [length, 0.09, 0.04], [0, beltHeight - 0.05, side * 0.34], materials.machineBlue, 'Side frame', 0.006));
  const rollers = [];
  for (let x = -length / 2 + 0.06; x < length / 2; x += 0.11) {
    rollers.push(cylinder(root, 0.024, 0.66, [x, beltHeight - 0.024, 0], materials.stainless, 'Roller', { axis: 'z', segments: 14 }));
  }
  for (let x = -length / 2 + 0.15; x <= length / 2 - 0.1; x += Math.max(0.6, (length - 0.3) / 3)) {
    [-1, 1].forEach((side) => box(root, [0.05, beltHeight - 0.09, 0.05], [x, (beltHeight - 0.09) / 2, side * 0.34], materials.frame, 'Leg'));
  }
  return { root, spin(distance) { rollers.forEach((roller) => { roller.rotation.z = -distance / 0.024; }); } };
}

/** Taper bridge behind the carton station: a tape head on an arm travels along X. */
function createTaper(materials, { z, topY }) {
  const root = group(null, 'CaseTaper', [0, 0, z]);
  const beamY = topY + 0.3;
  [-1, 1].forEach((side) => roundedBox(root, [0.08, beamY, 0.08], [side * 0.62, beamY / 2, -0.38], materials.frame, 'Taper post', 0.008));
  box(root, [1.32, 0.08, 0.08], [0, beamY, -0.38], materials.frame, 'Taper beam');
  const head = group(root, 'TapeHead', [0, 0, 0]);
  box(head, [0.06, 0.05, 0.38], [0, beamY, -0.19], materials.machineGrey, 'Head arm');
  roundedBox(head, [0.14, 0.14, 0.1], [0, topY + 0.22, 0], materials.machineWhite, 'Tape head', 0.012);
  cylinder(head, 0.05, 0.05, [0.03, topY + 0.23, 0], materials.cable.white, 'Tape roll', { axis: 'z', segments: 20 });
  const roller = cylinder(head, 0.02, 0.06, [-0.05, topY + 0.15, 0], materials.rubber, 'Wipe roller', { axis: 'z', segments: 14 });
  return {
    root,
    /** Head X (station) and lowering 0–1 (1 = roller on the carton top). */
    set(x, down) {
      head.position.set(x, down * -0.13, 0);
      roller.rotation.z = -x / 0.02;
    },
  };
}

function createLabeller(materials, { x, z, y }) {
  const root = group(null, 'CartonLabeller', [x, 0, z]);
  roundedBox(root, [0.1, y + 0.2, 0.1], [0, (y + 0.2) / 2, 0.12], materials.frame, 'Labeller column', 0.008);
  roundedBox(root, [0.18, 0.22, 0.2], [0, y + 0.1, 0.1], materials.machineWhite, 'Label printer', 0.012);
  const ram = group(root, 'TampRam', [0, y, 0]);
  cylinder(ram, 0.012, 0.3, [0, 0, 0.15], materials.chrome, 'Tamp rod', { axis: 'z', segments: 12 });
  roundedBox(ram, [0.16, 0.1, 0.02], [0, 0, 0.0], materials.rubber, 'Tamp pad', 0.004);
  return { root, set(tipZ) { ram.position.z = tipZ - z - 0.01; } };
}

export function addPackagingEquipment(parts, definition = PACKAGING_DEFINITION) {
  const { root, materials } = parts;
  const { carton: C, cartonLine, foamMagazine, labeller: L, pallet: P } = definition;
  const gantry = createCartesianGantry({ materials, ...definition.gantry, name: 'PackagingGantry' });
  root.add(gantry.root);

  const cartonConveyor = createRollerConveyor(materials, cartonLine);
  root.add(cartonConveyor.root);
  // Case erector at the carton line's start, with a magazine of flat blanks.
  const erector = group(root, 'CaseErector', [cartonLine.start + 0.45, 0, cartonLine.z]);
  roundedBox(erector, [0.8, 1.5, 0.9], [0, 0.75 + 0.25, 0], materials.machineWhite, 'Erector housing', 0.02);
  addMesh(erector, new THREE.PlaneGeometry(0.6, 0.5), materials.guard, 'Erector window', [0, 1.2, 0.451], { castShadow: false });
  const cardboard = getCardboardMaterials(C);
  for (let index = 0; index < 8; index += 1) box(erector, [0.75, 0.008, 1.05], [-0.1, 0.06 + index * 0.009, -0.75], cardboard.cardboard, 'Flat carton blank');

  const foamTable = createTable(materials, { length: 0.62, width: 0.34, height: foamMagazine.height, name: 'FoamMagazine' });
  foamTable.root.position.set(foamMagazine.x, 0, foamMagazine.z);
  root.add(foamTable.root);
  const createFoam = () => {
    const foam = group(null, 'TopFoam');
    box(foam, [0.57, 0.05, 0.51], [0, 0.025, 0], materials.foam, 'Foam slab');
    // The accessory box sits in a cut-out, 1 mm proud of the foam, so the closed flaps clear it.
    box(foam, [0.2, 0.03, 0.14], [0.12, 0.036, 0.1], cardboard.cardboard, 'Accessory box');
    foam.userData.grasp = new THREE.Vector3(0, 0.03, 0);
    return foam;
  };
  const foamStack = group(root, 'FoamStack', [foamMagazine.x, foamMagazine.height, foamMagazine.z]);
  for (let index = 0; index < 3; index += 1) {
    const spare = createFoam();
    spare.scale.set(0.55, 1, 0.6);
    spare.position.y = index * 0.05;
    foamStack.add(spare);
  }

  const createCase = createCardboardCaseFactory(C, cardboard);
  const createCarton = (serial) => {
    const kase = createCase();
    box(kase.contents, [C.length - 0.02, C.foam, C.width - 0.02], [0, C.wall + C.foam / 2, 0], materials.foam, 'BottomFoam');
    // The bag covers the whole printer up to its spool holder (0.589 m above the carton floor),
    // whose top ends in a die-cut pocket of the top foam (foam from 0.557 m).
    const bag = box(kase.contents, [0.57, 0.556, 0.47], [0, C.wall + C.foam + 0.278, 0], materials.bag, 'DustBag');
    bag.castShadow = false;
    bag.visible = false;
    kase.bag = bag;
    const texture = textLabel({
      width: 512,
      height: 320,
      background: '#ffffff',
      color: '#111',
      border: '#111',
      lines: [
        { text: 'TWINGEN P1 3D PRINTER', size: 40, y: 0.2 },
        { text: serialLabel(serial), size: 64, y: 0.46 },
        { text: '▌▌▍▌▌▍▍▌▌▍▌▍▌▌▍▌▍▌', size: 46, y: 0.7, bold: false },
        { text: 'THIS SIDE UP  ↑↑', size: 30, y: 0.9 },
      ],
    });
    const label = addMesh(kase.root, new THREE.PlaneGeometry(0.2, 0.125), new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6 }), 'ShippingLabel', [-0.12, C.height * 0.55, C.width / 2 + 0.002], { castShadow: false });
    label.visible = false;
    kase.label = label;
    kase.dispose = () => {
      texture.dispose();
      label.material.dispose();
    };
    return kase;
  };

  const cartonTop = cartonLine.beltHeight + C.height;
  const taper = createTaper(materials, { z: cartonLine.z, topY: cartonTop });
  root.add(taper.root);
  const labeller = createLabeller(materials, { x: L.x, z: L.z, y: cartonLine.beltHeight + C.height * 0.55 });
  root.add(labeller.root);

  const pallet = createProceduralPallet({ length: P.length, width: P.width, height: P.height });
  pallet.root.name = 'DispatchPallet';
  pallet.root.position.set(P.x, 0, P.z);
  root.add(pallet.root);
  // Floor marking of the dispatch bay.
  const bay = addMesh(root, new THREE.PlaneGeometry(P.length + 0.3, P.width + 0.3).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2f9a4a, roughness: 0.8, transparent: true, opacity: 0.3, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 'Dispatch bay marking', [P.x, 0.002, P.z], { castShadow: false });
  bay.receiveShadow = true;

  return {
    gantry,
    cartonConveyor,
    taper,
    labeller,
    pallet,
    foamStack,
    createFoam,
    createCarton,
    cartonTop,
  };
}
