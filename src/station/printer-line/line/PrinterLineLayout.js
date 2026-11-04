import { PRINTER_LINE } from '../common/PrinterLineDefinition.js';

/**
 * World layout of the printer line (metres). Stations stand in a row along +X with a transfer
 * conveyor between neighbours; every station keeps its own local frame (conveyor at z = 0,
 * work position at x = 0), so placing a station is only an X offset.
 */
const stationLength = PRINTER_LINE.conveyor.end - PRINTER_LINE.conveyor.start;
export const STATION_PITCH = stationLength + PRINTER_LINE.transferLength;
export const STATION_COUNT = 6;

export const PRINTER_LINE_LAYOUT = {
  stationX: Array.from({ length: STATION_COUNT }, (_, index) => (index - (STATION_COUNT - 1) / 2) * STATION_PITCH),
  /** Transfer i runs from station i's conveyor end to station i + 1's conveyor start. */
  transfers: Array.from({ length: STATION_COUNT - 1 }, (_, index) => {
    const x = (index - (STATION_COUNT - 1) / 2) * STATION_PITCH;
    return {
      start: x + PRINTER_LINE.conveyor.end,
      end: x + STATION_PITCH + PRINTER_LINE.conveyor.start,
      /** Carrier centre travel: output port of station i → input port of station i + 1. */
      fromX: x + PRINTER_LINE.ports.output,
      toX: x + STATION_PITCH + PRINTER_LINE.ports.input,
    };
  }),
};
