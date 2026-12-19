/*
 * Mock mode (D18): a role runs on a saved run instead of calling Claude. The saved runs are the
 * committed mock set in agent/mock/ (make-mock-set.mjs). Only the model's answers are replayed:
 * everything around them is the real code. The clarifier's replies still pass through the real
 * Conversation and its checklist rules, and the spec writer's specs through the real checks and
 * before/after. That is what mock mode is for (testing the screens and the pipeline), and it never
 * judges quality. A mock call costs nothing; the recorded cost is kept beside it.
 */
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { checkSpec } from '../spec-writer/checks.mjs';
import { describeChanges, diffSpecs } from '../spec-writer/patch.mjs';
import { SpecWriter, ownFields } from '../spec-writer/writer.mjs';
import { REPO } from './sandbox.mjs';

const MOCK_DIR = path.join(REPO, 'agent/mock');
const cache = new Map();

/** Restore into a new build folder. Only the immutable shift cache is shared. */
export function restoreMock(build, folder, id) {
  const entry = mockSets().clarifier.find((set) => set.id === id && set.quickOpen);
  if (!entry) throw new Error('This saved run has no simulation snapshot.');
  const snapshot = JSON.parse(readFileSync(path.join(MOCK_DIR, 'snapshots', entry.id, 'build.json'), 'utf8'));
  const sim = snapshot.build.sim;
  const target = path.join(folder, 'sim');
  mkdirSync(target, { recursive: true });
  for (const file of ['params.json', 'model.py', 'MODEL-NOTES.md', 'validation.json', 'twin-nominal.log.json']) {
    copyFileSync(path.join(REPO, sim.saved, file), path.join(target, file));
  }
  sim.folder = path.relative(REPO, target);
  sim.snapshot = entry.id;
  return Object.assign(build, snapshot);
}

export function mockManifest() {
  if (!cache.has('manifest')) cache.set('manifest', JSON.parse(readFileSync(path.join(MOCK_DIR, 'manifest.json'), 'utf8')));
  return cache.get('manifest');
}

/** The Sim modeller's, Sim fixer's and Analyst's saved answers (agent/mock/sim/manifest.json, team-made). */
export function simManifest() {
  if (!cache.has('simManifest')) cache.set('simManifest', JSON.parse(readFileSync(path.join(MOCK_DIR, 'sim/manifest.json'), 'utf8')));
  return cache.get('simManifest');
}

/**
 * The saved runs each role can replay; the fixer replays as part of the review loop, the Sim
 * fixer as part of the Sim modeller's set (the answers of both roles are saved together). Each of the
 * Clarifier's carries `opening`, the description the saved conversation started with: the Brief
 * step fills it in on Mock, so the brief, the documents and the build all match that saved run.
 */
export function mockSets() {
  const manifest = mockManifest();
  if (!cache.has('clarifierSets')) {
    cache.set('clarifierSets', manifest.clarifier.map((entry) => {
      let opening = null;
      try { opening = JSON.parse(readFileSync(path.join(REPO, entry.file), 'utf8')).log?.[0]?.user ?? null; } catch { /* a missing recording: no opening */ }
      return { ...entry, opening };
    }));
  }
  const sim = simManifest().sets;
  return { clarifier: cache.get('clarifierSets'), specWriter: manifest.specWriter, builder: manifest.builder, reviewer: manifest.review, fixer: manifest.review, partEditor: manifest.partEditor, simModeller: sim, simFixer: sim, analyst: simManifest().analyst ?? [] };
}

/** A saved run of a role: the one with this id, else the first one `fits` (e.g. a line's, or a station's). */
export function mockSet(role, id, fits = () => true) {
  const sets = (mockSets()[role] ?? []).filter(fits);
  const entry = sets.find((set) => set.id === id) ?? sets[0];
  if (!entry) throw new Error(`no saved run for ${role}`);
  if (!cache.has(entry.file)) cache.set(entry.file, JSON.parse(readFileSync(path.join(REPO, entry.file), 'utf8')));
  return { entry, data: cache.get(entry.file) };
}

/**
 * The Sim modeller and the Sim fixer on a saved set (simulation crew, batch 5): `write` gives the
 * set's first answer (the modeller's), `fix` the next ones in order. Each answer is built from a
 * model file of the repo plus the saved notes, in the shape the real answer has (one ```python
 * block, then Notes:), so the real parser, the real validator and the real fix loop run on it.
 * `pace` scales the waits (0 in the tests).
 */
export function mockSimCalls({ setId, line, pace = 1 } = {}) {
  const { entry, data } = mockSet('simModeller', setId, (set) => !line || set.line === line);
  let next = 0;
  const answer = async (role) => {
    const saved = data.answers[next] ?? null;
    next += 1;
    if (!saved || saved.role !== role) {
      return { output: `This saved set has no more ${role === 'simFixer' ? 'fixes' : 'models'}. To go on, put the Sim modeller and fixer on a model in the crew settings.`, costUsd: 0, ms: 0, usage: null, recordedCostUsd: null };
    }
    await wait((saved.ms ?? 2000) * pace);
    const code = readFileSync(path.join(REPO, saved.modelFile), 'utf8');
    const notes = (saved.notes ?? []).map((note) => `- ${note}`).join('\n') || '- none';
    return { output: `\`\`\`python\n${code}\`\`\`\n\nNotes:\n${notes}\n`, costUsd: 0, ms: (saved.ms ?? 2000) * pace, usage: null, recordedCostUsd: null };
  };
  return { setId: entry.id, entry, write: () => answer('simModeller'), fix: () => answer('simFixer') };
}

/**
 * The Analyst on a saved set (simulation crew, batch 6): a chat message gets the saved plan, a
 * report request (its input has <results>) the saved report. The real checklist runs on the plan,
 * the real experiment on the line's settings, and the real number check on the report, so a
 * setting changed since the set was made shows up as numbers the check can't find.
 */
export function mockAnalystCall({ setId, line, pace = 1 } = {}) {
  const { entry, data } = mockSet('analyst', setId, (set) => !line || set.line === line);
  const call = async (text) => {
    const ms = Math.round((text.includes('<results>') ? 2500 : 1500) * pace);
    await wait(ms);
    const value = text.includes('<results>') ? data.report : data.plan;
    return { output: JSON.stringify(value), costUsd: 0, ms, usage: null, recordedCostUsd: null };
  };
  return { setId: entry.id, entry, suggestion: data.suggestion ?? null, call };
}

export const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * The clarifier's engine on a saved conversation: each call returns the next recorded reply,
 * whatever was typed (the screen offers the recorded message so the replay reads naturally).
 */
export function mockClarifierEngine({ setId, cursor = 0, delayMs = 900, onSnapshot = () => {} }) {
  const { entry, data } = mockSet('clarifier', setId);
  let position = cursor;
  return {
    model: `mock:${entry.id}`,
    setId: entry.id,
    snapshot: () => ({ cursor: position }),
    suggestion: () => data.log[position]?.user ?? null,
    async send() {
      const recorded = data.log[Math.min(position, data.log.length - 1)];
      position += 1;
      onSnapshot({ cursor: position });
      await wait(delayMs);
      return { output: structuredClone(recorded.turn), costUsd: 0, ms: delayMs, usage: null, recordedCostUsd: recorded.costUsd };
    },
  };
}

/** What the next recorded clarifier message is, for the composer. */
export function mockClarifierSuggestion(setId, cursor) {
  const { data } = mockSet('clarifier', setId);
  return data.log[cursor]?.user ?? null;
}

/**
 * The spec writer on a saved run: write() gives the recorded first spec, propose() the recorded
 * changes in order. The real checks run on both, against the brief this build really has.
 */
export class MockSpecWriter extends SpecWriter {
  constructor({ setId, cursor = 0, delayMs = 1500, ...options }) {
    super({ ...options, call: async () => { throw new Error('a mock spec writer makes no calls'); } });
    const { entry, data } = mockSet('specWriter', setId, (set) => set.kind !== 'line');
    this.setId = entry.id;
    this.recording = data;
    this.cursor = cursor;
    this.delayMs = delayMs;
  }

  async write() {
    await wait(this.delayMs);
    this.spec = ownFields(structuredClone(this.recording.spec));
    const checked = checkSpec(this.spec, { brief: this.brief, mode: 'write', stations: this.stations });
    this.problems = checked.problems;
    this.warnings = checked.warnings;
    this.history = [{ revision: 1, spec: structuredClone(this.spec), request: null, lines: [] }];
    this.log.push({ purpose: 'write', costUsd: 0, ms: this.delayMs, recordedCostUsd: this.recording.costUsd, recordedMs: this.recording.ms });
    this.onEvent({ type: 'call', purpose: 'write', costUsd: 0, ms: this.delayMs });
    return { spec: this.spec, message: this.recording.message, problems: this.problems, warnings: this.warnings, repairs: [] };
  }

  async propose(request) {
    if (!this.spec) throw new Error('write the spec first');
    await wait(Math.round(this.delayMs / 2));
    const recorded = this.recording.changes[this.cursor];
    this.log.push({ purpose: 'change', costUsd: 0, ms: this.delayMs, recordedCostUsd: recorded?.costUsd ?? 0 });
    if (!recorded) {
      this.proposal = null;
      return { kind: 'noChange', message: 'This saved run has no more recorded changes. To ask for a new one, put the spec writer on Subscription in the crew settings.', changes: [], lines: [], problems: [], mockRequest: null };
    }
    this.cursor += 1;
    if (recorded.kind !== 'changes' || !recorded.specAfter) {
      this.proposal = null;
      return { kind: 'noChange', message: recorded.message, changes: [], lines: [], problems: [], mockRequest: recorded.request };
    }
    const before = this.spec;
    const candidate = ownFields(structuredClone(recorded.specAfter), { revision: before.meta.revision, status: before.meta.status, before });
    candidate.meta.id = before.meta.id;
    const checked = checkSpec(candidate, { brief: this.brief, mode: 'change', before, stations: this.stations });
    const changes = diffSpecs(before, candidate);
    this.proposal = { request, spec: candidate, problems: checked.problems, warnings: checked.warnings, changes, message: recorded.message };
    return {
      kind: changes.length ? 'changes' : 'noChange',
      message: recorded.message,
      changes,
      lines: describeChanges(changes, before, candidate),
      problems: checked.problems,
      warnings: checked.warnings,
      repairs: [],
      ignoredOwned: [],
      mockRequest: recorded.request,
    };
  }
}

/** The recorded change the next mock proposal replays (the composer offers it). */
export function mockSpecSuggestion(setId, cursor) {
  const { data } = mockSet('specWriter', setId);
  return data.changes?.[cursor]?.request ?? null;
}

/**
 * The line spec writer on a saved line run (step 1.4): the real LineSpecWriter (line-writer.mjs),
 * whose two model calls answer from the recording instead of Claude. The line write gives the
 * recorded line spec, each station write the next recorded station spec, in line order; a repair
 * gives an empty patch (what was recorded is already repaired), and a change is declined (the run
 * has no recorded change). So every check, cross-check and the layout check run for real on the
 * recorded documents, against the brief this build really has.
 */
export function mockLineCalls({ setId, delayMs = 1400 } = {}) {
  const { entry, data } = mockSet('specWriter', setId, (set) => set.kind === 'line');
  let written = 0;
  const answer = async (value, ms = delayMs) => {
    await wait(ms);
    return { output: JSON.stringify(value), costUsd: 0, ms, usage: null };
  };
  const noChange = { kind: 'noChange', message: 'This saved line run has no recorded changes. To ask for one, put the Spec writer on Subscription in the crew settings.' };
  return {
    setId: entry.id,
    recording: data,
    callLine: (text) => {
      if (text.includes('<user_message>')) return answer(noChange, delayMs / 2);
      if (text.includes('<current_spec>')) return answer({ patch: [] }, delayMs / 2);
      return answer({ message: data.message.split('\n\n')[0], spec: structuredClone(data.line) });
    },
    call: (text) => {
      if (text.includes('<user_message>')) return answer(noChange, delayMs / 2);
      if (text.includes('<current_spec>')) return answer({ patch: [] }, delayMs / 2);
      const station = data.stations[Math.min(written, data.stations.length - 1)];
      written += 1;
      return answer({ message: `${station.code} as recorded.`, spec: structuredClone(station.spec) }, delayMs * 2);
    },
  };
}
