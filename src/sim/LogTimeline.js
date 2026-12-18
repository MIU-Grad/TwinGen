/**
 * A twinlog (sim/FORMAT.md) indexed for the 3D line: what each station does with each unit, and
 * when. The log player (SimLineDriver.js) asks it questions while the line runs; it never changes.
 *
 *   const timeline = new LogTimeline(log)
 *   timeline.stations                 the log's stations in line order ({ id, code, label, stateToPhase })
 *   timeline.takes[i]                 station i's units in the order it takes them: [{ unit, t, source }]
 *   timeline.leaveTime(i, unit)       when station i hands the unit on (leave or exit), or null
 *   timeline.phaseEnd(i, unit, phase) when the phase ends for the unit at station i, or null
 *   timeline.rejectedAt(unit)         the index of the station that rejects the unit, or -1
 *   timeline.downAt(i, t)             the breakdown station i is in at time t ({ start, end, name }), or null
 *   timeline.downBetween(i, a, b)     seconds station i is broken down between times a and b
 *   timeline.phaseOf(i, state)        the phase of a step state at station i ('intake' | 'work' | 'output'), or null
 *   timeline.end                      when the run ends (the summary's makespan, else the last event)
 */
export class LogTimeline {
  constructor(log) {
    this.log = log;
    this.stations = log.stations;
    const index = new Map(log.stations.map((station, i) => [station.id, i]));
    const count = log.stations.length;
    this.takes = Array.from({ length: count }, () => []);
    this.leaves = Array.from({ length: count }, () => new Map());
    this.phases = Array.from({ length: count }, () => new Map());
    this.downs = Array.from({ length: count }, () => []);
    this.rejects = new Map();
    let last = 0;
    log.events.forEach((event) => {
      last = Math.max(last, event.t);
      const i = index.get(event.station);
      if (i === undefined) return;
      switch (event.kind) {
        case 'arrive':
          this.takes[i].push({ unit: event.unit, t: event.t, source: event.source });
          break;
        case 'finish':
          this.phases[i].set(`${event.unit}:${event.phase}`, event.t);
          break;
        case 'leave':
        case 'exit':
          this.leaves[i].set(event.unit, event.t);
          break;
        case 'reject':
          this.rejects.set(event.unit, i);
          break;
        case 'down':
          this.downs[i].push({ start: event.t, end: Infinity, name: event.name });
          break;
        case 'up': {
          const open = this.downs[i].findLast((down) => down.end === Infinity);
          if (open) open.end = event.t;
          break;
        }
        default:
      }
    });
    this.end = log.summary?.makespan ?? last;
  }

  leaveTime(i, unit) {
    return this.leaves[i]?.get(unit) ?? null;
  }

  phaseEnd(i, unit, phase) {
    return this.phases[i]?.get(`${unit}:${phase}`) ?? null;
  }

  rejectedAt(unit) {
    return this.rejects.get(unit) ?? -1;
  }

  downAt(i, t) {
    return this.downs[i]?.find((down) => t >= down.start && t < down.end) ?? null;
  }

  downBetween(i, from, to) {
    return (this.downs[i] ?? []).reduce((sum, down) => sum + Math.max(0, Math.min(to, down.end) - Math.max(from, down.start)), 0);
  }

  phaseOf(i, state) {
    return this.stations[i]?.stateToPhase?.[state] ?? null;
  }
}
