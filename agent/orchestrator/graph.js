// The orchestrator's graph: plain code, with the node names a LangGraph port will keep (LangGraph:
// coming soon). Each node is a function of the run state that returns the next node, or stops at an
// interrupt (a human gate) or at the end. The edges here are the only moves allowed.
//
//   clarify → spec → approve ⏸ → build ⏸(per phase) → checks → fix ↺ checks → done
export const NODES = Object.freeze(['clarify', 'spec', 'approve', 'build', 'checks', 'fix', 'done']);
export const END = 'done';
export const MAX_FIX_ROUNDS = 3;

export const EDGES = Object.freeze({
  clarify: ['spec'],
  spec: ['approve'],
  approve: ['build'],
  build: ['build', 'checks'],
  checks: ['fix', 'done'],
  fix: ['checks', 'done'],
  done: [],
});

export class GraphError extends Error {}

/** Moves a run along one edge, refusing any move the graph does not have. */
export function moveTo(run, next, note = null) {
  if (!EDGES[run.node]?.includes(next)) throw new GraphError(`no edge ${run.node} → ${next}`);
  run.trail.push({ from: run.node, to: next, at: new Date().toISOString(), ...(note ? { note } : {}) });
  run.node = next;
  return run;
}

/**
 * Runs nodes until one interrupts (returns { interrupt }) or the end is reached.
 * @param {object} run     the run state (node, trail, …)
 * @param {Record<string, Function>} nodes   node name → async (run) → { next } | { interrupt }
 * @param {number} [maxSteps]  a guard against a loop the graph does not allow to end
 */
export async function runUntilInterrupt(run, nodes, maxSteps = 50) {
  for (let i = 0; i < maxSteps; i += 1) {
    if (run.node === END) return { done: true };
    const node = nodes[run.node];
    if (!node) throw new GraphError(`no node "${run.node}"`);
    const out = await node(run);
    if (out.interrupt) {
      run.interrupt = out.interrupt;
      return { interrupt: out.interrupt };
    }
    run.interrupt = null;
    moveTo(run, out.next, out.note);
  }
  throw new GraphError(`stopped after ${maxSteps} steps at "${run.node}"`);
}
