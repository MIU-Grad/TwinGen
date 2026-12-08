import { StationEnvironment } from '../../kit/StationEnvironment.js';
import { group } from '../../kit/Geometry.js';
import { trapezoidDuration, trapezoidTravel } from '../common/AssemblyCycle.js';
import { createPalletConveyor } from '../../kit/Equipment.js';
import { createPrinterLineMaterials } from '../common/PrinterMaterials.js';
import { PALLET_CONVEYOR, PRINTER_LINE } from '../common/PrinterLineDefinition.js';
import { KittingStation } from '../st1-kitting/KittingStation.js';
import { FrameAssemblyStation } from '../st2-frame/FrameAssemblyStation.js';
import { WiringStation } from '../st3-wiring/WiringStation.js';
import { CalibrationStation } from '../st4-calibration/CalibrationStation.js';
import { InspectionStation } from '../st5-inspection/InspectionStation.js';
import { PackagingStation } from '../st6-packaging/PackagingStation.js';
import { PRINTER_LINE_LAYOUT as LAYOUT } from './PrinterLineLayout.js';

export const LINE_STATES = Object.freeze({ IDLE: 'IDLE', RUNNING: 'RUNNING', FINISHED: 'FINISHED' });

export const PRINTER_STATIONS = [
  { code: 'ST1', name: 'Component Kitting', Station: KittingStation },
  { code: 'ST2', name: 'Frame Assembly', Station: FrameAssemblyStation },
  { code: 'ST3', name: 'Electronics Wiring', Station: WiringStation },
  { code: 'ST4', name: 'Calibration & Testing', Station: CalibrationStation },
  { code: 'ST5', name: 'Quality Inspection', Station: InspectionStation },
  { code: 'ST6', name: 'Packaging & Dispatch', Station: PackagingStation },
];

const NO_CAMERA = { frameObject() {} };
const words = (value) => String(value).replace(/_/g, ' ');

/**
 * The six stations as one production line. Stations are the same classes as the stand-alone
 * scenes, unchanged; the line only connects their **ports**:
 *
 *   ST1.input   ← carriers from the return line (one per unit of the run)
 *   STn.output  → transfer conveyor n → STn+1.input
 *   ST6.output  → empty carrier down the lift to the return line (station default)
 *
 * Each transfer holds one carrier. While it is occupied, the upstream station's output port
 * reports not-ready and that station holds at its cycle boundary (back-pressure); a downstream
 * station waits at its input port until a carrier has arrived. Products keep their identity
 * (the same Object3D) from kitting to the dispatch pallet.
 */
export class PrinterAssemblyLine {
  constructor({ scene, renderer }) {
    this.scene = scene;
    this.root = null;
    this.speed = 1;
    this.state = LINE_STATES.IDLE;
    this.released = 0;
    this.environment = new StationEnvironment({ scene, renderer });
    this.onUpdate = null;
  }

  get visible() {
    return Boolean(this.root?.visible);
  }

  build() {
    const root = group(null, 'PrinterAssemblyLine');
    root.visible = false;
    this.scene.add(root);
    this.root = root;
    const materials = createPrinterLineMaterials();

    this.stations = PRINTER_STATIONS.map(({ Station }, index) => {
      const station = new Station({ scene: root, renderer: null, cameraManager: NO_CAMERA, controls: null });
      station.build();
      station.root.position.x = LAYOUT.stationX[index];
      station.root.visible = true;
      // Only the line's two ends have lifts to the return line.
      station.parts.lifts.input.visible = index === 0;
      station.parts.lifts.output.visible = index === PRINTER_STATIONS.length - 1;
      return station;
    });

    this.transfers = LAYOUT.transfers.map((layout, index) => {
      const conveyor = createPalletConveyor({ materials, ...PALLET_CONVEYOR, name: `Transfer ${index + 1}→${index + 2}`, start: layout.start, end: layout.end, drive: index % 2 === 0 });
      root.add(conveyor.root);
      return { ...layout, conveyor, product: null, elapsed: 0, duration: trapezoidDuration(layout.toX - layout.fromX), staged: false };
    });

    this.connectPorts();
    this.reset();
  }

  connectPorts() {
    const [first] = this.stations;
    first.cycle.ports.input = {
      take: () => {
        if (this.released >= PRINTER_LINE.runSize) return null;
        this.released += 1;
        return first.cycle.createIncoming();
      },
      waiting: 'Run complete · all carriers released',
    };
    this.transfers.forEach((transfer, index) => {
      const upstream = this.stations[index];
      const downstream = this.stations[index + 1];
      upstream.cycle.ports.output = {
        ready: () => !transfer.product,
        put: (product) => this.beginTransfer(transfer, product),
      };
      downstream.cycle.ports.input = {
        take: () => this.takeStaged(transfer, downstream),
        waiting: `Waiting for ${PRINTER_STATIONS[index].code}`,
      };
    });
  }

  beginTransfer(transfer, product) {
    this.root.attach(product.root);
    product.root.position.set(transfer.fromX, PRINTER_LINE.beltHeight, 0);
    Object.assign(transfer, { product, elapsed: 0, staged: false });
  }

  takeStaged(transfer, station) {
    if (!transfer.product || !transfer.staged) return null;
    const { product } = transfer;
    station.root.attach(product.root);
    product.root.position.set(PRINTER_LINE.ports.input, PRINTER_LINE.beltHeight, 0);
    transfer.product = null;
    transfer.staged = false;
    return product;
  }

  get stationRoots() {
    return this.stations?.map((station) => station.root) ?? [];
  }

  async show() {
    if (!this.root) this.build();
    this.root.visible = true;
    this.environment.apply();
    this.reset();
  }

  hide() {
    if (!this.root) return;
    this.reset();
    this.root.visible = false;
    this.environment.restore();
  }

  start() {
    if (this.state === LINE_STATES.FINISHED) this.reset();
    this.state = LINE_STATES.RUNNING;
    this.stations.forEach((station) => station.startCycle());
    this.emit();
  }

  reset() {
    this.transfers.forEach((transfer) => {
      transfer.product?.dispose();
      Object.assign(transfer, { product: null, elapsed: 0, staged: false });
    });
    this.stations.forEach((station) => station.resetCycle());
    this.released = 0;
    this.state = LINE_STATES.IDLE;
    this.emit();
  }

  setSpeed(speed) {
    this.speed = speed;
    this.stations?.forEach((station) => station.setCycleSpeed(speed));
  }

  update(delta) {
    if (!this.visible) return;
    this.stations.forEach((station) => station.update(delta));
    if (this.state === LINE_STATES.RUNNING) {
      const time = delta * this.speed;
      this.transfers.forEach((transfer) => this.advanceTransfer(transfer, time));
      const { dispatched, rejected } = this.counts;
      if (this.released >= PRINTER_LINE.runSize && dispatched + rejected >= PRINTER_LINE.runSize) {
        this.state = LINE_STATES.FINISHED;
        this.stations.forEach((station) => { station.cycle.running = false; });
      }
    }
    this.emit();
  }

  advanceTransfer(transfer, time) {
    if (!transfer.product || transfer.staged) return;
    const distance = transfer.toX - transfer.fromX;
    const before = trapezoidTravel(Math.min(transfer.elapsed, transfer.duration), distance);
    transfer.elapsed = Math.min(transfer.elapsed + time, transfer.duration);
    const now = trapezoidTravel(transfer.elapsed, distance);
    transfer.product.root.position.x = transfer.fromX + now;
    transfer.conveyor.advance(now - before);
    if (transfer.elapsed >= transfer.duration) transfer.staged = true;
  }

  get counts() {
    const s5 = this.stations[4].cycle.status;
    const s6 = this.stations[5].cycle.status;
    return { dispatched: s6.dispatched, rejected: s5.rejected };
  }

  emit() {
    this.onUpdate?.(this);
  }

  get running() {
    return this.state === LINE_STATES.RUNNING;
  }

  get status() {
    const stationText = (station) => {
      const { status } = station.cycle;
      return `${words(status.state)} · ${status.step}`;
    };
    const { dispatched, rejected } = this.counts;
    const s6 = this.stations[5].cycle.status;
    const transfers = this.transfers.map((transfer) => {
      if (!transfer.product) return 'empty';
      return `${transfer.product.label} ${transfer.staged ? 'waiting' : 'moving'}`;
    });
    return {
      state: this.state,
      speed: this.speed,
      released: this.released,
      runSize: PRINTER_LINE.runSize,
      inProcess: this.released - dispatched - rejected,
      dispatched,
      rejected,
      pallet: `${s6.pallet} / ${s6.capacity}`,
      transfers,
      ...Object.fromEntries(this.stations.map((station, index) => [`station${index + 1}`, stationText(station)])),
    };
  }
}
