// A Station Builder run: from an approved brief to a generated line in src/station/generated/<line>/.
// The graph (graph.js) moves it: clarify and spec are done by the Spec extraction crew, approve is the
// owner's gate, build runs the Builder station by station with a gate per finished station (shown as
// the station itself, its settings editable by hand, and as a spec.json diff), checks runs the library checks, fix sends what they found back to the Builder a few
// rounds at most, then the run ends (handed to the owner if problems remain).
//
// Two modes: 'llm' (the Builder on the provider the crew settings choose; Mock replays recordings) and
// 'rehearsal' (the Builder's answers scripted from a hand-written example line, $0, labelled as such).
import { createBuilder } from '../builder/builder.js';
import { createBuildSession } from '../builder/session.js';
import { loadRehearsal } from '../builder/rehearsal.js';
import { createEditor } from '../editor/editor.js';
import { describeDiff } from '../diff.js';
import { END, MAX_FIX_ROUNDS, runUntilInterrupt } from './graph.js';
import { camel } from '../extraction/brief.js';
import { paramFields } from '../../src/station/library/registry.js';
import { shortSummary } from '../../src/station/library/catalog.js';
import { CONVENTIONS } from '../../src/station/library/core/conventions.js';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const kebab = (id) => id.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

export class RunError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** The Builder's job from an approved brief: the line, the product and the planned stations. */
export function jobFromBrief(brief) {
  const p = brief.product;
  const product = p.kind === 'catalog'
    ? { kind: 'catalog', type: p.type, params: { ...p.params } }
    : { kind: 'parametric', params: { ...p.params } };
  return {
    line: { id: camel(brief.line.id), title: brief.line.title, runSize: brief.line.runSize, conventions: { beltHeight: brief.line.beltHeight }, transport: { type: brief.line.transport, params: {} } },
    product,
    plan: brief.stations.map((s) => ({ id: s.id, title: s.title, does: s.does, steps: s.steps })),
  };
}

export function newRun({ id, brief, mode = 'llm', rehearsal = null, lineId, order }) {
  if (brief?.status !== 'approved') throw new RunError('a run starts from an approved spec', 409);
  if (!['llm', 'rehearsal'].includes(mode)) throw new RunError(`mode must be llm or rehearsal, not "${mode}"`);
  return {
    id, createdAt: new Date().toISOString(),
    node: 'clarify', trail: [], interrupt: null,
    brief, mode, rehearsal: mode === 'rehearsal' ? rehearsal ?? 'bottling' : null,
    lineId, order,
    build: null, written: null, checks: null, fixRounds: 0, handover: null,
    edit: null, gateProblems: null, log: [],
  };
}

/**
 * @param {object} deps
 * @param {object} deps.registry
 * @param {string} deps.root        project root (rehearsals, fixtures)
 * @param {string} deps.outRoot     where generated lines go (src/station/generated)
 * @param {object} deps.llm         the LLM layer ({ call })
 * @param {object} deps.compiler    { specsFromFactory, compileLineSpecs, compileStationSpec, writeTwinGen, writeSpec, validateSpec, validateLineSpec, libraryLineProblems }
 * @param {Function} [deps.play]    whether the Builder plays each station once it passes (default true)
 * @param {Function} [deps.urlOf]   a file under outRoot → the URL the dev server serves it at (the 3D preview)
 */
export function createRunner({ registry, root, outRoot, llm, compiler, play = true, urlOf = null }) {
  const log = (run, node, text, extra = {}) => run.log.push({ at: new Date().toISOString(), node, text, ...extra });

  function parts(run) {
    let job;
    let plan;
    let source;
    let builderLlm = llm;
    if (run.mode === 'rehearsal') {
      const r = loadRehearsal(registry, run.rehearsal, { root });
      job = { line: { ...r.job.line, title: run.brief.line.title }, product: r.job.product };
      plan = r.plan;
      builderLlm = r.llm;
      source = { kind: 'rehearsal', name: r.name, title: r.title, about: r.about };
    } else {
      const j = jobFromBrief(run.brief);
      job = { line: j.line, product: j.product };
      plan = j.plan;
      source = { kind: 'llm' };
    }
    const builder = createBuilder({ registry, llm: builderLlm, root: null, play });
    const session = createBuildSession({ builder, job, plan, source, gates: 'station', state: run.build, save: (s) => { run.build = s; } });
    run.build = session.state();
    return { builder, session, job };
  }

  /** Every station's spec.json and the line spec, for a factory. */
  function specsOf(run, factory) {
    return compiler.specsFromFactory(registry, factory, { lineId: run.lineId, lineName: run.brief.line.title, order: run.order, source: `Station Builder run ${run.id}${run.mode === 'rehearsal' ? ' (rehearsal)' : ''}` });
  }

  /** The spec.json diff a gate shows: the station's spec as approved so far → as drafted. */
  function specDiff(run, base, draft, stationId) {
    try {
      const after = specsOf(run, draft).stations.find((s) => s.folder === kebab(stationId));
      const before = base?.stations?.some((s) => s.id === stationId) ? specsOf(run, base).stations.find((s) => s.folder === after.folder) : null;
      return { file: `${run.lineId}/${after.folder}/spec.json`, ops: describeDiff(before?.spec ?? {}, after.spec).slice(0, 200) };
    } catch (error) {
      return { file: null, ops: [], note: `No spec diff for this draft (${error.message}).` };
    }
  }

  /**
   * A finished station as the gate shows it: its machines with the settings you can change (numbers,
   * on / off, choices), the shell's machines, and the process steps with their times and texts.
   */
  function stationView(run, station) {
    if (!station) return null;
    const ctx = { beltHeight: run.brief.line.beltHeight ?? CONVENTIONS.beltHeight };
    const SIMPLE = ['number', 'integer', 'boolean', 'enum'];
    const field = (f, value) => ({ key: f.key, label: f.label, kind: f.kind, min: f.min, max: f.max, step: f.step, options: f.options, value });
    const machines = (station.equipment ?? []).map((e) => {
      const def = registry.getComponent(e.type);
      const fields = def ? paramFields(def.params).filter((f) => SIMPLE.includes(f.kind)).map((f) => field(f, e.params?.[f.key] ?? f.default)) : [];
      return { id: e.id, type: e.type, about: def ? shortSummary(def.summary, 70) : '', fields };
    });
    let shell = null;
    if (station.shell) {
      try {
        shell = { type: station.shell.type, machines: registry.expandShell(station.shell.type, station.shell.params ?? {}, ctx).equipment.map((e) => ({ id: e.id, type: e.type })) };
      } catch {
        shell = { type: station.shell.type, machines: [] };
      }
    }
    const steps = (station.process ?? []).map((op, index) => {
      const def = registry.getOp(op.op);
      const numbers = def ? paramFields(def.args).filter((f) => ['number', 'integer'].includes(f.kind) && typeof op[f.key] === 'number').map((f) => field(f, op[f.key])) : [];
      const timing = op.timing && typeof op.timing === 'object'
        ? Object.entries(op.timing).filter(([, v]) => typeof v === 'number').map(([k, v]) => ({ key: `timing.${k}`, label: k, kind: 'number', min: 0, max: 60, step: 0.05, value: v, unit: 's' }))
        : [];
      return { index, op: op.op, machine: op.machine ?? null, label: op.label ?? null, about: def ? shortSummary(def.summary, 70) : '', fields: [...numbers, ...timing] };
    });
    return { id: station.id, code: station.code ?? null, title: station.title, conveyor: station.conveyor, inputStage: station.inputStage ?? null, machines, shell, steps };
  }

  /**
   * The 3D preview of a station waiting at its gate: the station compiled on its own (the same compiler
   * as the line) into src/station/generated/_preview-<run>/, one file named by its content, older ones
   * removed. No manifest, so the twin's scene list never shows it. → { url } or { error }.
   */
  const previewDir = (run) => join(outRoot, `_preview-${run.id}`);
  function writePreview(run, factory, stationId) {
    if (!compiler.compileStationSpec || !urlOf) return null;
    try {
      const st = specsOf(run, factory).stations.find((s) => s.folder === kebab(stationId));
      const code = compiler.compileStationSpec(registry, st.spec, { folder: `_preview-${run.id}` }).files.find((f) => f.path.endsWith('/station.js')).content;
      const name = `p-${createHash('sha256').update(code).digest('hex').slice(0, 12)}.js`;
      const dir = previewDir(run);
      mkdirSync(dir, { recursive: true });
      for (const old of readdirSync(dir)) if (old !== name) rmSync(join(dir, old), { force: true });
      writeFileSync(join(dir, name), code);
      return { url: urlOf(join(dir, name)) };
    } catch (error) {
      return { error: `No 3D preview for this draft (${error.message}).` };
    }
  }
  const dropPreview = (run) => { if (existsSync(previewDir(run))) rmSync(previewDir(run), { recursive: true, force: true }); };

  /** Writes the line's specs, brief and compiled code. */
  function writeLine(run, factory) {
    const { lineSpec, stations } = specsOf(run, factory);
    const byFolder = Object.fromEntries(stations.map((s) => [s.folder, s.spec]));
    const errors = [];
    for (const { folder, spec } of stations) {
      const v = compiler.validateSpec(spec);
      if (!v.valid) errors.push(...v.errors.map((e) => `${folder}/spec.json ${e.path || '/'} ${e.message}`));
    }
    const lv = compiler.validateLineSpec(lineSpec, byFolder);
    if (!lv.valid) errors.push(...lv.errors.map((e) => `line.spec.json ${e.path || '/'} ${e.message}`));
    if (errors.length) throw new RunError(`the specs do not validate, nothing written: ${errors.slice(0, 5).join('; ')}`);
    const dir = `${outRoot}/${run.lineId}`;
    compiler.writeSpec(`${dir}/line.spec.json`, lineSpec);
    for (const { folder, spec } of stations) compiler.writeSpec(`${dir}/${folder}/spec.json`, spec);
    compiler.writeSpec(`${dir}/brief.json`, run.brief);
    const compiled = compiler.compileLineSpecs(registry, lineSpec, byFolder);
    const result = compiler.writeTwinGen(compiled, outRoot);
    dropPreview(run);
    run.written = { folder: `src/station/generated/${run.lineId}/`, specs: stations.length + 1, files: result.written.length + result.unchanged.length, lineSpec, byFolder };
    return run.written;
  }

  function check(run) {
    const { lineSpec, byFolder } = run.written;
    const r = compiler.libraryLineProblems(registry, lineSpec, byFolder, { play });
    const problems = r.problems.filter((p) => p.severity === 'error');
    run.checks = { ok: problems.length === 0, problems: problems.slice(0, 30), warnings: r.problems.filter((p) => p.severity !== 'error').length, at: new Date().toISOString() };
    return run.checks;
  }

  /** The Fixer: each station a problem points at is built again with the problems as feedback. */
  async function fix(run) {
    const { builder, session, job } = parts(run);
    const s = session.state();
    const folders = [...new Set(run.checks.problems.map((p) => p.file.split('/')[0]).filter((f) => f !== 'line.spec.json'))];
    let changed = 0;
    for (const folder of folders) {
      const index = s.approved.findIndex((st) => kebab(st.id) === folder);
      if (index < 0) continue;
      const found = run.checks.problems.filter((p) => p.file.startsWith(`${folder}/`)).map((p) => `${p.path}: ${p.message}`).join('\n');
      const build = builder.newBuild();
      build.feedback = `The automatic checks found these problems in this station after it was built:\n${found}\nFix exactly these and keep the rest.`;
      const r = await builder.advance({ ...job, stations: s.approved.slice(0, index), plan: s.plan[index] }, build, { stopAfter: 'process' });
      if (r.ok && r.done && JSON.stringify(r.station) !== JSON.stringify(s.approved[index])) {
        s.approved = s.approved.map((st, i) => (i === index ? r.station : st));
        changed += 1;
      }
    }
    s.base = builder.factoryOf(job, s.approved);
    run.build = s;
    return changed;
  }

  const nodes = {
    clarify: async () => ({ next: 'spec', note: 'Spec extraction crew: Clarifier' }),
    spec: async () => ({ next: 'approve', note: 'Spec extraction crew: Spec writer' }),
    approve: async (run) => (run.brief.status === 'approved' ? { next: 'build', note: `approved revision ${run.brief.revision ?? ''}`.trim() } : { interrupt: { kind: 'approve' } }),
    build: async (run) => {
      const { session } = parts(run);
      let view = session.view();
      if (view.finished) {
        writeLine(run, session.factory());
        log(run, 'build', `Wrote ${run.written.folder}`);
        return { next: 'checks' };
      }
      if (!view.gate) {
        try {
          view = await session.next();
        } catch (error) {
          log(run, 'build', error.message, { error: true });
          return { interrupt: { kind: 'error', message: error.message, code: error.code ?? null } };
        }
        const g = session.state().gate;
        g.specDiff = specDiff(run, session.state().base, g.factory, g.station);
        g.view = stationView(run, g.stationData);
        g.preview = g.ok ? writePreview(run, g.factory, g.station) : null;
        log(run, 'build', `${g.title}: ${g.phase} draft${g.ok ? '' : ' failed its checks'}`);
      }
      return { interrupt: { kind: 'gate' } };
    },
    checks: async (run) => {
      const c = check(run);
      log(run, 'checks', c.ok ? 'All checks pass' : `${c.problems.length} problems`);
      if (c.ok) return { next: END };
      if (run.fixRounds >= MAX_FIX_ROUNDS) {
        run.handover = c.problems;
        return { next: END, note: `handed to you after ${run.fixRounds} fix rounds` };
      }
      return { next: 'fix' };
    },
    fix: async (run) => {
      run.fixRounds += 1;
      let changed = 0;
      try {
        changed = await fix(run);
      } catch (error) {
        log(run, 'fix', error.message, { error: true });
      }
      log(run, 'fix', `Round ${run.fixRounds}: ${changed} station${changed === 1 ? '' : 's'} rebuilt`);
      if (!changed) {
        run.handover = run.checks.problems;
        return { next: END, note: 'nothing the Fixer could change: handed to you' };
      }
      writeLine(run, run.build.base);
      return { next: 'checks' };
    },
  };

  const advance = (run) => runUntilInterrupt(run, nodes);

  /**
   * Approves the waiting station. With `edits` (your own changes to its settings), they are applied and
   * checked first: if they break a check, nothing is approved and run.gateProblems says why.
   */
  async function approveGate(run, edits = null) {
    if (run.interrupt?.kind !== 'gate') throw new RunError('there is no draft waiting', 409);
    const { session } = parts(run);
    run.gateProblems = null;
    if (edits?.length) {
      const r = session.revise(edits);
      const g = session.state().gate;
      if (!r.ok) {
        run.gateProblems = r.problems.slice(0, 12);
        log(run, 'build', `Your changes to ${g.title} broke a check; nothing approved`, { error: true });
        return { interrupt: run.interrupt };
      }
      g.specDiff = specDiff(run, session.state().base, g.factory, g.station);
      g.view = stationView(run, g.stationData);
      g.preview = writePreview(run, g.factory, g.station);
      log(run, 'build', `${g.title}: ${edits.length} change${edits.length === 1 ? '' : 's'} by you, checks pass`);
    }
    session.approve();
    log(run, 'build', 'Station approved');
    return advance(run);
  }

  /** Sends the station back with a comment, to the part named (layout, machines or process). */
  async function rejectGate(run, comment, phase = null) {
    if (run.interrupt?.kind !== 'gate') throw new RunError('there is no draft waiting', 409);
    const { session } = parts(run);
    run.gateProblems = null;
    try {
      session.reject(comment, phase);
    } catch (error) {
      throw new RunError(error.message);
    }
    log(run, 'build', `Sent back${phase ? ` (${phase})` : ''}: ${String(comment).slice(0, 120)}`);
    return advance(run);
  }

  async function retry(run) {
    if (run.interrupt?.kind !== 'error') throw new RunError('nothing to retry', 409);
    return advance(run);
  }

  /** The Part editor: a sentence → a patch on the built line, shown as spec.json diffs. */
  async function proposeEdit(run, request) {
    if (run.node !== END || !run.written) throw new RunError('the Part editor works on a finished line', 409);
    const editor = createEditor({ registry, llm, play });
    const before = run.build.base;
    let r;
    try {
      r = await editor.propose({ factory: before, request: String(request) });
    } catch (error) {
      return { ok: false, reply: error.code === 'mock' ? 'Mock has no recorded answer for this edit. Choose Claude API or OpenAI for the Part editor on Meet the crew.' : error.message };
    }
    if (!r.ok) return { ok: false, reply: r.questions?.length ? r.questions.join(' ') : `The edit did not pass the checks: ${(r.problems ?? []).slice(0, 3).map((p) => p.message ?? p).join('; ')}` };
    const a = specsOf(run, before);
    const b = specsOf(run, r.factory);
    const files = b.stations.map((s) => ({ file: `${run.lineId}/${s.folder}/spec.json`, ops: describeDiff(a.stations.find((x) => x.folder === s.folder)?.spec ?? {}, s.spec) })).filter((f) => f.ops.length);
    run.edit = { request: String(request), summary: r.summary, factory: r.factory, files };
    return { ok: true, reply: r.summary };
  }

  function applyEdit(run) {
    if (!run.edit) throw new RunError('there is no edit to apply', 409);
    run.build.approved = run.edit.factory.stations;
    run.build.base = run.edit.factory;
    log(run, 'edit', `Part editor: ${run.edit.request}`);
    run.edit = null;
    writeLine(run, run.build.base);
    check(run);
    return run;
  }

  return { advance, approveGate, rejectGate, retry, proposeEdit, applyEdit, discardEdit: (run) => { run.edit = null; }, specsOf };
}

/** What the page sees of a run (no factories). */
export function runView(run) {
  const b = run.build;
  const g = b?.gate;
  return {
    id: run.id, node: run.node, mode: run.mode, rehearsal: run.rehearsal, lineId: run.lineId,
    title: run.brief.line.title,
    trail: run.trail, interrupt: run.interrupt,
    plan: b ? b.plan.map((p, i) => ({ id: p.id, title: p.title, state: i < b.index ? 'approved' : i === b.index ? 'building' : 'planned' })) : [],
    gate: g ? { rev: g.rev, station: g.station, title: g.title, phase: g.phase, ok: g.ok, done: g.done, notes: g.notes, findings: g.findings, attempts: g.attempts, cost: g.cost, specDiff: g.specDiff ?? null, factoryOps: g.diff?.length ?? 0, view: g.view ?? null, preview: g.preview ?? null, edited: g.edited ?? 0, index: b.index, count: b.plan.length } : null,
    gateProblems: run.gateProblems ?? null,
    source: b?.source ?? null,
    written: run.written ? { folder: run.written.folder, specs: run.written.specs, files: run.written.files } : null,
    checks: run.checks, fixRounds: run.fixRounds, maxFixRounds: MAX_FIX_ROUNDS, handover: run.handover,
    edit: run.edit ? { request: run.edit.request, summary: run.edit.summary, files: run.edit.files } : null,
    cost: b?.cost ?? 0,
    log: run.log.slice(-40),
  };
}
