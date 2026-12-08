import * as THREE from 'three';
import { smoother } from '../../kit/Motion.js';
import { AssemblyCycle } from '../common/AssemblyCycle.js';
import { queueDriveScrew } from '../../kit/PickPlace.js';
import { queueInstallPart } from '../common/InstallPart.js';
import { CABLE_NAMES, DOCK_PORT, PART_LABELS, PART_ORDER, partScrews, screwPoint } from '../common/PrinterModel.js';
import { WIRING_DEFINITION, WIRING_STATES } from './WiringDefinition.js';

/** Cables in wiring order: motors first (low, under everything), then LCD, hotend, bed, power. */
const CABLE_ORDER = ['Z motor', 'Y motor', 'X motor', 'LCD', 'Hotend', 'Heated bed', 'Power'];

/** ST3 process: fasten the electronics, lay and plug the harness, test continuity. */
export class WiringCycle extends AssemblyCycle {
  constructor({ parts, onUpdate, definition = WIRING_DEFINITION }) {
    super({ parts, code: definition.code, workState: WIRING_STATES.WIRING, inputStage: 'framed', onUpdate });
    this.definition = definition;
  }

  initialStatus() {
    return { robot: 'HOME', gripper: 'OPEN', installed: 0, modules: PART_ORDER.ST3.length, cables: 0, cableTotal: CABLE_NAMES.length, circuit: '—', screwdriver: '—' };
  }

  resetEquipment() {
    const { equipment } = this.parts;
    equipment.gantry.setTool(this.definition.gantry.home);
    equipment.gantry.setGrip(this.definition.openGap);
    equipment.gantry.gripper.setHolding(false);
    equipment.gantry.screwdriver.set(0);
    equipment.gantry.screwdriver.showScrew(false);
    equipment.tester.set('off');
    equipment.setProbe(null);
  }

  planWork(product) {
    const { equipment } = this.parts;
    const { gantry } = equipment;
    const { timing, clearance, grip, openGap, clearAbove } = this.definition;
    const { INSTALL } = WIRING_STATES;
    const { printer } = product;
    const origin = product.printerOrigin();
    this.queue(INSTALL, 'RFID read · wiring plan P1 (4 modules, 7 cables)', 0.3, { installed: 0, cables: 0, circuit: '—' });

    PART_ORDER.ST3.forEach((name, index) => {
      queueInstallPart(this, {
        product,
        name,
        label: PART_LABELS[name],
        robot: gantry,
        state: INSTALL,
        clearance,
        clearAbove: clearAbove[name] ?? 0.2,
        gap: grip[name] ?? grip.default,
        openGap,
        timing,
        insert: name === 'PrintHead' ? new THREE.Vector3(0, 0, this.definition.hotendInsert) : null,
        onInstalled: () => {
          this.status.installed = index + 1;
          if (name === 'PSU') printer.stowAttachedCable(CABLE_NAMES.indexOf('Power'));
          if (name === 'PrintHead') printer.stowAttachedCable(CABLE_NAMES.indexOf('Hotend'));
        },
      });
      partScrews(name).forEach((id, screwIndex, all) => {
        queueDriveScrew(this, {
          gantry,
          point: screwPoint(id).add(origin),
          centerX: origin.x,
          state: INSTALL,
          label: `${PART_LABELS[name]} ${screwIndex + 1}/${all.length}`,
          onDriven: () => printer.setScrew(id, true),
        });
      });
    });

    CABLE_ORDER.forEach((cableName) => this.planCable(product, CABLE_NAMES.indexOf(cableName)));
    this.queueToolMove(gantry, this.definition.gantry.home, WIRING_STATES.WIRING, 'Gantry returning home', timing.home, { robot: 'HOME', gripper: 'OPEN' });
    this.planContinityTest(product);
  }

  /** Tool move whose cable follows the gripper (`follow(printerPoint)` each frame). */
  cableMove(to, label, duration, status, follow) {
    const { gantry } = this.parts.equipment;
    this.queueToolMove(gantry, { ...to, yaw: 0 }, WIRING_STATES.WIRING, label, duration, status, follow ? (progress, pose) => follow(new THREE.Vector3(pose.x, pose.y, pose.z)) : null);
  }

  /** Moves the tool through station-space waypoints at the cable travel speed. */
  cablePath(points, label, status, follow, onEach = null) {
    const { perMetre, min } = this.definition.cable;
    let previous = null;
    points.forEach((point, index) => {
      const duration = previous ? Math.max(min, previous.distanceTo(point) * perMetre) : min;
      this.cableMove({ x: point.x, y: point.y, z: point.z }, label, duration, status, follow);
      if (onEach) this.queue(WIRING_STATES.WIRING, label, 0, {}, { onEnd: () => onEach(index) });
      previous = point;
    });
  }

  planCable(product, index) {
    const { gantry } = this.parts.equipment;
    const { printer } = product;
    const { cable: c, cableSafe } = this.definition;
    const origin = product.printerOrigin();
    const route = printer.cableRoute(index);
    const name = CABLE_NAMES[index];
    const S = (point) => point.clone().add(origin);
    const safeY = origin.y + cableSafe;
    const above = (point, y = safeY) => ({ x: point.x, y, z: point.z });
    const toPrinter = (point) => point.clone().sub(origin);
    const grip = (closing) => this.queue(WIRING_STATES.WIRING, closing ? `Gripping ${name} connector` : `Releasing ${name} connector`, closing ? c.grip : c.release, { gripper: closing ? 'HOLDING' : 'OPEN' }, {
      onUpdate: (progress) => gantry.setGrip(closing ? THREE.MathUtils.lerp(c.open, c.gap, smoother(progress)) : THREE.MathUtils.lerp(c.gap, c.open, smoother(progress))),
      onEnd: () => gantry.gripper.setHolding(closing),
    });
    const coil = S(route.coil);
    const rise = (label, follow) => {
      let start = null;
      this.queue(WIRING_STATES.WIRING, label, c.rise, { robot: 'RISE' }, {
        onStart: () => { start = { ...gantry.state }; },
        onUpdate: (progress) => {
          const y = THREE.MathUtils.lerp(start.y, Math.max(start.y, safeY), smoother(progress));
          gantry.setTool({ ...start, y });
          follow?.(new THREE.Vector3(start.x, y, start.z).sub(origin));
        },
      });
    };
    const plug = (socket, label, follow) => {
      const seat = S(socket.point);
      const entry = seat.clone().addScaledVector(socket.dir, -0.04);
      this.cableMove(above(entry), `Carrying ${name} connector to ${label}`, c.travel, { robot: 'CARRY' }, follow);
      this.cableMove(entry, `Aligning ${name} connector · ${label}`, c.descend, { robot: 'ALIGN' }, follow);
      this.cableMove(seat, `Plugging ${name} · ${label}`, c.insert, { robot: 'INSERT' }, follow);
    };

    // End A (loose cables): out of the harness bag, into the device.
    if (route.kind === 'loose') {
      rise(`Clearing for ${name} cable`);
      this.cableMove(above(coil), `Picking ${name} cable from harness bag`, c.travel, { robot: 'APPROACH', gripper: 'OPEN' }, () => gantry.setGrip(c.open));
      this.cableMove(coil, `Picking ${name} cable from harness bag`, c.descend, { robot: 'PICK' });
      grip(true);
      const carryA = (point) => printer.setCable(index, { mode: 'carryA', grip: toPrinter(point) });
      rise(`Lifting ${name} end A`, carryA);
      plug(route.a, `device socket`, carryA);
      this.queue(WIRING_STATES.WIRING, `${name} end A seated · latch clicked`, 0.1, {}, {
        onEnd: () => printer.setCable(index, { mode: 'pluggedA' }),
      });
      grip(false);
    }

    // End B: take it, lay the cable through each clip, plug it into the mainboard.
    rise(`Clearing for ${name} end B`);
    this.cableMove(above(coil), `Taking ${name} end B`, c.travel, { robot: 'APPROACH', gripper: 'OPEN' }, () => gantry.setGrip(c.open));
    this.cableMove(coil, `Taking ${name} end B`, c.descend, { robot: 'PICK' });
    grip(true);
    let passed = 0;
    const routing = (point) => printer.setCable(index, { mode: 'routing', grip: toPrinter(point), passed });
    rise(`Lifting ${name} end B`, routing);
    const clips = route.clips.map(S);
    // To the first clip from above, then clip to clip low along the frame, pressing into each.
    this.cableMove(above(clips[0]), `Laying ${name} cable`, c.travel, { robot: 'LAYING' }, routing);
    const waypoints = [];
    clips.forEach((clipPoint) => {
      waypoints.push(clipPoint.clone().add(new THREE.Vector3(0, 0.02, 0)));
      waypoints.push(clipPoint.clone().add(new THREE.Vector3(0, 0.004, 0)));
    });
    let step = 0;
    this.cablePath(waypoints, `Laying ${name} cable through clips`, { robot: 'LAYING' }, routing, (waypointIndex) => {
      if (waypointIndex % 2 === 1) {
        step += 1;
        passed = step;
      }
    });
    const board = S(route.b.point);
    this.cableMove({ x: board.x, y: board.y + 0.04, z: board.z }, `${name} cable to mainboard J${route.b.socket}`, c.travel, { robot: 'CARRY' }, routing);
    this.cableMove(board, `Plugging ${name} · mainboard J${route.b.socket}`, c.insert, { robot: 'INSERT' }, routing);
    this.queue(WIRING_STATES.WIRING, `${name} end B seated · J${route.b.socket}`, 0.1, {}, {
      onEnd: () => {
        printer.setCable(index, { mode: 'done' });
        this.status.cables += 1;
      },
    });
    grip(false);
  }

  planContinityTest(product) {
    const { equipment } = this.parts;
    const board = DOCK_PORT.clone().add(product.printerOrigin());
    this.queue(WIRING_STATES.TEST, 'Test lead into dock port', 0.4, { circuit: 'CONNECTING' }, {
      onEnd: () => equipment.setProbe(board),
    });
    this.queue(WIRING_STATES.TEST, 'Continuity & insulation test · 7 circuits', this.definition.continuity, { circuit: 'TESTING' }, {
      onStart: () => equipment.tester.set('testing'),
      onEnd: () => {
        equipment.tester.set('pass');
        this.status.circuit = 'PASS 7/7';
      },
    });
    this.queue(WIRING_STATES.TEST, 'Test lead removed', 0.3, {}, {
      onEnd: () => equipment.setProbe(null),
    });
  }
}
