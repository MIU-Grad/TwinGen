import { describe, expect, it } from 'vitest';
import { PRINTER_LINE, qualityFor } from '../common/PrinterLineDefinition.js';
import { trapezoidDuration, trapezoidTravel } from '../common/AssemblyCycle.js';
import { PRINTER_LINE_LAYOUT, STATION_COUNT, STATION_PITCH } from './PrinterLineLayout.js';

describe('printer line layout', () => {
  it('places six stations in a row centred on the origin', () => {
    const xs = PRINTER_LINE_LAYOUT.stationX;
    expect(xs).toHaveLength(STATION_COUNT);
    expect(xs[0] + xs[STATION_COUNT - 1]).toBeCloseTo(0);
    xs.slice(1).forEach((x, index) => expect(x - xs[index]).toBeCloseTo(STATION_PITCH));
  });

  it('closes the gap between neighbouring conveyors with each transfer', () => {
    PRINTER_LINE_LAYOUT.transfers.forEach((transfer, index) => {
      expect(transfer.start).toBeCloseTo(PRINTER_LINE_LAYOUT.stationX[index] + PRINTER_LINE.conveyor.end);
      expect(transfer.end).toBeCloseTo(PRINTER_LINE_LAYOUT.stationX[index + 1] + PRINTER_LINE.conveyor.start);
      expect(transfer.end - transfer.start).toBeCloseTo(PRINTER_LINE.transferLength);
      // Output port of one station to the input port of the next.
      expect(transfer.toX - transfer.fromX).toBeCloseTo(STATION_PITCH - (PRINTER_LINE.ports.output - PRINTER_LINE.ports.input));
    });
  });
});

describe('conveyor motion', () => {
  it('travels the exact distance, monotonically, in the planned time', () => {
    const distance = 1.6;
    const duration = trapezoidDuration(distance);
    let previous = 0;
    for (let t = 0; t <= duration; t += duration / 50) {
      const s = trapezoidTravel(t, distance);
      expect(s).toBeGreaterThanOrEqual(previous - 1e-9);
      previous = s;
    }
    expect(trapezoidTravel(duration, distance)).toBeCloseTo(distance);
    expect(trapezoidTravel(duration, -distance)).toBeCloseTo(-distance);
  });
});

describe('test results', () => {
  it('are deterministic and reject only out-of-spec beds', () => {
    expect(qualityFor(3)).toEqual(qualityFor(3));
    const run = Array.from({ length: PRINTER_LINE.runSize }, (_, index) => qualityFor(index + 1));
    const rejects = run.filter(({ flatness }) => flatness > PRINTER_LINE.qa.flatnessLimit);
    // A run of 8 has two out-of-spec units (serials 5 and 8): the line shows the reject path.
    expect(rejects).toHaveLength(2);
    run.forEach(({ flatness }) => expect(flatness).toBeLessThan(0.2));
  });
});
