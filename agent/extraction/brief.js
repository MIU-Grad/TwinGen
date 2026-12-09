// The line brief: what the Spec extraction crew writes and you approve. It is the request the Builder
// works from (line, product, rate, process steps and the station plan); the stations it builds land in
// spec.json files, and the approved brief is kept beside them as brief.json. Validated with zod.
//
// The knowledge below is plain data about what the library can show: the products, the conveyors, and
// sensible defaults per product. The Clarifier's defaults and the Spec writer's plan come from it.
import { readFileSync } from 'node:fs';
import { z } from 'zod';

// Catalog names live in library.json, so this code stays generic.
const LIBRARY = JSON.parse(readFileSync(new URL('./library.json', import.meta.url), 'utf8'));

export const BRIEF_FORMAT = 'twingen-line-brief';

/** Products the line can carry: catalog products and the parametric shapes. */
export const PRODUCTS = Object.freeze({
  bottle: { label: 'Bottles', kind: 'parametric', type: 'parametric', params: { shape: 'bottle', length: 0.08, width: 0.08, height: 0.25, finish: 'glass' }, words: ['bottle', 'bottles', 'juice', 'water', 'wine', 'beer', 'soda', 'sauce'] },
  can: { label: 'Cans', kind: 'parametric', type: 'parametric', params: { shape: 'cylinder', length: 0.066, width: 0.066, height: 0.122, finish: 'metal' }, words: ['can', 'cans', 'tin', 'tins', 'beverage can'] },
  jerryCan: { label: 'Jerry cans', kind: 'catalog', type: 'jerryCan', params: { height: 0.33 }, words: ['jerry can', 'jerrycan', 'jerry cans', 'lubricant', 'oil', 'chemical', 'canister'] },
  printer: { label: '3D printers', kind: 'catalog', type: 'printer', params: {}, words: ['printer', 'printers', '3d printer'] },
  carton: { label: 'Shipping cartons', kind: 'catalog', type: 'carton', params: {}, words: ['carton', 'cartons', 'case', 'cases', 'shipping box', 'parcel'] },
  box: { label: 'Boxes', kind: 'parametric', type: 'parametric', params: { shape: 'box', length: 0.2, width: 0.15, height: 0.1, finish: 'cardboard' }, words: ['box', 'boxes', 'package', 'packages', 'pack'] },
  tray: { label: 'Trays', kind: 'parametric', type: 'parametric', params: { shape: 'tray', length: 0.3, width: 0.2, height: 0.05, finish: 'plastic' }, words: ['tray', 'trays', 'meal', 'punnet'] },
});

// The usual transport for a product is the conveyor in library.json that lists it.
const transportFor = (product) => Object.keys(LIBRARY.transports).find((k) => LIBRARY.transports[k].products.includes(product));
const withTransport = (defaults) => Object.fromEntries(Object.entries(defaults).map(([k, d]) => [k, { ...d, transport: transportFor(k) }]));

/** What each product usually goes through, its usual rate and transport. */
export const PRODUCT_DEFAULTS = Object.freeze(withTransport({
  bottle: { steps: ['Fill', 'Cap', 'Label', 'Inspect', 'Pack'], perHour: 1200 },
  can: { steps: ['Fill', 'Seal', 'Label', 'Inspect', 'Pack'], perHour: 1800 },
  jerryCan: { steps: ['Fill', 'Cap', 'Inspect', 'Pack', 'Palletize'], perHour: 240 },
  printer: { steps: ['Assemble', 'Screw', 'Wire', 'Test', 'Label'], perHour: 20 },
  carton: { steps: ['Erect', 'Pack', 'Close', 'Label', 'Palletize'], perHour: 120 },
  box: { steps: ['Pack', 'Close', 'Label', 'Inspect'], perHour: 600 },
  tray: { steps: ['Fill', 'Seal', 'Label', 'Inspect'], perHour: 900 },
}));

export const TRANSPORTS = Object.freeze(LIBRARY.transports);

/**
 * Operations the library can show, by verb: how long one usually takes (s per unit) and the catalog
 * types a Builder would likely pick. Hints only: the Builder decides.
 */
export const OPERATIONS = Object.freeze({
  fill: { name: 'Fill', seconds: 6, machines: LIBRARY.machines.fill ?? [], does: 'Fills each unit through a nozzle lowered into it', words: ['fill', 'filling', 'filled', 'dose', 'dosing', 'pour'] },
  cap: { name: 'Cap', seconds: 4, machines: LIBRARY.machines.cap ?? [], does: 'Screws a cap onto each filled unit', words: ['cap', 'capping', 'capped', 'cork', 'lid'] },
  seal: { name: 'Seal', seconds: 3, machines: LIBRARY.machines.seal ?? [], does: 'Presses a seal onto each unit', words: ['seal', 'sealing', 'sealed', 'seam'] },
  label: { name: 'Label', seconds: 3, machines: LIBRARY.machines.label ?? [], does: 'Applies a label to each unit', words: ['label', 'labelling', 'labeling', 'labelled', 'labeled', 'tag'] },
  inspect: { name: 'Inspect', seconds: 2, machines: LIBRARY.machines.inspect ?? [], does: 'Checks each unit with a camera and pushes rejects aside', words: ['inspect', 'inspection', 'check', 'checks', 'vision', 'quality', 'qc', 'reject', 'rejects'] },
  pack: { name: 'Pack', seconds: 8, machines: LIBRARY.machines.pack ?? [], does: 'Packs units into cases', words: ['pack', 'packing', 'packed', 'case packing', 'boxing', 'boxed'] },
  palletize: { name: 'Palletize', seconds: 12, machines: LIBRARY.machines.palletize ?? [], does: 'Stacks cases onto a pallet', words: ['palletize', 'palletise', 'palletized', 'palletised', 'palletizing', 'palletising', 'pallet', 'pallets', 'stack'] },
  assemble: { name: 'Assemble', seconds: 60, machines: LIBRARY.machines.assemble ?? [], does: 'Places parts onto the product on its carrier', words: ['assemble', 'assembled', 'assembly', 'assembling', 'mount', 'mounting', 'insert'] },
  screw: { name: 'Screw', seconds: 30, machines: LIBRARY.machines.screw ?? [], does: 'Drives the screws that hold the parts', words: ['screw', 'screwed', 'screwing', 'fasten', 'bolt'] },
  wire: { name: 'Wire', seconds: 45, machines: LIBRARY.machines.wire ?? [], does: 'Connects the cable harness', words: ['wire', 'wired', 'wiring', 'cable', 'harness'] },
  test: { name: 'Test', seconds: 40, machines: LIBRARY.machines.test ?? [], does: 'Runs a functional test on each product', words: ['test', 'testing', 'tested'] },
  erect: { name: 'Erect', seconds: 6, machines: LIBRARY.machines.erect ?? [], does: 'Folds flat blanks into open cases', words: ['erect', 'erecting', 'fold', 'folding'] },
  close: { name: 'Close', seconds: 5, machines: LIBRARY.machines.close ?? [], does: 'Closes and tapes each case', words: ['close', 'closing', 'tape', 'taping'] },
  mark: { name: 'Mark', seconds: 4, machines: LIBRARY.machines.mark ?? [], does: 'Laser-marks each unit', words: ['mark', 'marking', 'engrave', 'laser'] },
  wrap: { name: 'Wrap', seconds: 20, machines: LIBRARY.machines.wrap ?? [], does: 'Wraps the load in film', words: ['wrap', 'wrapping', 'shrink'] },
});

export const operationOf = (name) => {
  const n = String(name).toLowerCase().trim();
  return Object.entries(OPERATIONS).find(([id, o]) => id === n || o.name.toLowerCase() === n || o.words.includes(n))?.[0] ?? null;
};

const step = z.object({ name: z.string().min(1).max(40), does: z.string().min(1).max(200) }).strict();
const station = z.object({
  id: z.string().regex(/^[a-z][a-zA-Z0-9]*$/),
  code: z.string().regex(/^ST\d+$/),
  title: z.string().min(1).max(60),
  does: z.string().min(1).max(200),
  covers: z.array(z.string()).min(1),
  steps: z.array(z.string()).min(1),
  seconds: z.number().positive(),
  machines: z.array(z.string()),
}).strict();

export const briefSchema = z.object({
  format: z.literal(BRIEF_FORMAT),
  formatVersion: z.literal(1),
  status: z.enum(['draft', 'approved']),
  line: z.object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
    title: z.string().min(1).max(80),
    runSize: z.number().int().min(1).max(60),
    transport: z.enum(Object.keys(TRANSPORTS)),
    beltHeight: z.number().min(0.5).max(1.3),
    maxLength: z.number().positive().max(400).nullable(),
  }).strict(),
  product: z.object({
    key: z.enum(Object.keys(PRODUCTS)),
    kind: z.enum(['catalog', 'parametric']),
    type: z.string(),
    params: z.record(z.string(), z.union([z.number(), z.string()])),
  }).strict(),
  targetPerHour: z.number().positive().max(100000),
  shiftHours: z.number().positive().max(24),
  steps: z.array(step).min(1).max(12),
  quality: z.object({ inspect: z.boolean() }).strict(),
  stations: z.array(station),
  notes: z.array(z.string().max(300)),
}).strict();

export const slug = (text) => String(text).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 56) || 'new-line';
export const camel = (text) => {
  const words = String(text).replace(/[^A-Za-z0-9 ]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  const id = words.map((w, i) => (i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join('');
  return /^[a-z]/.test(id) ? id : `s${id}`;
};

/** An empty draft: every field present, filled in by facts, answers and guesses. */
export function emptyBrief() {
  return {
    format: BRIEF_FORMAT,
    formatVersion: 1,
    status: 'draft',
    line: { id: null, title: null, runSize: null, transport: null, beltHeight: null, maxLength: undefined },
    product: { key: null, kind: null, type: null, params: {} },
    targetPerHour: null,
    shiftHours: null,
    steps: null,
    quality: { inspect: null },
    stations: [],
    notes: [],
  };
}

export function productBrief(key, params = {}) {
  const p = PRODUCTS[key];
  return { key, kind: p.kind, type: p.type, params: { ...p.params, ...params } };
}

export function stepsBrief(names) {
  return names.map((name) => {
    const op = operationOf(name);
    return { name: op ? OPERATIONS[op].name : name[0].toUpperCase() + name.slice(1), does: op ? OPERATIONS[op].does : `${name[0].toUpperCase()}${name.slice(1)} each unit` };
  });
}
