import { words } from '../../kit/StationManifest.js';

/*
 * Status read-outs for compiled library scenes (generated/<line>/…/manifest.js). Kept apart from
 * LibraryStation.js so a manifest can import them at startup without loading three or the library.
 */

/** One library station: the StationCycle status. */
export const STATION_FIELDS = [
  ['Station State', (s) => words(s.state)],
  ['Step', (s) => s.step],
  ['Unit', (s) => s.unit],
  ['Conveyor', (s) => words(s.conveyor)],
  ['Completed', (s) => s.completed],
  ['Cycles', (s) => s.cycles],
  ['Alarm', (s) => s.alarm || 'none'],
];

/** A library line: its own state plus every station's one-line status. */
export function lineFields(stations) {
  return [
    ['Line State', (s) => words(s.state)],
    ['Released', (s) => `${s.released} / ${s.runSize}`],
    ...stations.map(({ id, label }) => [label, (s) => s.byStation?.[id]]),
    ['In Process', (s) => s.inProcess],
    ['Left the Line', (s) => s.exited],
  ];
}
