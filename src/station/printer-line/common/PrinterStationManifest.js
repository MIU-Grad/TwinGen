import { cycleStation, defineStation, words } from '../../kit/StationManifest.js';

// Manifest for one station of the 3D printer line. Every printer station shows the same fields
// first and last and adds its own in between; all are in the 'printer' line.
//   tag, short, order: the station's place in the line's menu section.
//   load(): resolves to the station class (import it there, so it loads only when opened).

const printerStationFields = (own) => [
  ['Process State', (s) => words(s.state)],
  ['Current Step', (s) => s.step],
  ['Unit', (s) => s.unit],
  ['Conveyor', (s) => s.conveyor],
  ...own,
  ['Units Completed', (s) => s.completed],
  ['Machine Cycles', (s) => s.cycles],
];

export function printerStation({ tag, short, order, load, fields, ...manifest }) {
  return defineStation({
    ...manifest,
    line: { id: 'printer', tag, short, order },
    async create({ scene, renderer, cameraManager, controls }) {
      const Station = await load();
      return cycleStation(new Station({ scene, renderer, cameraManager, controls }));
    },
    fields: printerStationFields(fields),
  });
}
