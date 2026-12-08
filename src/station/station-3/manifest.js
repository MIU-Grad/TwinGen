import { defineStation } from '../kit/StationManifest.js';

const xyz = (vector) => vector.toArray().slice(0, 3).map((value) => value.toFixed(2)).join(', ');
const metres = (value) => (Number.isFinite(value) ? `${value.toFixed(3)} m` : '—');

// Station 3 has its own interface: it shows the imported ABB robot, has a debug view, and
// reports its whole cycle object as status (which references meshes: never serialise it).
export default defineStation({
  id: 'station-3',
  name: 'S3 · Palletizing & Wrapping',
  type: 'Robot cell: conveyor, ABB robot and wrapping machine',
  description: 'ABB robot, procedural conveyor, pallet and stretch wrapper in a metre-based layout.',
  line: { id: 'lubricant', tag: 'S3', short: 'Palletizing & Wrapping', order: 3 },
  robot: true,
  debug: true,
  async create({ scene, cameraManager, controls, floor }) {
    const { StationScene } = await import('./StationScene.js');
    const station = new StationScene({ scene, cameraManager, controls, floor });
    return {
      get root() { return station.root; },
      show: (robot) => station.show(robot),
      hide: () => {
        station.setDebug(false);
        station.hide();
      },
      start: () => station.startCycle(),
      reset: () => station.resetCycle(),
      setSpeed: (speed) => station.setCycleSpeed(speed),
      update: (delta) => station.update(delta),
      setDebug: (enabled) => station.setDebug(enabled),
      // Busy unless idle or finished.
      listen: (report) => station.setCycleUpdateHandler((cycle) => report(cycle, cycle.state !== 'IDLE' && cycle.state !== 'COMPLETE')),
    };
  },
  fields: [
    ['Current Station State', (c) => c.state],
    ['Conveyor', (c) => c.conveyorState],
    ['Robot State', (c) => c.robotState],
    ['Gripper State', (c) => c.gripperState],
    ['Box State', (c) => c.boxState],
    ['Current Box', (c) => {
      const { columns, rows, layers } = c.layout.stack;
      const total = columns * rows * layers;
      return `${Math.min(c.boxNumber + 1, total)}/${total}`;
    }],
    ['TCP Position', (c) => xyz(c.getSuctionWorld())],
    ['Box Position', (c) => (c.box ? xyz(c.getBoxCenter()) : '—')],
    ['TCP → Box Distance', (c) => metres(c.distance)],
    ['Stack Target', (c) => (c.stackTarget ? xyz(c.stackTarget) : '—')],
    ['Position Error', (c) => metres(c.positionError)],
    ['Bottom Height', (c) => (c.bottomHeight ? metres(c.bottomHeight) : '—')],
    ['Box Rotation', (c) => xyz(c.rotation)],
  ],
});
