import * as THREE from 'three';
import { smoother } from '../../kit/Motion.js';
import { AssemblyCycle } from '../common/AssemblyCycle.js';
import { queuePickPlace } from '../../kit/PickPlace.js';
import { placeByGrasp } from '../common/PrinterModel.js';
import { PACKAGING_DEFINITION, PACKAGING_STATES } from './PackagingDefinition.js';

const lerp = THREE.MathUtils.lerp;
/** Where the gantry fingers hold the printer: the 2020 top bar, beside the spool holder. */
const PRINTER_GRASP = new THREE.Vector3(0.09, 0.466, -0.035);
/** The printer's depth centre (rear cross member to LCD front) sits on the carton's centre. */
const PRINTER_DEPTH_CENTER = 0.017;

/** ST6 process: box the printer, close / tape / label the carton, stack it on the pallet. */
export class PackagingCycle extends AssemblyCycle {
  constructor({ parts, onUpdate, definition = PACKAGING_DEFINITION }) {
    super({ parts, code: definition.code, workState: PACKAGING_STATES.PACKING, inputStage: 'inspected', onUpdate });
    this.definition = definition;
    this.cartons = [];
    this.carton = null;
  }

  get palletCapacity() {
    const { columns, rows, layers } = this.definition.pallet;
    return columns.length * rows.length * layers;
  }

  initialStatus() {
    return { robot: 'HOME', gripper: 'OPEN', carton: 'NONE', pallet: 0, capacity: this.palletCapacity, dispatched: 0, pallets: 0 };
  }

  disposeCarton(kase) {
    kase.printer?.dispose();
    kase.root.removeFromParent();
    kase.dispose();
  }

  resetEquipment() {
    const { equipment } = this.parts;
    const { gantry } = equipment;
    this.cartons?.forEach((kase) => this.disposeCarton(kase));
    if (this.carton) this.disposeCarton(this.carton);
    this.loose?.forEach((object) => object.removeFromParent());
    // Anything still in the gripper (reset mid-pick).
    gantry.tool.children.filter((child) => child !== gantry.gripper.root).forEach((child) => {
      child.userData.printer?.dispose();
      child.removeFromParent();
    });
    this.cartons = [];
    this.carton = null;
    this.loose = [];
    gantry.setTool(this.definition.gantry.home);
    gantry.setGrip(this.definition.openGap);
    gantry.gripper.setHolding(false);
    equipment.taper.set(this.definition.taper.park, 0);
    equipment.labeller.set(this.definition.labeller.retractedTip);
  }

  planWork(product) {
    const { equipment, root } = this.parts;
    const { gantry } = equipment;
    const def = this.definition;
    const { carton: C, cartonLine, timing, grip, openGap, clearY } = def;
    const { PACKING, CLOSING, PALLETIZING, DISPATCH } = PACKAGING_STATES;
    const cartonBase = new THREE.Vector3(cartonLine.packX, cartonLine.beltHeight, cartonLine.z);

    // 1. Erected carton with bottom foam to the packing position.
    const kase = equipment.createCarton(product.serial);
    kase.root.position.set(cartonLine.spawnX, cartonLine.beltHeight, cartonLine.z);
    this.queue(PACKING, 'Carton infeed · bottom foam inserted', timing.infeed, { carton: 'INFEED' }, {
      onStart: () => {
        this.carton = kase;
        root.add(kase.root);
      },
      onUpdate: (progress) => {
        const x = lerp(cartonLine.spawnX, cartonLine.packX, smoother(progress));
        kase.root.position.x = x;
        equipment.cartonConveyor.spin(x);
      },
      onEnd: () => { this.status.carton = 'OPEN'; },
    });

    // 2. Printer off the carrier into the carton.
    const { printer } = product;
    const printerFrom = { point: product.printerOrigin().add(PRINTER_GRASP), yaw: 0, swing: 0 };
    const printerTo = { point: cartonBase.clone().add(new THREE.Vector3(0, C.wall + C.foam, -PRINTER_DEPTH_CENTER)).add(PRINTER_GRASP), yaw: 0, swing: 0 };
    queuePickPlace(this, {
      robot: gantry,
      state: PACKING,
      name: 'printer',
      from: printerFrom,
      to: printerTo,
      clearY,
      gap: grip.printer,
      openGap,
      timing,
      onPick: () => gantry.tool.attach(printer.root),
      carry: () => {},
      onPlace: () => {
        kase.contents.attach(printer.root);
        kase.printer = printer;
        this.status.carton = 'PRINTER IN';
      },
    });
    // Dust-cover bag pulled over the printer before the top foam.
    this.queue(PACKING, 'Dust-cover bag applied', 0.5, { carton: 'BAGGED' }, {
      onEnd: () => { kase.bag.visible = true; },
    });

    // 3. Top foam with the accessory box from the magazine.
    const foam = equipment.createFoam();
    const magazine = def.foamMagazine;
    foam.position.set(magazine.x, magazine.height + 0.16, magazine.z);
    root.add(foam);
    this.loose.push(foam);
    const foamFrom = { point: foam.position.clone().add(foam.userData.grasp), yaw: 0, swing: 0 };
    // Top foam 0.557–0.607 m above the carton floor: under the closed flaps (0.61 m).
    const foamTo = { point: cartonBase.clone().add(new THREE.Vector3(0, C.wall + C.foam + 0.516, 0)).add(foam.userData.grasp), yaw: 0, swing: 0 };
    queuePickPlace(this, {
      robot: gantry,
      state: PACKING,
      name: 'top foam',
      from: foamFrom,
      to: foamTo,
      clearY,
      gap: grip.foam,
      openGap,
      timing,
      carry: (point, yaw, swing) => placeByGrasp(foam, foam.userData.grasp, point, yaw, swing),
      onPlace: () => {
        kase.contents.attach(foam);
        this.loose = this.loose.filter((object) => object !== foam);
        this.status.carton = 'FOAM IN';
      },
    });
    this.queueToolMove(gantry, { x: 0, y: clearY, z: -0.45, yaw: 0 }, PACKING, 'Gantry clear of case closer', timing.home * 0.7, { robot: 'CLEAR', gripper: 'OPEN' });

    // 4. Close, tape and label.
    this.queue(CLOSING, 'Folding minor flaps', timing.flaps, { carton: 'CLOSING' }, {
      onUpdate: (progress) => kase.setMinorFlaps(smoother(progress)),
    });
    this.queue(CLOSING, 'Folding major flaps', timing.flaps, {}, {
      onUpdate: (progress) => kase.setMajorFlaps(smoother(progress)),
      // The printer is never seen again once the carton is closed: remove it rather than hide it,
      // so eight cartons on the pallet don't carry eight hidden printers (budget, D20).
      onEnd: () => {
        printer.dispose();
        printer.root.removeFromParent();
        kase.printer = null;
      },
    });
    const { park, start, end } = def.taper;
    this.queue(CLOSING, 'Tape head lowering', 0.35, {}, {
      onUpdate: (progress) => equipment.taper.set(lerp(park, start, smoother(progress)), smoother(progress)),
    });
    this.queue(CLOSING, 'Taping case', timing.tape, { carton: 'TAPING' }, {
      onUpdate: (progress) => {
        const x = lerp(start, end, progress);
        equipment.taper.set(x, 1);
        kase.setTape(Math.min(x - cartonLine.packX + 0.05, C.length / 2));
      },
      onEnd: () => kase.setTape(-C.length),
    });
    this.queue(CLOSING, 'Tape head returning', 0.45, { carton: 'TAPED' }, {
      onUpdate: (progress) => equipment.taper.set(lerp(end, park, smoother(progress)), 1 - smoother(progress)),
    });
    const labelTip = cartonLine.z + C.width / 2 + 0.004;
    this.queue(CLOSING, 'Printing shipping label', 0.4, {});
    this.queue(CLOSING, 'Applying shipping label', timing.label, {}, {
      onUpdate: (progress) => equipment.labeller.set(lerp(def.labeller.retractedTip, labelTip, smoother(progress))),
      onEnd: () => {
        kase.label.visible = true;
        this.status.carton = 'LABELLED';
      },
    });
    this.queue(CLOSING, 'Labeller retracting', timing.labelBack, {}, {
      onUpdate: (progress) => equipment.labeller.set(lerp(labelTip, def.labeller.retractedTip, smoother(progress))),
    });

    // 5. Carton onto the dispatch pallet.
    const slot = this.cartons.length;
    const { pallet: P } = def;
    const perLayer = P.columns.length * P.rows.length;
    const column = slot % P.columns.length;
    const row = Math.floor(slot / P.columns.length) % P.rows.length;
    const layer = Math.floor(slot / perLayer);
    const cartonGrasp = new THREE.Vector3(0, C.height - 0.06, 0);
    const slotBase = new THREE.Vector3(P.x + P.columns[column], P.height + layer * C.height + 0.002, P.z + P.rows[row]);
    queuePickPlace(this, {
      robot: gantry,
      state: PALLETIZING,
      name: 'carton',
      from: { point: cartonBase.clone().add(cartonGrasp), yaw: 0, swing: 0 },
      to: { point: slotBase.clone().add(cartonGrasp), yaw: 0, swing: 0 },
      clearY,
      gap: grip.carton,
      openGap,
      timing,
      status: { carton: 'TO PALLET' },
      carry: (point, yaw, swing) => placeByGrasp(kase.root, cartonGrasp, point, yaw, swing),
      onPlace: () => {
        this.cartons.push(kase);
        this.carton = null;
        this.status.pallet = this.cartons.length;
        this.status.dispatched += 1;
        this.status.carton = 'NONE';
      },
    });
    this.queueToolMove(gantry, def.gantry.home, PALLETIZING, 'Gantry returning home', timing.home, { robot: 'HOME', gripper: 'OPEN' });
    if (slot + 1 >= this.palletCapacity) {
      this.queue(DISPATCH, 'Pallet complete · wrapped & loaded for dispatch', timing.ship, {}, {
        onEnd: () => {
          this.cartons.forEach((entry) => this.disposeCarton(entry));
          this.cartons = [];
          this.status.pallet = 0;
          this.status.pallets += 1;
        },
      });
    }
  }
}

