/**
 * Do a SimPy run and a 3D run agree? (The Sim validator's check 10; docs/STATION_BUILDER_AGENT.md
 * section 27.) Both are twinlogs of the same line; the SimPy one should be run without randomness
 * (no variability, breakdowns or scrap) and the 3D one recorded with every unit good
 * (TwinRecorder `rejects: false`), so both describe the nominal line.
 *
 *   compareRuns(simLog, twinLog, { relative = 0.02, absolute = 0.6 }) → { problems, rows }
 *
 * rows: one per measure, { measure, simpy, twin, difference, allowed, ok }:
 *   - the makespan and the number of units out,
 *   - each station's mean phase time (intake, work, output),
 *   - each station's first take (when its first unit arrived).
 * A measure is fine when it differs by at most `relative` (2 %) of the SimPy value, or by at most
 * `absolute` seconds (a waiting 3D station looks again every 0.5 s, so a hand-over can be up
 * to that late).
 */
export function phaseTimes(log) {
  const started = new Map();
  const totals = new Map();
  log.events.forEach((event) => {
    const key = `${event.station}:${event.unit}:${event.phase}`;
    if (event.kind === 'start') started.set(key, event.t);
    if (event.kind === 'finish' && started.has(key)) {
      const id = `${event.station}:${event.phase}`;
      const total = totals.get(id) ?? { sum: 0, count: 0 };
      total.sum += event.t - started.get(key);
      total.count += 1;
      totals.set(id, total);
      started.delete(key);
    }
  });
  return new Map([...totals].map(([id, { sum, count }]) => [id, sum / count]));
}

function makespan(log) {
  const leaving = log.events.filter((event) => event.kind === 'exit' || event.kind === 'reject').map((event) => event.t);
  return leaving.length ? Math.max(...leaving) : (log.events.at(-1)?.t ?? 0);
}

function firstTake(log, station) {
  return log.events.find((event) => event.kind === 'arrive' && event.station === station)?.t ?? null;
}

export function compareRuns(simLog, twinLog, { relative = 0.02, absolute = 0.6 } = {}) {
  const rows = [];
  const measure = (name, simpy, twin) => {
    if (simpy == null || twin == null) {
      rows.push({ measure: name, simpy, twin, difference: null, allowed: null, ok: false });
      return;
    }
    const difference = twin - simpy;
    const allowed = Math.max(Math.abs(simpy) * relative, absolute);
    rows.push({ measure: name, simpy: round(simpy), twin: round(twin), difference: round(difference), allowed: round(allowed), ok: Math.abs(difference) <= allowed + 1e-9 });
  };
  const exits = (log) => log.events.filter((event) => event.kind === 'exit').length;
  measure('makespan (s)', makespan(simLog), makespan(twinLog));
  rows.push({ measure: 'units out', simpy: exits(simLog), twin: exits(twinLog), difference: exits(twinLog) - exits(simLog), allowed: 0, ok: exits(simLog) === exits(twinLog) });
  const sim = phaseTimes(simLog);
  const twin = phaseTimes(twinLog);
  simLog.stations.forEach((station) => {
    const name = station.label ?? station.code ?? station.id;
    measure(`${name}: first unit taken (s)`, firstTake(simLog, station.id), firstTake(twinLog, station.id));
    ['intake', 'work', 'output'].forEach((phase) => {
      const key = `${station.id}:${phase}`;
      if (sim.has(key) || twin.has(key)) measure(`${name}: ${phase} (s, mean)`, sim.get(key) ?? null, twin.get(key) ?? null);
    });
  });
  const problems = rows.filter((row) => !row.ok).map((row) => (row.difference == null
    ? `${row.measure}: missing in the ${row.simpy == null ? 'SimPy' : '3D'} run`
    : `${row.measure}: SimPy ${row.simpy}, 3D ${row.twin} (differs by ${row.difference}, allowed ${row.allowed})`));
  return { problems, rows };
}

const round = (value) => Math.round(value * 1000) / 1000;
