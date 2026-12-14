/*
 * The clarifier's checklist (D16, D33): what must be settled before the spec writer can write a
 * station spec. Built from the spec format (src/spec/station-spec.schema.json): every required
 * section of a spec has at least one topic, and every topic names the spec fields it fills
 * (`fills`, JSON Pointers into a spec; a test checks they exist in the schema).
 *
 * The checklist is fixed, so every conversation covers the same ground. Plain code
 * (checkTurn.mjs) checks it after every turn; the model only decides how to ask, and which
 * topics it may settle itself as written assumptions.
 *
 *   ask: 'always'     the station can't be built without the user's answer; never assumed.
 *   ask: 'ifUnclear'  changes the build a lot; ask unless the user's words settle it.
 *   ask: 'rarely'     a sensible default is usually right; assume it and write it down.
 */

export const CHECKLIST = [
  {
    id: 'purpose',
    section: 'meta',
    title: 'What the station does',
    need: 'What the station is for, in one sentence, and its name (a short code such as ST7 is optional).',
    ask: 'always',
    fills: ['/meta/name', '/meta/summary', '/meta/code'],
  },
  {
    id: 'product',
    section: 'products',
    title: 'The product',
    need: 'What moves through the station: what it is, its rough overall size, and how it arrives and leaves (on a pallet or fixture, in a tote, loose on a belt; or made here).',
    ask: 'always',
    fills: ['/products/0/name', '/products/0/description', '/products/0/size', '/products/0/arrives', '/products/0/leaves', '/products/0/carrier', '/products/0/madeHere'],
  },
  {
    id: 'parts',
    section: 'products',
    title: 'Parts handled here',
    need: 'Which parts (or materials) the station adds, removes or works on, how many of each per unit, and their rough sizes.',
    ask: 'ifUnclear',
    fills: ['/products/0/parts', '/products/0/parts/0/size', '/products/0/parts/0/handledHere', '/products/0/parts/0/screws'],
  },
  {
    id: 'supply',
    section: 'products',
    title: 'Where parts wait',
    need: 'How the parts are presented to the station: trays or a kit that travels with the product, bowl feeders, racks, magazines, a separate conveyor.',
    ask: 'rarely',
    fills: ['/products/0/containers', '/products/0/parts/0/start'],
  },
  {
    id: 'looks',
    section: 'products',
    title: 'Colours and materials',
    need: 'What the product and its parts look like: colours, materials, finishes. Anything that would make the station look wrong if guessed.',
    ask: 'rarely',
    fills: ['/products/0/parts/0/looks'],
  },
  {
    id: 'operations',
    section: 'process',
    title: 'Operations, in order',
    need: 'What happens to one unit, step by step: e.g. arrive, locate, pick and place each part, drive screws, inspect, release.',
    ask: 'always',
    fills: ['/process/summary', '/process/steps'],
  },
  {
    id: 'handling',
    section: 'equipment',
    title: 'What does the work',
    need: 'Which machines do the operations: a SCARA, an overhead gantry, a six-axis arm, a dedicated machine written for the station, or a person. How many.',
    ask: 'ifUnclear',
    fills: ['/equipment', '/equipment/0/kind', '/equipment/0/workspace'],
  },
  {
    id: 'tooling',
    section: 'equipment',
    title: 'Tools',
    need: 'The tools on the machines: gripper, vacuum cup, screwdriver, camera, dispenser, label applicator…',
    ask: 'rarely',
    fills: ['/equipment/0/tools'],
  },
  {
    id: 'transport',
    section: 'equipment',
    title: 'How the product moves in and out',
    need: 'Pallet conveyor, belt conveyor, lift, manual hand-over; which side it enters and leaves.',
    ask: 'rarely',
    fills: ['/layout/ports', '/process/recipes'],
  },
  {
    id: 'controls',
    section: 'states',
    title: 'Panel, lights and signs',
    need: 'The control panel, stack light, station sign and any monitor; what the panel and sidebar show (state, current step, counters).',
    ask: 'rarely',
    fills: ['/states/list', '/states/status', '/states/panel', '/states/sidebar', '/states/stackLight'],
  },
  {
    id: 'space',
    section: 'layout',
    title: 'Floor space',
    need: 'The floor area the station must fit in (width × depth in metres, or a shape), any height limit, and which side the operator works from.',
    ask: 'ifUnclear',
    fills: ['/layout/footprint', '/layout/maxHeight', '/layout/operatorSide', '/layout/workPosition'],
  },
  {
    id: 'cycleTime',
    section: 'kpis',
    title: 'Speed',
    need: 'The target time per unit in seconds, or units per hour.',
    ask: 'ifUnclear',
    fills: ['/kpis', '/process/steps/0/duration'],
  },
  {
    id: 'outcomes',
    section: 'process',
    title: 'Different paths',
    need: 'Whether every unit takes the same path, or some differ (pass / reject, every n-th unit does something extra, product variants).',
    ask: 'rarely',
    fills: ['/process/outcomes', '/process/steps/0/onlyFor'],
  },
  {
    id: 'neighbours',
    section: 'connections',
    title: 'Neighbours',
    need: 'Whether the station stands alone or sits in a line: what is upstream and downstream, and what it does when run alone.',
    ask: 'rarely',
    fills: ['/connections/upstream', '/connections/downstream', '/connections/interface', '/connections/handshake', '/connections/standAlone'],
  },
  {
    id: 'kpis',
    section: 'kpis',
    title: 'What it is judged by',
    need: 'The numbers that matter besides speed: output per hour, utilisation, first-pass yield, counts.',
    ask: 'rarely',
    fills: ['/kpis/0/name', '/kpis/0/target'],
  },
  {
    id: 'mustShow',
    section: 'acceptance',
    title: 'What must be right',
    need: 'Anything that must clearly be true or visible when the station is done (e.g. every screw driven, the label readable, the robot never crosses the operator side).',
    ask: 'rarely',
    fills: ['/acceptance'],
  },
  {
    id: 'variation',
    section: 'simulation',
    title: 'Variation, breakdowns, scrap',
    need: 'For the analysis (SimPy): how much the step times vary, how often the station stops and for how long, how many units are scrapped, shared resources such as one operator.',
    ask: 'rarely',
    fills: ['/simulation/resources', '/simulation/phases', '/simulation/breakdowns', '/simulation/scrapRate'],
  },
];

export const TOPIC_IDS = CHECKLIST.map((topic) => topic.id);

/** Where a topic's answer came from. Only `open` is unsettled. */
export const SOURCES = ['user', 'accepted', 'assumed', 'open'];

/** Total questions a whole conversation may ask (D16: 5–10 at most). */
export const MAX_QUESTIONS = 10;
/** Questions in one reply. */
export const MAX_QUESTIONS_PER_TURN = 5;

/** The checklist as the clarifier's prompt shows it. */
export function checklistText() {
  const label = { always: 'always ask (never assume)', ifUnclear: 'ask if the user’s words don’t settle it', rarely: 'usually assume and write it down' };
  return CHECKLIST.map((topic) => `- \`${topic.id}\` · ${topic.title} (${label[topic.ask]}): ${topic.need}`).join('\n');
}
