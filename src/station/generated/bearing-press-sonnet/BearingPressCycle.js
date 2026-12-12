// src/station/generated/bearing-press-sonnet/BearingPressCycle.js
import * as THREE from 'three';
import { StepSequencer } from '../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidDuration, trapezoidTravel } from '../../kit/Motion.js';
import { queuePickPlace } from '../../kit/PickPlace.js';
import { createBearing, createShaftPallet } from './BearingPressEquipment.js';
import { BP, BP_STATES } from './BearingPressDefinition.js';

/**
 * The station's process. `plan()` queues one whole unit (20 s): pallet in, bearing placed, press,
 * pallet out. Every visible change happens inside a step's callbacks.
 */
export class BearingPressCycle {
  constructor({ parts, onUpdate, definition = BP }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.trayBearings = [];
    this.trayNext = 0;
    this.serial = 0;
    this.sequencer = new StepSequencer({
      plan: () => this.plan(),
      onStepStart: (step) => {
        this.status.state = step.state;
        this.status.step = step.label;
        Object.assign(this.status, step.status);
      },
    });
    this.reset();
  }

  /** What the kit's motion recipes call to add a step. */
  queue(state, label, duration, status = {}, callbacks = {}) {
    this.sequencer.queue(state, label, duration, status, callbacks);
  }

  start() {
    this.running = true;
    this.emit();
  }

  reset() {
    const { arm, conveyor, press } = this.parts;
    const d = this.definition;
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((item) => this.discard(item));
    this.trayBearings = [];
    this.trayNext = 0;
    this.serial = 0;
    this.fillTray();
    conveyor.stop.set(0);
    conveyor.locator.set(0);
    press.setRam(d.press.ramUp);
    arm.setTool(d.arm.home);
    arm.setGrip(d.grip.open);
    arm.gripper.setHolding(false);
    this.status = {
      state: BP_STATES.IDLE,
      step: 'Ready',
      unit: '—',
      conveyor: 'STOPPED',
      robot: 'HOME',
      gripper: 'OPEN',
      press: 'UP',
      placed: 0,
      depth: 0,
      completed: 0,
      cycles: 0,
      speed: this.speed,
    };
    this.emit();
  }

  setSpeed(speed) {
    this.speed = speed;
    this.status.speed = speed;
  }

  update(delta) {
    if (this.running) this.sequencer.advance(delta * this.speed);
    this.parts.stackLight.set(this.running ? 'run' : 'off');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  /** Removes an object this cycle created: geometry and its own materials are freed. */
  discard(item) {
    item.removeFromParent();
    item.traverse((object) => {
      object.geometry?.dispose();
      const own = object.userData?.ownMaterial;
      if (own) { own.map?.dispose(); own.dispose(); }
      if (object.isInstancedMesh) object.dispose();
    });
    this.items.delete(item);
  }

  /** The operator refills the tray: six bearings lying flat in their slots. */
  fillTray() {
    const { tray, materials } = this.parts;
    this.trayBearings.forEach((bearing) => bearing && this.discard(bearing));
    this.trayBearings = tray.slots.map((slot, i) => {
      const bearing = createBearing(materials, `Tray bearing ${i + 1}`);
      bearing.position.set(slot.x, slot.y, slot.z);
      tray.root.add(bearing);
      this.items.add(bearing);
      return bearing;
    });
    this.trayNext = 0;
  }

  plan() {
    const d = this.definition;
    const t = d.timing;
    const { conveyor, arm, press, materials, root, tray } = this.parts;
    const { belt, pallet: palletDef } = { belt: d.conveyor, pallet: d.pallet };
    const travel = (progress, distance) => trapezoidTravel(progress * trapezoidDuration(distance, belt.speed, belt.ramp), distance, belt.speed, belt.ramp);
    const inDistance = palletDef.workX - palletDef.inX;
    const outDistance = palletDef.outX - palletDef.workX;
    const beltY = belt.beltHeight;
    const shaftTop = d.workY + d.shaft.length;
    let unit = null;
    let bearing = null;
    const slotIndex = this.trayNext;

    // ── intake ──
    this.queue(BP_STATES.INFEED, 'Stop raised · pallet indexing', t.stopRaise,
      { conveyor: 'STARTING', placed: 0, depth: 0, press: 'UP' }, {
        onStart: () => {
          if (this.trayNext >= tray.slots.length) this.fillTray();
          this.serial += 1;
          const serial = `BP-${String(this.serial).padStart(4, '0')}`;
          unit = createShaftPallet(materials, serial);
          unit.root.position.set(palletDef.inX, beltY, 0);
          root.add(unit.root);
          this.items.add(unit.root);
          this.status.unit = serial;
        },
        onUpdate: (progress) => conveyor.stop.set(smoother(progress)),
      });
    this.queue(BP_STATES.INFEED, 'Pallet transport to work position', trapezoidDuration(inDistance, belt.speed, belt.ramp), { conveyor: 'RUNNING' }, {
      onUpdate: (progress, previous) => {
        const now = travel(progress, inDistance);
        unit.root.position.x = palletDef.inX + now;
        conveyor.advance(now - travel(previous, inDistance));
      },
    });
    this.queue(BP_STATES.INFEED, 'Lift & locate pallet', t.locate, { conveyor: 'STOPPED' }, {
      onUpdate: (progress) => {
        conveyor.locator.set(smoother(progress));
        unit.root.position.y = beltY + palletDef.lift * smoother(progress);
      },
    });

    // ── bearing: pick from the tray, set on the shaft end ──
    const slot = tray.slots[slotIndex % tray.slots.length];
    const trayPos = tray.root.position;
    const pickPoint = new THREE.Vector3(trayPos.x + slot.x, trayPos.y + slot.y, trayPos.z + slot.z);
    const placePoint = new THREE.Vector3(0, shaftTop - d.bearing.height / 2, 0);
    this.trayNext += 1;
    queuePickPlace(this, {
      robot: arm,
      state: BP_STATES.BEARING_LOAD,
      name: 'Ball bearing',
      from: { point: pickPoint, yaw: d.bearing.yaw, swing: 0 },
      to: { point: placePoint, yaw: d.bearing.yaw, swing: 0 },
      clearY: d.workY + d.travelHeight,
      gap: d.grip.gap,
      openGap: d.grip.open,
      timing: { approach: t.approach, descend: t.descend, grip: t.grip, lift: t.lift, transfer: t.transfer, place: t.place, release: t.release },
      carry: (point, yaw, swing) => {
        bearing.position.copy(point);
        bearing.rotation.set(0, yaw, swing, 'YZX');
      },
      onPick: () => {
        // the picked bearing becomes the product's part 'Bearing'
        const taken = this.trayBearings[slotIndex % tray.slots.length];
        if (taken) this.discard(taken);
        this.trayBearings[slotIndex % tray.slots.length] = null;
        bearing = createBearing(materials, 'Bearing');
        bearing.position.copy(pickPoint);
        bearing.rotation.set(0, d.bearing.yaw, 0, 'YZX');
        root.add(bearing);
        this.items.add(bearing);
      },
      onPlace: () => {
        unit.shaftAssy.attach(bearing);
        bearing.position.set(0, d.bearing.placeY, 0);
        bearing.rotation.set(0, d.bearing.yaw, 0, 'YZX');
      },
    });
    const rise = { x: 0, y: d.workY + d.travelHeight, z: 0 };
    const home = { robot: 'HOME', gripper: 'OPEN', placed: 1 };
    queueToolMove(this, arm, rise, BP_STATES.BEARING_LOAD, 'Arm rising clear of the shaft', t.retreatUp, home);
    queueToolMove(this, arm, d.arm.home, BP_STATES.BEARING_LOAD, 'Arm returning home, clear of press', t.retreatHome, home);

    // ── press ──
    const { ramUp, ramTouch, ramEnd } = d.press;
    const bearingLocalY = (ramY) => ramY - d.bearing.height / 2 - d.workY;
    this.queue(BP_STATES.PRESSING, 'Press ram descending to bearing', t.ramDown, { press: 'DESCENDING' }, {
      onUpdate: (progress) => press.setRam(ramUp + (ramTouch - ramUp) * smoother(progress)),
    });
    this.queue(BP_STATES.PRESSING, 'Pressing bearing 40 mm down', t.press, { press: 'PRESSING' }, {
      onUpdate: (progress) => {
        const ramY = ramTouch + (ramEnd - ramTouch) * smoother(progress);
        press.setRam(ramY);
        bearing.position.y = bearingLocalY(ramY);
        this.status.depth = Math.round(d.pressDepthMm * smoother(progress));
      },
      onEnd: () => {
        press.setRam(ramEnd);
        bearing.position.y = d.bearing.seatedY;
        this.status.depth = d.pressDepthMm;
      },
    });
    this.queue(BP_STATES.PRESSING, 'Holding press force', t.hold, { press: 'HOLDING', depth: d.pressDepthMm });
    this.queue(BP_STATES.PRESSING, 'Press ram retracting', t.ramUp, { press: 'RETRACTING' }, {
      onUpdate: (progress) => press.setRam(ramEnd + (ramUp - ramEnd) * smoother(progress)),
    });
    this.queue(BP_STATES.PRESSING, 'Seating check · bearing 40 mm down', t.check, { press: 'UP' });

    // ── output ──
    this.queue(BP_STATES.OUTPUT, 'Releasing pallet', t.releasePallet, { conveyor: 'STOPPED' }, {
      onUpdate: (progress) => {
        conveyor.locator.set(1 - smoother(progress));
        conveyor.stop.set(1 - smoother(progress));
        unit.root.position.y = beltY + palletDef.lift * (1 - smoother(progress));
      },
    });
    this.queue(BP_STATES.OUTPUT, 'Transport to output port', trapezoidDuration(outDistance, belt.speed, belt.ramp), { conveyor: 'RUNNING' }, {
      onUpdate: (progress, previous) => {
        const now = travel(progress, outDistance);
        unit.root.position.x = palletDef.workX + now;
        conveyor.advance(now - travel(previous, outDistance));
      },
      onEnd: () => {
        // the pressed shaft is taken off at the output port
        this.discard(unit.root);
        unit = null;
        bearing = null;
        this.status.completed += 1;
        this.status.unit = '—';
        this.status.conveyor = 'STOPPED';
      },
    });
    this.queue(BP_STATES.OUTPUT, 'Cycle complete', 0, {}, { onEnd: () => { this.status.cycles += 1; } });
  }
}
