import * as THREE from 'three';
import { addMesh, box, cylinder, group, roundedBox } from '../../kit/Geometry.js';
import { PRINTER_LINE } from '../common/PrinterLineDefinition.js';
import { createStationSign, createStatusMonitor } from '../../kit/Equipment.js';
import { INSPECTION_DEFINITION } from './InspectionDefinition.js';

function drawVisionMonitor(context, width, height, data) {
  context.fillStyle = '#0d171e';
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#16303f';
  context.fillRect(0, 0, width, 56);
  context.fillStyle = '#d6e4ec';
  context.font = 'bold 28px Arial, sans-serif';
  context.fillText(`ST5 VISION · ${data.unit}`, 18, 38);
  context.font = '24px Arial, sans-serif';
  context.fillStyle = '#9fb4c0';
  context.fillText(data.step, 18, 92);
  // QC checklist: each line ticks off as the scan reaches it.
  const checks = [
    ['Fasteners present', '22/22'],
    ['Connectors seated & latched', '14/14'],
    ['Cables in clips, no pinch points', '7/7'],
    ['Frame square · belts seated', 'OK'],
    ['Serial / CE / rating labels', 'OK'],
    ['Cosmetic (scratches, dents)', 'OK'],
    ['Test cube 40 mm · bed flatness', data.flatness],
  ];
  context.font = '22px Arial, sans-serif';
  checks.forEach(([label, value], index) => {
    const y = 128 + index * 26;
    const done = data.checked >= ((index + 1) / checks.length) * data.total;
    const failed = done && index === checks.length - 1 && data.failedFeature !== null;
    context.fillStyle = failed ? '#c8231d' : done ? '#2f9a4a' : '#1b2c36';
    context.fillRect(18, y - 16, 18, 18);
    context.fillStyle = done ? '#e6eef2' : '#5f7480';
    context.fillText(label, 46, y);
    context.fillText(done ? value : '…', width - 150, y);
  });
  if (data.verdict) {
    context.fillStyle = data.verdict === 'PASS' ? '#2f9a4a' : '#c8231d';
    context.globalAlpha = 0.92;
    context.fillRect(width - 300, 64, 282, 50);
    context.globalAlpha = 1;
    context.fillStyle = '#ffffff';
    context.font = 'bold 36px Arial, sans-serif';
    context.textAlign = 'center';
    context.fillText(data.verdict === 'PASS' ? 'PASS' : 'REJECT', width - 159, 101);
    context.textAlign = 'left';
  }
}

/** Overhead scanning bridge: rails on four posts, a travelling arch with cameras and lights. */
function createScanner(materials, definition) {
  const { railX, railZ, railY, archHalfZ, archBottom } = definition.scanner;
  const root = group(null, 'VisionScanner');
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => {
    roundedBox(root, [0.1, railY, 0.1], [sx * railX, railY / 2, sz * railZ], materials.frame, 'Scanner post', 0.01);
  }));
  [-1, 1].forEach((sz) => roundedBox(root, [railX * 2 + 0.1, 0.12, 0.1], [0, railY + 0.06, sz * railZ], materials.machineGrey, 'Scanner rail', 0.01));
  const arch = group(root, 'ScanArch');
  roundedBox(arch, [0.12, 0.12, railZ * 2 + 0.14], [0, railY + 0.18, 0], materials.machineWhite, 'Arch beam', 0.012);
  [-1, 1].forEach((sz) => {
    roundedBox(arch, [0.08, railY + 0.12 - archBottom, 0.06], [0, (railY + 0.12 + archBottom) / 2, sz * archHalfZ], materials.machineWhite, 'Arch leg', 0.01);
    box(arch, [0.05, 0.5, 0.02], [0.06, archBottom + 0.45, sz * (archHalfZ - 0.04)], materials.lightBar, 'Side light bar');
    // Side camera looking inwards.
    const camera = group(arch, 'Side camera', [-0.06, archBottom + 0.32, sz * (archHalfZ - 0.05)]);
    roundedBox(camera, [0.06, 0.06, 0.09], [0, 0, 0], materials.plasticBlack, 'Camera body', 0.008);
    cylinder(camera, 0.02, 0.03, [0, 0, -sz * 0.055], materials.lens, 'Camera lens', { axis: 'z', segments: 16 });
  });
  box(arch, [0.06, 0.02, archHalfZ * 2 - 0.1], [0.06, railY + 0.1, 0], materials.lightBar, 'Top light bar');
  [-0.22, 0.22].forEach((z) => {
    const camera = group(arch, 'Top camera', [-0.06, railY + 0.08, z]);
    roundedBox(camera, [0.07, 0.09, 0.07], [0, 0, 0], materials.plasticBlack, 'Camera body', 0.008);
    cylinder(camera, 0.022, 0.03, [0, -0.06, 0], materials.lens, 'Camera lens', { segments: 16 });
  });
  // Laser line: a thin sheet of red light under the arch.
  const laser = addMesh(arch, new THREE.PlaneGeometry(archHalfZ * 2 - 0.1, railY - PRINTER_LINE.beltHeight - 0.05).rotateY(Math.PI / 2), materials.laser, 'Laser sheet', [0, (railY + PRINTER_LINE.beltHeight) / 2, 0], { castShadow: false });
  laser.receiveShadow = false;
  return {
    root,
    set({ x, active }) {
      arch.position.x = x;
      materials.lightBar.emissiveIntensity = active ? 2.2 : 0.15;
      materials.laser.opacity = active ? 0.28 : 0;
    },
  };
}

/** Tamp-pad label applicator in front of the printer's right upright. */
function createLabeller(materials, { x, y, postZ }) {
  const root = group(null, 'Labeller', [x, 0, postZ]);
  roundedBox(root, [0.1, y + 0.15, 0.1], [0, (y + 0.15) / 2, 0], materials.frame, 'Labeller column', 0.008);
  roundedBox(root, [0.24, 0.02, 0.24], [0, 0.01, 0], materials.frameDark, 'Labeller foot', 0.005);
  roundedBox(root, [0.16, 0.2, 0.18], [0, y + 0.1, 0.02], materials.machineWhite, 'Label printer', 0.012);
  cylinder(root, 0.06, 0.04, [0, y + 0.24, 0.02], materials.machineGrey, 'Label roll', { axis: 'x', segments: 20 });
  const ram = group(root, 'TampRam', [0, y, 0]);
  cylinder(ram, 0.012, 0.4, [0, 0, -0.2], materials.chrome, 'Tamp rod', { axis: 'z', segments: 12 });
  roundedBox(ram, [0.06, 0.04, 0.02], [0, 0, -0.41], materials.rubber, 'Tamp pad', 0.004);
  return { root, set(tipZ) { ram.position.z = tipZ - postZ + 0.42; } };
}

/** Pop-up cross transfer at the work position and the reject lane running towards −Z. */
function createRejectLane(materials, definition) {
  const { laneStart, laneEnd } = definition.reject;
  const root = group(null, 'RejectLane');
  const { beltHeight } = PRINTER_LINE;
  const length = laneStart - laneEnd;
  const lane = group(root, 'RejectConveyor', [0, 0, (laneStart + laneEnd) / 2]);
  [-1, 1].forEach((side) => roundedBox(lane, [0.05, 0.1, length], [side * 0.5, beltHeight - 0.06, 0], materials.rejectRed, 'Lane side frame', 0.006));
  const rollers = [];
  for (let z = -length / 2 + 0.05; z < length / 2; z += 0.1) {
    rollers.push(cylinder(lane, 0.022, 0.98, [0, beltHeight - 0.022, z], materials.stainless, 'Roller', { axis: 'x', segments: 14 }));
  }
  [-length / 2 + 0.1, 0, length / 2 - 0.1].forEach((z) => [-1, 1].forEach((side) => {
    box(lane, [0.05, beltHeight - 0.1, 0.05], [side * 0.5, (beltHeight - 0.1) / 2, z], materials.frame, 'Lane leg');
  }));
  box(lane, [0.06, 0.12, 0.06], [0, beltHeight + 0.02, -length / 2 + 0.03], materials.rejectRed, 'End stop');
  // Floor marking of the reject bay.
  const bay = addMesh(root, new THREE.PlaneGeometry(1.3, length - 0.2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xb8302a, roughness: 0.8, transparent: true, opacity: 0.35, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 'Reject bay marking', [0, 0.002, (laneStart + laneEnd) / 2 - 0.1], { castShadow: false });
  bay.receiveShadow = true;
  // Pop-up transfer: rollers between the main conveyor strands.
  const popUp = group(root, 'CrossTransfer');
  for (let x = -0.4; x <= 0.41; x += 0.2) cylinder(popUp, 0.018, 0.36, [x, beltHeight - 0.03, 0], materials.rubber, 'Cross transfer wheel', { axis: 'z', segments: 12 });
  return {
    root,
    setPopUp(raised) { popUp.position.y = raised * 0.03; },
    spin(distance) { rollers.forEach((roller) => { roller.rotation.x = -distance / 0.022; }); },
  };
}

export function addInspectionEquipment(parts, definition = INSPECTION_DEFINITION) {
  const { root, materials } = parts;
  const scanner = createScanner(materials, definition);
  root.add(scanner.root);
  const printerX = PRINTER_LINE.ports.work + PRINTER_LINE.carrier.buildX;
  // QC label goes on the right upright's front face, above the X axis.
  const labelY = PRINTER_LINE.beltHeight + 0.008 + PRINTER_LINE.carrier.thickness + 0.376;
  const labeller = createLabeller(materials, { x: printerX + 0.16, y: labelY, postZ: definition.labeller.postZ });
  root.add(labeller.root);
  const reject = createRejectLane(materials, definition);
  root.add(reject.root);
  const rejectSign = createStationSign(materials, { code: '✕', title: 'Reject bay', color: '#c8231d', height: 2.2 });
  rejectSign.root.name = 'RejectSign';
  rejectSign.root.scale.setScalar(0.5);
  rejectSign.root.position.set(0.85, 0, -1.4);
  rejectSign.root.rotation.y = -Math.PI / 2;
  root.add(rejectSign.root);
  const monitor = createStatusMonitor(materials, { name: 'VisionMonitor', size: [0.8, 0.45], draw: drawVisionMonitor });
  monitor.root.position.set(1.3, 0, 1.0);
  monitor.root.rotation.y = -0.35;
  root.add(monitor.root);
  return { scanner, labeller, reject, monitor, labelY };
}
