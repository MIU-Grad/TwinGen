import * as THREE from 'three';
import { addMesh, box, cylinder, group, roundedBox } from '../../station-1/OilGeometry.js';
import { PRINTER_LINE } from '../common/PrinterLineDefinition.js';
import { DOCK_PORT } from '../common/PrinterModel.js';
import { createStatusMonitor } from '../common/LineEquipment.js';
import { CALIBRATION_DEFINITION } from './CalibrationDefinition.js';

function drawTestMonitor(context, width, height, data) {
  context.fillStyle = '#0d171e';
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#16303f';
  context.fillRect(0, 0, width, 56);
  context.fillStyle = '#d6e4ec';
  context.font = 'bold 28px Arial, sans-serif';
  context.fillText(`ST4 TEST BENCH · ${data.unit}`, 18, 38);
  context.font = '24px Arial, sans-serif';
  context.fillStyle = '#9fb4c0';
  context.fillText(data.step, 18, 92);
  // Temperatures.
  const temps = [['Hotend', data.hotend, 215, '#e8661c'], ['Bed', data.bed, 60, '#e3a52b']];
  temps.forEach(([label, value, target, color], index) => {
    const y = 130 + index * 58;
    context.fillStyle = '#7f95a2';
    context.fillText(label, 18, y + 20);
    context.fillStyle = '#1b2c36';
    context.fillRect(120, y, 250, 26);
    context.fillStyle = color;
    context.fillRect(120, y, 250 * Math.min(value / target, 1), 26);
    context.fillStyle = '#e6eef2';
    context.fillText(`${Math.round(value)} / ${target} °C`, 384, y + 20);
  });
  // Bed mesh heat map.
  const cell = 64;
  const x0 = width - cell * 3 - 30;
  const y0 = 110;
  context.fillStyle = '#7f95a2';
  context.fillText('Bed mesh (µm)', x0, y0 - 14);
  data.mesh.forEach((value, index) => {
    const cx = x0 + (index % 3) * cell;
    const cy = y0 + Math.floor(index / 3) * cell;
    if (value === null) {
      context.fillStyle = '#1b2c36';
    } else {
      const t = THREE.MathUtils.clamp((value + 80) / 160, 0, 1);
      context.fillStyle = `rgb(${Math.round(60 + 190 * t)}, ${Math.round(150 - 40 * Math.abs(t - 0.5))}, ${Math.round(220 - 190 * t)})`;
    }
    context.fillRect(cx + 2, cy + 2, cell - 4, cell - 4);
    if (value !== null) {
      context.fillStyle = '#0d171e';
      context.font = 'bold 20px Arial, sans-serif';
      context.fillText(String(value), cx + 12, cy + 38);
      context.font = '24px Arial, sans-serif';
    }
  });
  context.fillStyle = '#e6eef2';
  context.fillText(`Flatness ${data.flatness}   ·   Cube error ${data.dimError}   ·   Print ${Math.round(data.print * 100)} %`, 18, height - 30);
}

/** Lifting shutter over one end of the enclosure (the carrier passes under it). */
function createShutter(materials, { x, halfZ, bottom, height }) {
  const root = group(null, 'Shutter', [x, 0, 0]);
  const panel = group(root, 'ShutterPanel');
  box(panel, [0.03, 0.04, halfZ * 2 - 0.08], [0, bottom, 0], materials.frameDark, 'Shutter bottom rail');
  box(panel, [0.03, 0.04, halfZ * 2 - 0.08], [0, bottom + height, 0], materials.frameDark, 'Shutter top rail');
  addMesh(panel, new THREE.PlaneGeometry(halfZ * 2 - 0.08, height).rotateY(Math.PI / 2), materials.guard, 'Shutter glass', [0, bottom + height / 2, 0], { castShadow: false });
  return { root, set(open) { panel.position.y = open * CALIBRATION_DEFINITION.enclosure.shutterRise; } };
}

export function addCalibrationEquipment(parts, definition = CALIBRATION_DEFINITION) {
  const { root, materials } = parts;
  const { halfX, halfZ, height } = definition.enclosure;
  const enclosure = group(root, 'TestEnclosure');
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => {
    roundedBox(enclosure, [0.06, height, 0.06], [sx * halfX, height / 2, sz * halfZ], materials.aluminium, 'Enclosure post', 0.006);
  }));
  [-1, 1].forEach((sz) => box(enclosure, [halfX * 2, 0.05, 0.05], [0, height, sz * halfZ], materials.aluminium, 'Roof rail'));
  [-1, 1].forEach((sx) => box(enclosure, [0.05, 0.05, halfZ * 2], [sx * halfX, height, 0], materials.aluminium, 'Roof rail'));
  const glass = (w, h, position, rotateY = 0) => {
    const mesh = addMesh(enclosure, new THREE.PlaneGeometry(w, h).rotateY(rotateY), materials.guard, 'Acrylic panel', position, { castShadow: false });
    return mesh;
  };
  glass(halfX * 2 - 0.06, height - 0.1, [0, height / 2, -halfZ]);
  glass(halfX * 2 - 0.06, height - 0.6, [0, 0.3 + (height - 0.6) / 2 + 0.25, halfZ]);
  const roof = addMesh(enclosure, new THREE.PlaneGeometry(halfX * 2, halfZ * 2).rotateX(-Math.PI / 2), materials.guard, 'Roof panel', [0, height, 0], { castShadow: false });
  roof.renderOrder = 1;
  // Fume extraction hood.
  roundedBox(enclosure, [0.5, 0.18, 0.4], [0, height + 0.09, 0], materials.machineGrey, 'Extraction hood', 0.02);
  cylinder(enclosure, 0.09, 0.8, [0, height + 0.58, 0], materials.brushed, 'Extraction duct', { segments: 20 });
  // Lower side panels below the belt.
  [-1, 1].forEach((sz) => box(enclosure, [halfX * 2, 0.6, 0.01], [0, 0.3, sz * halfZ], materials.darkPanel, 'Kick panel'));

  const shutterBottom = PRINTER_LINE.beltHeight + 0.02;
  const shutterHeight = height - shutterBottom - 0.06;
  const shutters = [-1, 1].map((side) => {
    const shutter = createShutter(materials, { x: side * halfX, halfZ, bottom: shutterBottom, height: shutterHeight });
    enclosure.add(shutter.root);
    shutter.set(0);
    return shutter;
  });

  // Docking unit: a pneumatic plug on the rear wall that mates with the mainboard enclosure.
  const dock = group(root, 'DockingUnit');
  // Aligned with the mainboard enclosure's dock port (rear face) on a located carrier.
  const dockY = PRINTER_LINE.beltHeight + PRINTER_LINE.carrier.thickness + 0.008 + DOCK_PORT.y;
  const dockX = PRINTER_LINE.ports.work + PRINTER_LINE.carrier.buildX + DOCK_PORT.x;
  roundedBox(dock, [0.12, 0.12, 0.2], [dockX, dockY, -halfZ + 0.1], materials.machineGrey, 'Dock cylinder', 0.01);
  // Floor-standing bracket that carries the dock cylinder.
  box(dock, [0.06, dockY - 0.06, 0.06], [dockX, (dockY - 0.06) / 2, -halfZ + 0.08], materials.frame, 'Dock stand');
  const plug = group(dock, 'Plug', [dockX, dockY, 0]);
  cylinder(plug, 0.012, 0.34, [0, 0, -0.17], materials.chrome, 'Piston rod', { axis: 'z', segments: 12 });
  roundedBox(plug, [0.034, 0.02, 0.03], [0, 0, -0.015], materials.machineBlue, 'Connector head', 0.004);
  cylinder(plug, 0.006, 0.6, [0.025, 0.02, -0.3], materials.cable.black, 'Plug cable', { axis: 'z', segments: 8 });

  const monitor = createStatusMonitor(materials, { name: 'TestMonitor', size: [0.8, 0.45], draw: drawTestMonitor });
  monitor.root.position.set(1.25, 0, 0.95);
  monitor.root.rotation.y = -0.35;
  root.add(monitor.root);
  // Test rack behind the enclosure.
  roundedBox(root, [0.6, 1.8, 0.5], [-0.3, 0.9, -1.15], materials.darkPanel, 'Test rack', 0.02);
  for (let index = 0; index < 5; index += 1) box(root, [0.5, 0.06, 0.01], [-0.3, 0.5 + index * 0.25, -0.895], materials.machineGrey, 'Rack unit');

  return {
    shutters,
    monitor,
    /** Plug tip Z (station frame). */
    setPlug(tipZ) { plug.position.z = tipZ; },
    dockX,
    dockY,
  };
}
