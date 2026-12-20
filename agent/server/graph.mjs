/*
 * The orchestrator (D22, step 12): a LangGraph StateGraph that decides what runs next for each
 * build. It is plain code, not an agent: no model chooses the order. One build is one thread
 * of the graph, checkpointed in the build's folder (checkpointer.mjs), so a restart of the
 * agent server leaves every build at the gate where it waited.
 *
 *   START → route ─┬─ describe ─ clarifier ──────────────┐
 *                  ├─ spec ───── specWriter | approval ──┤
 *                  ├─ build ──── builder | simulation ───┼─→ route
 *                  ├─ review ─── reviewer | builder ─────┤
 *                  └─ done ───── simulation | reviewer … ┘
 *
 * - route reads the build's stage (pipeline.mjs stageOf) and goes to that stage's gate: a
 *   conditional edge.
 * - A gate (describe, spec, build, review, done) is an interrupt(): the graph pauses until the
 *   page (you, or the autopilot) sends one of the actions that gate allows, then resumes with it.
 *   Anything else is refused there ("not now").
 * - The step the action names (a crew role's node, or approval, the human gate: nothing is built
 *   before it) runs, and the graph waits for it to finish before it routes again. Inside a step
 *   the existing pieces still do the work: the clarifier, the spec writer, the builder sandbox,
 *   the review loop (at most 2 fix rounds), the line build and the simulation crew.
 *
 * Stop (build/stop, review/stop) is a signal to a running step, so it goes straight to the
 * step instead of through the graph; the step then ends and the graph routes on its result.
 */
import { Annotation, Command, START, StateGraph, interrupt } from '@langchain/langgraph';
import { FileSaver } from './checkpointer.mjs';
import { BusyError, stageOf } from './pipeline.mjs';

/** Which node runs each action. */
export const NODE_OF = {
  'clarifier/send': 'clarifier',
  'clarifier/restart': 'clarifier',
  'spec/write': 'specWriter',
  'spec/change': 'specWriter',
  'spec/accept': 'specWriter',
  'spec/reject': 'specWriter',
  'spec/revert': 'specWriter',
  'spec/approve': 'approval',
  'build/start': 'builder',
  'build/retry': 'builder',
  'build/sim-again': 'simulation',
  'review/start': 'reviewer',
  'sim/settings': 'simulation',
  'sim/experiment': 'simulation',
  'sim/what-if': 'simulation',
  'sim/analyst/message': 'simulation',
  'sim/analyst/run': 'simulation',
  'sim/analyst/restart': 'simulation',
  'sim/save': 'simulation',
  'sim/forget': 'simulation',
};

/** Signals to a running step: they skip the graph. */
export const DIRECT = new Set(['build/stop', 'review/stop']);

const SIM = Object.keys(NODE_OF).filter((action) => action.startsWith('sim/'));

/** What each gate lets through. Each step's own checks still refuse what doesn't fit the build. */
export const GATES = {
  describe: ['clarifier/send', 'clarifier/restart'],
  spec: ['clarifier/restart', 'spec/write', 'spec/change', 'spec/accept', 'spec/reject', 'spec/revert', 'spec/approve'],
  build: ['build/start', 'build/retry', 'build/sim-again', ...SIM],
  review: ['review/start', 'build/start', 'build/retry'],
  done: ['review/start', 'build/start', 'build/retry', 'build/sim-again', ...SIM],
};

export const STEPS = ['clarifier', 'specWriter', 'approval', 'builder', 'reviewer', 'simulation'];

/** Refused at the gate: the build isn't at a point where this action fits. */
export class GateError extends Error {}

const State = Annotation.Root({
  buildId: Annotation(),
  // What the gate let through: { action, body }; cleared once its step has run.
  command: Annotation({ reducer: (_old, next) => next, default: () => null }),
  // The last step: { node, action, outcome: 'done' | 'refused', why?, at }.
  last: Annotation({ reducer: (_old, next) => next, default: () => null }),
  // How many steps this build has run through the graph.
  steps: Annotation({ reducer: (sum, add) => sum + add, default: () => 0 }),
});

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  promise.catch(() => { /* awaited by act(); unhandled only when nobody waits */ });
  return { promise, resolve, reject };
};

export class Orchestrator {
  /**
   * store: the builds (store.mjs); actions: action name → (build, body) => a step's promise or a
   * value (server.mjs ACTIONS: the pipeline's methods); dir: where the builds' folders are.
   */
  constructor({ store, actions, dir, checkpointer = new FileSaver({ dir }) }) {
    this.store = store;
    this.actions = actions;
    this.checkpointer = checkpointer;
    this.runs = new Map(); // build id → { started, done } of the action going through the graph now
    this.graph = this.compile();
  }

  compile() {
    const graph = new StateGraph(State)
      .addNode('route', () => ({}))
      .addEdge(START, 'route')
      .addConditionalEdges('route', (state) => this.stageOf(state.buildId), Object.keys(GATES));
    for (const [gate, allowed] of Object.entries(GATES)) {
      graph.addNode(gate, () => {
        const command = interrupt({ gate, allowed });
        // The orchestrator checks before it resumes; a stale command goes back to route.
        return { command: allowed.includes(command?.action) ? command : null };
      });
      graph.addConditionalEdges(gate, (state) => (state.command ? NODE_OF[state.command.action] : 'route'), [...new Set(allowed.map((action) => NODE_OF[action]))].concat('route'));
    }
    for (const node of STEPS) {
      graph.addNode(node, (state) => this.step(node, state));
      graph.addEdge(node, 'route');
    }
    return graph.compile({ checkpointer: this.checkpointer });
  }

  stageOf(buildId) {
    const build = this.store.get(buildId);
    return build ? stageOf(build) : 'describe';
  }

  /** A step node: runs the action through the pipeline and waits for it to finish. */
  async step(node, state) {
    const { action, body } = state.command;
    const build = this.store.get(state.buildId);
    const run = this.runs.get(state.buildId);
    const at = new Date().toISOString();
    let job;
    try {
      if (!build) throw new Error('No such build.');
      job = this.actions[action](build, body ?? {});
    } catch (error) {
      // The step's own checks refused it (a 400 or 409 for the page): back to the same gate.
      run?.started.reject(error);
      return { command: null, last: { node, action, outcome: 'refused', why: String(error?.message ?? error), at } };
    }
    run?.started.resolve();
    try {
      await job;
    } catch { /* the pipeline records a failed step on the build; the graph routes on it */ }
    return { command: null, last: { node, action, outcome: 'done', at }, steps: 1 };
  }

  config(buildId) {
    return { configurable: { thread_id: buildId } };
  }

  /** The gate the build's thread waits at: { gate, allowed }, or null. */
  async gate(buildId) {
    const state = await this.graph.getState(this.config(buildId));
    return { state, gate: state.tasks.flatMap((task) => task.interrupts ?? [])[0]?.value ?? null };
  }

  /**
   * Brings the build's thread to the gate of its stage: a new thread starts at START; a thread
   * left inside a step by a restart of the server, or at a gate its build has moved past (a
   * build saved before the graph, a step stopped), is routed again.
   */
  async ready(build) {
    const config = this.config(build.id);
    let { state, gate } = await this.gate(build.id);
    if (!state.next.length && !gate) {
      await this.graph.invoke({ buildId: build.id }, config);
    } else if (!gate || gate.gate !== stageOf(build)) {
      await this.graph.updateState(config, { command: null }, 'route');
      await this.graph.invoke(null, config);
    } else {
      return gate;
    }
    ({ gate } = await this.gate(build.id));
    return gate;
  }

  /**
   * One action from the page. Resolves once its step has started (the page then follows it
   * through the events) or rejects: GateError when the gate doesn't allow it, BusyError while a
   * step runs, or the step's own refusal. The graph goes on in the background to the next gate.
   */
  async act(build, action, body = {}) {
    if (DIRECT.has(action)) return this.actions[action](build, body);
    if (!NODE_OF[action]) throw new GateError(`Unknown action: ${action}.`);
    // One action at a time per build: wait for a quick one to settle, refuse while a step runs.
    for (let current = this.runs.get(build.id); current; current = this.runs.get(build.id)) {
      await current.started.promise.catch(() => {});
      if (build.busy) throw new BusyError(`${build.busy.label}: wait for it to finish.`);
      await current.done;
    }
    const run = { started: deferred(), done: null };
    let finish;
    run.done = new Promise((resolve) => { finish = resolve; });
    this.runs.set(build.id, run);
    const release = () => {
      if (this.runs.get(build.id) === run) this.runs.delete(build.id);
      finish();
    };
    try {
      const gate = await this.ready(build);
      if (!gate?.allowed.includes(action)) throw new GateError(`Not now: this build is at its ${gate?.gate ?? stageOf(build)} step.`);
      const going = this.graph.invoke(new Command({ resume: { action, body } }), this.config(build.id));
      going.then(
        () => run.started.reject(new Error('The step did not start.')), // a no-op once it has
        (error) => run.started.reject(error),
      ).finally(release);
    } catch (error) {
      release();
      throw error;
    }
    return run.started.promise;
  }

  /** Resolves once the action going through the build's graph now (if any) has reached the next gate. */
  async settled(build) {
    for (let current = this.runs.get(build.id); current; current = this.runs.get(build.id)) await current.done;
  }

  /** For the page and the tests: where a build's graph is, and its last step. */
  async where(build) {
    const { state, gate } = await this.gate(build.id);
    return { gate: gate?.gate ?? null, allowed: gate?.allowed ?? [], next: state.next, last: state.values.last ?? null, steps: state.values.steps ?? 0 };
  }

  /** The graph as a Mermaid flowchart (npm run agent:graph). */
  async mermaid() {
    return (await this.graph.getGraphAsync()).drawMermaid();
  }
}
