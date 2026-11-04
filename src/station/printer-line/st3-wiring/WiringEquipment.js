import * as THREE from 'three';
import { box, cylinder, group, roundedBox } from '../../station-1/OilGeometry.js';
import { createLampMaterial, setLamp } from '../../station-1/OilMaterials.js';
import { createCartesianGantry } from '../common/Robots.js';
import { WIRING_DEFINITION } from './WiringDefinition.js';

/** Harness test board behind the cell: the pre-made harness kits are built and tested here. */
function createHarnessBoard(materials) {
  const root = group(null, 'HarnessBoard', [0.9, 0, -1.1]);
  [-1, 1].forEach((side) => roundedBox(root, [0.05, 1.5, 0.05], [side * 0.65, 0.75, 0], materials.frame, 'Board post', 0.006));
  const board = roundedBox(root, [1.3, 0.8, 0.03], [0, 1.1, 0.02], materials.machineWhite, 'Harness board', 0.01);
  board.rotation.x = -0.15;
  ['black', 'red', 'blue', 'yellow', 'white'].forEach((color, index) => {
    const y = 0.86 + index * 0.11;
    box(root, [1.0, 0.006, 0.006], [0, y, 0.06 - (y - 1.1) * 0.15], materials.cable[color], 'Harness on board');
    box(root, [0.02, 0.014, 0.012], [-0.5, y, 0.065 - (y - 1.1) * 0.15], materials.guide, 'Board connector');
    box(root, [0.02, 0.014, 0.012], [0.5, y, 0.065 - (y - 1.1) * 0.15], materials.guide, 'Board connector');
  });
  return { root };
}

function createContinuityTester(materials) {
  const root = group(null, 'ContinuityTester', [-1.2, 0, -0.75]);
  roundedBox(root, [0.5, 0.9, 0.4], [0, 0.45, 0], materials.machineGrey, 'Tester cabinet', 0.02);
  roundedBox(root, [0.42, 0.25, 0.02], [0, 0.98, 0.15], materials.darkPanel, 'Tester display', 0.01);
  const pass = createLampMaterial(0x39d353);
  const busy = createLampMaterial(0xf2a516);
  cylinder(root, 0.03, 0.02, [-0.1, 0.75, 0.205], pass, 'Pass lamp', { axis: 'z', segments: 16 });
  cylinder(root, 0.03, 0.02, [0.1, 0.75, 0.205], busy, 'Test lamp', { axis: 'z', segments: 16 });
  return {
    root,
    set(mode) {
      setLamp(pass, mode === 'pass');
      setLamp(busy, mode === 'testing');
    },
  };
}

export function addWiringEquipment(parts, definition = WIRING_DEFINITION) {
  const { root, materials } = parts;
  const gantry = createCartesianGantry({ materials, ...definition.gantry, name: 'WiringGantry', frameMaterial: materials.machineBlue, screwdriver: true });
  root.add(gantry.root);
  root.add(createHarnessBoard(materials).root);
  const tester = createContinuityTester(materials);
  root.add(tester.root);
  // Test lead from the tester to the mainboard's dock port while testing.
  const probe = new THREE.Mesh(new THREE.BufferGeometry(), materials.cable.yellow);
  probe.name = 'Test lead';
  root.add(probe);
  const plug = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.018, 0.02), materials.machineBlue);
  plug.name = 'Test lead plug';
  root.add(plug);
  plug.visible = false;
  return {
    gantry,
    tester,
    setProbe(to) {
      probe.geometry.dispose();
      probe.visible = Boolean(to);
      plug.visible = Boolean(to);
      if (!to) {
        probe.geometry = new THREE.BufferGeometry();
        return;
      }
      plug.position.copy(to).add(new THREE.Vector3(0, 0, -0.01));
      const from = new THREE.Vector3(-1.2, 0.9, -0.55);
      const end = to.clone().add(new THREE.Vector3(0, 0, -0.02));
      const mid = from.clone().lerp(end, 0.5).add(new THREE.Vector3(0, -0.2, 0));
      probe.geometry = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(from, mid, end), 32, 0.005, 6, false);
    },
  };
}
