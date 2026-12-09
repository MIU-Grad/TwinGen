// The crew: who does what in the Station Builder Agent (design notes 21.4). Validated data, the one
// source for the Meet the crew page, the orchestrator and the LLM layer's routing. Plain data + zod,
// no LLM calls here.
//
// Four groups:
//   Requirement gathering team   Clarifier, Spec writer: turn a request into an approved spec
//   Simulation crew              all coming soon (the SimPy work is archived, archive/dt-station-gen-sim/)
//   Scene crew                   Builder, Automatic checks, Visual reviewer (coming soon), Fixer, Part editor
//   Running everything           the Orchestrator: a state machine with LangGraph node names
import { z } from 'zod';

export const GROUPS = Object.freeze([
  { id: 'requirements', name: 'Requirement gathering team', summary: 'Turns what you ask for into a spec you approve.' },
  { id: 'simulation', name: 'Simulation crew', summary: 'Models, validates and tunes the line as a simulation.' },
  { id: 'scene', name: 'Scene crew', summary: 'Builds the 3D station from the approved spec and keeps it correct.' },
  { id: 'running', name: 'Running everything', summary: 'Moves the work from one crew member to the next.' },
]);

export const AUTONOMY = Object.freeze(['talks', 'one step', 'works in a loop']);
export const STATUS = Object.freeze(['ready', 'coming soon']);

const defaults = z.object({
  provider: z.enum(['claude', 'openai', 'mock']),
  model: z.string(),
  effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']),
});

export const memberSchema = z.object({
  id: z.string().regex(/^[a-z][A-Za-z]+$/),
  group: z.enum(GROUPS.map((g) => g.id)),
  name: z.string().min(2).max(40),
  job: z.string().min(10).max(180),
  icon: z.string().regex(/^[a-z0-9-]+$/), // a lucide icon name
  llm: z.boolean(), // false: plain code, runs locally for free
  autonomy: z.enum(AUTONOMY),
  canTouch: z.array(z.string()).min(1),
  status: z.enum(STATUS),
  default: defaults.nullable(), // the model it starts on (null for plain code)
  note: z.string().max(140).optional(),
}).strict().refine((m) => m.llm === (m.default !== null), { message: 'a model role has a default model; plain code has none' });

const best = (effort = 'high') => ({ provider: 'claude', model: 'claude-opus-5-5', effort });

/** Every crew member, in the order the page shows them. */
export const CREW = Object.freeze([
  { id: 'clarifier', group: 'requirements', name: 'Clarifier', icon: 'message-circle-question-mark', llm: true, autonomy: 'talks', status: 'ready',
    job: 'Finds what your request leaves open and asks the few questions that matter most, each with a default you can take in one click.',
    canTouch: ['the draft spec', 'the kit and library summary (read only)'], default: best('low') },
  { id: 'specWriter', group: 'requirements', name: 'Spec writer', icon: 'scroll-text', llm: true, autonomy: 'talks', status: 'ready',
    job: 'Writes the spec from your answers, shows what it guessed, and applies your changes as patches you can undo.',
    canTouch: ['the draft spec'], default: best('medium') },

  { id: 'simModeller', group: 'simulation', name: 'Sim modeller', icon: 'chart-network', llm: true, autonomy: 'one step', status: 'coming soon',
    job: 'Turns the approved spec into a discrete-event model of the line.', canTouch: ['the simulation model'], default: best('medium') },
  { id: 'simValidator', group: 'simulation', name: 'Sim validator', icon: 'scale', llm: true, autonomy: 'one step', status: 'coming soon',
    job: 'Checks the simulation against the 3D cycle times and the spec.', canTouch: ['simulation reports (read only)'], default: best('medium') },
  { id: 'simFixer', group: 'simulation', name: 'Sim fixer', icon: 'bandage', llm: true, autonomy: 'works in a loop', status: 'coming soon',
    job: 'Repairs the simulation model until the validator is satisfied.', canTouch: ['the simulation model'], default: best('medium') },
  { id: 'analyst', group: 'simulation', name: 'Analyst', icon: 'chart-column', llm: true, autonomy: 'one step', status: 'coming soon',
    job: 'Reads the simulation results: throughput, bottleneck, utilisation, and explains them.', canTouch: ['simulation results (read only)'], default: best('medium') },
  { id: 'optimizer', group: 'simulation', name: 'Optimizer', icon: 'gauge', llm: true, autonomy: 'works in a loop', status: 'coming soon',
    job: 'Proposes changes to the spec that raise throughput, and tests them in the simulation.', canTouch: ['spec proposals'], default: best('high') },

  { id: 'builder', group: 'scene', name: 'Builder', icon: 'hammer', llm: true, autonomy: 'works in a loop', status: 'ready',
    job: 'Builds each station from the library in three phases (layout, machines, process) and writes it into spec.json.',
    canTouch: ['station spec.json files'], default: best('high') },
  { id: 'checks', group: 'scene', name: 'Automatic checks', icon: 'shield-check', llm: false, autonomy: 'one step', status: 'ready',
    job: 'Plain code: schema, catalog, reach, clashes, takt and a played run, on every change.', canTouch: ['check reports'], default: null },
  { id: 'visualReviewer', group: 'scene', name: 'Visual reviewer', icon: 'scan-eye', llm: true, autonomy: 'one step', status: 'coming soon',
    job: 'Looks at screenshots of the built station and says what looks wrong.', canTouch: ['review notes'], default: best('medium'),
    note: 'Its text critic is kept as a hidden helper (agent/reviewer/critique.js).' },
  { id: 'fixer', group: 'scene', name: 'Fixer', icon: 'wrench', llm: true, autonomy: 'works in a loop', status: 'ready',
    job: 'Takes what the checks found back to the phase it belongs to, a few rounds at most, then hands it to you.',
    canTouch: ['station spec.json files'], default: best('high') },
  { id: 'partEditor', group: 'scene', name: 'Part editor', icon: 'pencil-ruler', llm: true, autonomy: 'one step', status: 'ready',
    job: 'Changes one part of a built line from a sentence in chat, as a patch you see before it lands.',
    canTouch: ['station spec.json files'], default: best('medium') },

  { id: 'orchestrator', group: 'running', name: 'Orchestrator', icon: 'workflow', llm: false, autonomy: 'works in a loop', status: 'ready',
    job: 'A state machine that moves the work: clarify, spec, approve, plan and build, checks, fix, and back.', canTouch: ['the job state'],
    default: null, note: 'LangGraph: coming soon (the nodes already carry its names).' },
]);

export function checkCrew(crew = CREW) {
  const parsed = z.array(memberSchema).parse(crew);
  const ids = new Set();
  for (const m of parsed) {
    if (ids.has(m.id)) throw new Error(`crew id "${m.id}" is used twice`);
    ids.add(m.id);
  }
  return parsed;
}

export const memberOf = (id) => CREW.find((m) => m.id === id) ?? null;

/** The orchestrator's flow, as the page's flow strip shows it (LangGraph node names). */
export const FLOW = Object.freeze([
  { node: 'clarify', label: 'Clarify', by: 'clarifier' },
  { node: 'spec', label: 'Spec', by: 'specWriter' },
  { node: 'approve', label: 'You approve', by: null, gate: true },
  { node: 'build', label: 'Plan & build', by: 'builder' },
  { node: 'checks', label: 'Checks', by: 'checks' },
  { node: 'fix', label: 'Fix', by: 'fixer', loopsTo: 'checks' },
]);
