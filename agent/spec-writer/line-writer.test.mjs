// The line spec writer (step 1.3, D43): a line spec plus one station spec per station, written,
// checked against each other, changed and approved together. The model is a script of replies.
import { describe, expect, it } from 'vitest';
import st2 from '../../src/station/printer-line/st2-frame/spec.json';
import { LINE_TOPIC_IDS, STATION_TOPIC_IDS } from '../clarifier/checklist.mjs';
import { LineSpecWriter, briefTemplate, checkLine, crossProblems, lineFields, lineOwnFields } from './line-writer.mjs';
import { existingStations, lineSpecWriterPrompt } from './prompt.mjs';

const stations = existingStations();
const CODES = ['ST1', 'ST2', 'ST3'];

/** A line brief of three stations; every value settled by the user unless named in `assumed`. */
function lineBrief({ assumed = [], values = {} } = {}) {
  const line = {
    stations: 'ST1 kits, ST2 frames, ST3 wires the printer.',
    product: 'Desktop 3D printer, about 0.55 x 0.48 x 0.44 m, on a work carrier.',
    stages: 'Kitted, framed, wired, tested.',
    looks: 'Black frame, grey motors.',
    layout: 'Straight line, one after the other.',
    floor: 'No limit.',
    transfer: 'Pallet conveyors at 0.85 m.',
    runSize: '6 printers per run.',
  };
  const station = {
    purpose: 'Builds a desktop 3D printer frame from its kit tray.',
    parts: '8 parts fitted with 12 screws.',
    operations: 'Locate, place each part, drive its screws, adjust, release.',
    handling: 'One overhead Cartesian gantry with an automatic screwdriver.',
    space: '4.7 m wide x 3.1 m deep, operator at the front.',
    cycleTime: '53.7 s per printer.',
    variation: 'Assembly time varies up to 10%; the screw feed jams about once an hour for 90 s; no scrap.',
  };
  const ids = ['kit', 'frame', 'wire'];
  return {
    station: 'Printer line',
    stations: ids.map((id, i) => ({ id, code: CODES[i], name: `Station ${id}` })),
    topics: [
      ...LINE_TOPIC_IDS.map((id) => ({ id, station: '', source: assumed.includes(id) ? 'assumed' : 'user', value: values[id] ?? line[id] })),
      ...ids.flatMap((sid) => STATION_TOPIC_IDS.map((id) => ({ id, station: sid, source: 'user', value: station[id] ?? `The ${id} as in ST2.` }))),
    ],
    conflicts: [],
    notes: [],
  };
}

const STAGES = ['kitted', 'framed', 'wired', 'tested'];

/** The line spec the script's line writer sends: three stations in a row, ST2-sized. */
function lineSpec({ count = 3, floor = null, height = 0.85 } = {}) {
  return {
    meta: { id: 'printer-line-x', name: 'Printer line', summary: 'Three stations build a printer.' },
    product: { id: 'Printer', name: 'Desktop 3D printer', description: 'A desktop 3D printer on a work carrier.', size: [0.55, 0.48, 0.44], carrier: null, stages: STAGES.map((stage) => ({ stage, description: `The printer ${stage}.` })) },
    stations: Array.from({ length: count }, (_, i) => ({ id: `printer-line-x-${i + 1}`, code: `X${i}`, name: `Station ${i + 1}`, does: 'Works on the printer.', takes: STAGES[i], gives: STAGES[i + 1] })),
    layout: { template: 'straight', gap: 1.2, radius: 0.8, aisle: 1.5, floor },
    belt: { height, width: 0.7, speed: 0.2, pitch: 1.4 },
    runSize: 6,
    assumptions: [],
  };
}

/** ST2's spec as a station the station writer sends (the program fills its line fields). */
function stationSpec({ portHeight = 0.85 } = {}) {
  const spec = structuredClone(st2);
  spec.meta.id = 'anything';
  spec.meta.line = { id: 'wrong', name: 'Wrong', order: 9 };
  spec.layout.ports.input.at[1] = portHeight;
  spec.layout.ports.output.at[1] = portHeight;
  spec.layout.ports.input.edge[1] = portHeight;
  spec.layout.ports.output.edge[1] = portHeight;
  spec.assumptions.forEach((assumption) => { assumption.confirmed = false; });
  return spec;
}

/** A model call that answers from a script, and keeps what it was sent. */
function script(replies) {
  const sent = [];
  const call = async (text) => {
    sent.push(text);
    if (!replies.length) throw new Error(`the script has no reply left for: ${text.slice(-200)}`);
    const reply = replies.shift();
    return { output: JSON.stringify(typeof reply === 'function' ? reply(text) : reply), costUsd: 0.01, ms: 5 };
  };
  return { call, sent, replies };
}

const written = (spec) => ({ message: 'Written.', spec });

async function writeLine({ brief = lineBrief(), line = [written(lineSpec())], station = [written(stationSpec()), written(stationSpec()), written(stationSpec())] } = {}) {
  const lineCalls = script(line);
  const stationCalls = script(station);
  const events = [];
  const writer = new LineSpecWriter({ call: stationCalls.call, callLine: lineCalls.call, brief, stations, onEvent: (event) => events.push(event) });
  const result = await writer.write();
  return { writer, result, lineCalls, stationCalls, events };
}

describe('the line spec writer prompt', () => {
  it('fills every placeholder and carries the line format, the example line and the rules', () => {
    const prompt = lineSpecWriterPrompt();
    expect(prompt).not.toMatch(/\{\{\w+\}\}/);
    expect(prompt).toContain('"title":"TwinGen line spec"');
    expect(prompt).toContain('"id":"line-demo"');
    expect(prompt).toMatch(/Never merge two\s+stations into one/);
    expect(prompt).toContain('`/layout/floor`');
  });
});

describe('the fields the program owns', () => {
  it('sets a line spec\'s format, status, revision, codes and unconfirmed guesses', () => {
    const line = lineOwnFields({ ...lineSpec(), assumptions: [{ id: 'a', text: 'x', refs: ['/runSize'], confirmed: true }] }, { brief: lineBrief() });
    expect(line).toMatchObject({ format: 'twingen-line-spec', formatVersion: 1, meta: { status: 'draft', revision: 1, units: { length: 'm', time: 's' } } });
    expect(line.stations.map((station) => station.code)).toEqual(CODES);
    expect(line.assumptions[0].confirmed).toBe(false);
  });

  it('fills a station spec from its place in the line (D43)', () => {
    const line = lineOwnFields(lineSpec({ height: 0.9 }), { brief: lineBrief() });
    const spec = lineFields(stationSpec(), line, 1);
    expect(spec.meta).toMatchObject({ id: 'printer-line-x-2', code: 'ST2', line: { id: 'printer-line-x', name: 'Printer line', order: 2 } });
    expect(spec.connections.upstream).toMatchObject({ station: 'printer-line-x-1', stage: 'framed' });
    expect(spec.connections.downstream).toMatchObject({ station: 'printer-line-x-3', stage: 'wired' });
    expect(spec.connections.interface.height).toBe(0.9);
    expect(spec.products[0]).toMatchObject({ arrives: { stage: 'framed' }, leaves: { stage: 'wired' }, madeHere: false });
    expect(lineFields(stationSpec(), line, 0).connections.upstream).toBeNull();
    expect(lineFields(stationSpec(), line, 2).connections.downstream).toBeNull();
  });
});

describe('the checks on a line spec', () => {
  const owned = (line) => lineOwnFields(line, { brief: lineBrief() });

  it('pass a line spec that keeps the brief', () => {
    expect(checkLine(owned(lineSpec()), { brief: lineBrief(), stations }).problems).toEqual([]);
  });

  it('refuse a line spec that merges stations (D42)', () => {
    const { problems } = checkLine(owned(lineSpec({ count: 2 })), { brief: lineBrief(), stations });
    expect(problems.join('\n')).toMatch(/the brief lists 3 stations \(ST1 Station kit, ST2 Station frame, ST3 Station wire\); the line spec has 2.*never merge/);
  });

  it('refuse taken ids and changed ids', () => {
    const line = owned(lineSpec());
    line.stations[1].id = 'printer-st2';
    expect(checkLine(line, { brief: lineBrief(), stations }).problems.join('\n')).toMatch(/'printer-st2' is taken/);
    const changed = owned(lineSpec());
    changed.stations[0].id = 'renamed';
    expect(checkLine(changed, { brief: lineBrief(), mode: 'change', before: owned(lineSpec()), stations }).problems.join('\n')).toMatch(/never changed/);
  });

  it('keep the brief\'s layout, run size and floor, unless an assumption says why', () => {
    const brief = lineBrief({ values: { layout: 'An L-shaped line, turning after ST2.', runSize: '12 printers per run.', floor: '20 m x 8 m.' } });
    const problems = checkLine(owned(lineSpec()), { brief, stations }).problems.join('\n');
    expect(problems).toMatch(/\/runSize: the brief says 12/);
    expect(problems).toMatch(/\/layout\/template: the brief asks for an L/);
    expect(problems).toMatch(/\/layout\/floor: the brief gives 20 × 8 m/);
    const explained = owned({ ...lineSpec(), assumptions: [{ id: 'why', text: 'Kept short for the demo.', refs: ['/runSize', '/layout/template', '/layout/floor'] }] });
    expect(checkLine(explained, { brief, stations }).problems).toEqual([]);
  });

  it('need an assumption for every line topic the clarifier assumed', () => {
    const brief = lineBrief({ assumed: ['transfer'] });
    expect(checkLine(owned(lineSpec()), { brief, stations }).problems.join('\n')).toMatch(/'transfer' topic \(Belts between stations\) was assumed/);
    const listed = owned({ ...lineSpec(), assumptions: [{ id: 'belt', text: 'Belt at 0.85 m.', refs: ['/belt/height'] }] });
    expect(checkLine(listed, { brief, stations }).problems).toEqual([]);
  });

  it('read the layout the brief names', () => {
    expect(briefTemplate('Straight line, flow left to right.')).toBe('straight');
    expect(briefTemplate('An L-shaped line')).toBe('L');
    expect(briefTemplate('a U shape, coming back')).toBe('U');
    expect(briefTemplate('Whatever fits.')).toBeNull();
  });

  it('send a station\'s cross-check problems to that station, the layout\'s to the line', () => {
    const line = owned(lineSpec({ floor: [6, 4] }));
    const specs = Object.fromEntries(line.stations.map((station, i) => [station.id, lineFields(stationSpec({ portHeight: i === 1 ? 0.8 : 0.85 }), line, i)]));
    const found = crossProblems(line, specs);
    expect([...found.stations.keys()]).toEqual(['printer-line-x-2']);
    expect(found.stations.get('printer-line-x-2').join('\n')).toMatch(/ST2's spec's layout.ports.input.at is at 0.8 m; the line's belts are at 0.85 m/);
    expect(found.line.join('\n')).toMatch(/\/layout\/floor: the straight line needs .* more than the 6 × 4 m/);
  });
});

describe('writing a line', () => {
  it('writes the line spec, then each station in order, filled from the line and approvable', async () => {
    const { writer, result, events } = await writeLine();
    expect(result.problems).toEqual([]);
    expect(writer.log.map((call) => call.purpose)).toEqual(['line write', 'ST1 write', 'ST2 write', 'ST3 write']);
    expect(events.filter((event) => event.type === 'station').map((event) => event.code)).toEqual(CODES);
    const docs = writer.documents();
    expect(docs.map((doc) => doc.code)).toEqual(['Line', ...CODES]);
    expect(docs.slice(1).map((doc) => doc.spec.meta.id)).toEqual(['printer-line-x-1', 'printer-line-x-2', 'printer-line-x-3']);
    expect(docs[2].spec.connections.upstream.station).toBe('printer-line-x-1');
    expect(writer.approvable).toBe(true);
    expect(writer.costUsd).toBeCloseTo(0.04);
  });

  it('sends the line spec and the station\'s place with every station message', async () => {
    const { stationCalls } = await writeLine();
    expect(stationCalls.sent[1]).toContain('<line_spec>');
    expect(stationCalls.sent[1]).toMatch(/<line_station>\n\{"id":"printer-line-x-2","code":"ST2"/);
    expect(stationCalls.sent[1]).toContain('Write the station spec for this station of the line.');
  });

  it('sends a merged station list back to the line writer, never on to the stations', async () => {
    const add = { op: 'add', path: '/stations/-', value: { id: 'printer-line-x-3', code: 'ST3', name: 'Station 3', does: 'Wires it.', takes: 'wired', gives: 'tested' } };
    const two = lineSpec({ count: 2 });
    two.stations[1].gives = 'wired';
    const { writer, lineCalls } = await writeLine({ line: [written(two), { kind: 'changes', message: 'Added ST3.', patch: [add] }] });
    expect(lineCalls.sent[1]).toMatch(/the line spec has 2\..*never merge/);
    expect(writer.line.stations).toHaveLength(3);
    expect(writer.approvable).toBe(true);
  });

  it('repairs a station whose ports miss the belt height in that station, not in the line', async () => {
    const fix = ['input', 'output'].flatMap((port) => ['at', 'edge'].map((key) => ({ op: 'replace', path: `/layout/ports/${port}/${key}/1`, value: 0.85 })));
    const { writer, stationCalls } = await writeLine({ station: [written(stationSpec()), written(stationSpec({ portHeight: 0.8 })), { kind: 'changes', message: 'Ports on the belt.', patch: fix }, written(stationSpec())] });
    expect(stationCalls.sent[2]).toMatch(/Line check: ST2's spec's layout.ports.input.at is at 0.8 m/);
    expect(writer.log.map((call) => call.purpose)).toEqual(['line write', 'ST1 write', 'ST2 write', 'ST2 repair', 'ST3 write']);
    expect(writer.approvable).toBe(true);
  });

  it('checks the layout once every footprint is known, and has the line writer fix it', async () => {
    const { writer, lineCalls } = await writeLine({ line: [written(lineSpec({ floor: [6, 4] })), { kind: 'changes', message: 'No floor limit.', patch: [{ op: 'replace', path: '/layout/floor', value: null }] }] });
    expect(lineCalls.sent[1]).toContain('<station_specs>');
    expect(lineCalls.sent[1]).toMatch(/more than the 6 × 4 m/);
    expect(writer.line.layout.floor).toBeNull();
    expect(writer.approvable).toBe(true);
  });

  it('stops before the stations when the line spec still has the wrong stations', async () => {
    const two = written(lineSpec({ count: 2 }));
    const same = { kind: 'changes', message: 'Kept.', patch: [] };
    const { writer } = await writeLine({ line: [two, same, same, same], station: [] });
    expect(writer.writers).toEqual([]);
    expect(writer.problems[0]).toMatch(/^Line: \/stations: the brief lists 3 stations/);
    expect(writer.approvable).toBe(false);
  });
});

describe('changing, undoing and approving a line', () => {
  it('passes a station\'s part of a change to that station only, and moves every document to the next revision', async () => {
    const { writer, lineCalls, stationCalls } = await writeLine();
    lineCalls.replies.push({ kind: 'changes', message: 'Passed to ST2.', patch: [], stations: [{ id: 'printer-line-x-2', request: 'Call it the fast frame.' }] });
    stationCalls.replies.push({ kind: 'changes', message: 'Renamed.', patch: [{ op: 'replace', path: '/meta/name', value: 'Fast frame' }] });
    const result = await writer.propose('rename ST2 the fast frame');
    expect(result.kind).toBe('changes');
    expect(result.lines).toEqual([expect.stringMatching(/^ST2 › /)]);
    expect(stationCalls.sent.at(-1)).toContain('Call it the fast frame.');
    writer.accept();
    expect(writer.documents().map((doc) => doc.spec.meta.revision)).toEqual([2, 2, 2, 2]);
    expect(writer.writers[1].spec.meta.name).toBe('Fast frame');
    expect(writer.history.map((entry) => entry.revision)).toEqual([1, 2]);
  });

  it('carries a line change into every station, and shows what it breaks', async () => {
    const { writer, lineCalls } = await writeLine();
    lineCalls.replies.push({ kind: 'changes', message: 'Belt at 0.9 m.', patch: [{ op: 'replace', path: '/belt/height', value: 0.9 }] });
    const result = await writer.propose('raise the belt to 0.9 m');
    expect(result.lines.filter((line) => /Interface › Height/i.test(line)).map((line) => line.split(' › ')[0])).toEqual(CODES);
    expect(result.problems.filter((problem) => /ports.input.at is at 0.85 m; the line's belts are at 0.9 m/.test(problem)).map((problem) => problem.split(':')[0])).toEqual(CODES);
    writer.reject();
    expect(writer.proposal).toBeNull();
    expect(writer.line.belt.height).toBe(0.85);
  });

  it('goes back to an earlier revision as a new one', async () => {
    const { writer, lineCalls, stationCalls } = await writeLine();
    lineCalls.replies.push({ kind: 'changes', message: '', patch: [], stations: [{ id: 'printer-line-x-1', request: 'rename' }] });
    stationCalls.replies.push({ kind: 'changes', message: '', patch: [{ op: 'replace', path: '/meta/name', value: 'Renamed' }] });
    await writer.propose('rename ST1');
    writer.accept();
    writer.revert(1);
    expect(writer.line.meta.revision).toBe(3);
    expect(writer.writers[0].spec.meta.name).toBe(st2.meta.name);
    expect(writer.history.at(-1).request).toBe('Back to revision 1');
  });

  it('approves every document at once, and only with no problem left', async () => {
    const { writer } = await writeLine();
    writer.approve();
    expect(writer.documents().map((doc) => doc.spec.meta.status)).toEqual(['approved', 'approved', 'approved', 'approved']);
    const broken = await writeLine({ station: [written(stationSpec()), written(stationSpec({ portHeight: 0.8 })), ...Array(3).fill({ kind: 'changes', message: '', patch: [] }), written(stationSpec())] });
    expect(broken.writer.approvable).toBe(false);
    expect(() => broken.writer.approve()).toThrow(/problem/);
  });

  it('goes on from its stored record', async () => {
    const { writer, lineCalls } = await writeLine();
    const record = JSON.parse(JSON.stringify(writer.toRecord()));
    expect(record).toMatchObject({ kind: 'line', current: { meta: { id: 'printer-line-x' } }, stations: [{ code: 'ST1' }, { code: 'ST2' }, { code: 'ST3' }] });
    const again = LineSpecWriter.fromRecord(record, { call: async () => ({}), callLine: lineCalls.call, brief: lineBrief(), stations });
    expect(again.documents().map((doc) => doc.spec.meta.id)).toEqual(writer.documents().map((doc) => doc.spec.meta.id));
    expect(again.approvable).toBe(true);
  });
});
