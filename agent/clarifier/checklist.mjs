/*
 * The clarifier's checklists (D16, D33, D40): what must be settled before the spec writer can
 * write a line of stations. A brief covers a whole line (one conversation per line, D40 decision
 * C), so there are two lists:
 *
 *   LINE_CHECKLIST   asked once per line: the stations in order, the product and its stages,
 *                    the layout, the floor, the belts between stations, the run size. Built from
 *                    the line spec format (src/spec/line-spec.schema.json); `fills` are JSON
 *                    Pointers into a line spec.
 *   CHECKLIST        asked per station: the station spec's topics (src/spec/station-spec.schema.json);
 *                    `fills` are JSON Pointers into a station spec. In a line brief every station
 *                    gets these topics except FROM_LINE ones (product, looks, neighbours), which
 *                    the line's topics settle for all its stations at once.
 *
 * A single station is a line of one. CHECKLIST stays the shape the spec writer reads: brief.mjs
 * turns one station of a line brief back into a 17-topic station brief (stationBrief).
 *
 * The checklists are fixed, so every conversation covers the same ground. Plain code (turn.mjs)
 * checks them after every turn; the model only decides how to ask, and which topics it may settle
 * itself as written assumptions.
 *
 *   ask: 'always'     can't be built without the user's answer; never assumed.
 *   ask: 'ifUnclear'  changes the build a lot; ask unless the user's words settle it.
 *   ask: 'rarely'     a sensible default is usually right; assume it and write it down.
 */

/** Topics settled once for the whole line (D40). `fills` point into a line spec. */
export const LINE_CHECKLIST = [
  {
    id: 'stations',
    section: 'stations',
    title: 'The stations, in order',
    need: 'Every station of the line in flow order, each with a short name, what it does to the product, and a short code (ST1, ST2… unless the user has their own). Every station the user names is its own station: never merge two into one, never drop one.',
    ask: 'always',
    fills: ['/stations', '/stations/0/name', '/stations/0/code', '/stations/0/does'],
  },
  {
    id: 'product',
    section: 'product',
    title: 'The product',
    need: 'What moves down the line: what it is, its rough overall size when finished, and how it travels between stations (loose on the belt, or on a pallet or fixture).',
    ask: 'always',
    fills: ['/product/name', '/product/description', '/product/size', '/product/carrier'],
  },
  {
    id: 'stages',
    section: 'product',
    title: 'The product after each station',
    need: 'What the product is like before the first station and after each one (its stages, in order): each station takes the stage the one before it gives.',
    ask: 'rarely',
    fills: ['/product/stages', '/stations/0/takes', '/stations/0/gives'],
  },
  {
    id: 'looks',
    section: 'product',
    title: 'Colours and materials',
    need: 'What the product and its parts look like: colours, materials, finishes. Anything that would make the line look wrong if guessed.',
    ask: 'rarely',
    fills: ['/product/looks'],
  },
  {
    id: 'layout',
    section: 'layout',
    title: 'Layout',
    need: 'How the stations stand on the floor: straight (one after another), an L (one corner) or a U (two corners, the line comes back), and after which station it turns. One station is always straight.',
    ask: 'ifUnclear',
    fills: ['/layout/template', '/layout/turnAfter', '/layout/aisle'],
  },
  {
    id: 'floor',
    section: 'layout',
    title: 'Floor space for the line',
    need: 'The floor area the whole line must fit in (length × depth in metres), or no limit.',
    ask: 'ifUnclear',
    fills: ['/layout/floor'],
  },
  {
    id: 'transfer',
    section: 'belt',
    title: 'Belts between stations',
    need: 'How products move from one station to the next: belt height, belt speed, and the gap (belt length) between stations, which is the buffer that holds products when the next station is busy. If the line joins stations outside it (e.g. it follows an existing ST6), which ones and on which side.',
    ask: 'rarely',
    fills: ['/belt', '/layout/gap', '/layout/radius'],
  },
  {
    id: 'runSize',
    section: 'runSize',
    title: 'Run size',
    need: 'How many units one run of the line makes (for the 3D run and the simulation).',
    ask: 'rarely',
    fills: ['/runSize'],
  },
];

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

/** The station spec's topics, in order: the shape of a station brief, which the spec writer reads. */
export const TOPIC_IDS = CHECKLIST.map((topic) => topic.id);

/** Station topics a line brief settles once for the whole line, instead of per station. */
export const FROM_LINE = Object.freeze(['product', 'looks', 'neighbours']);

/** The topics every station of a line brief has, in checklist order. */
export const STATION_CHECKLIST = CHECKLIST.filter((topic) => !FROM_LINE.includes(topic.id));
export const STATION_TOPIC_IDS = STATION_CHECKLIST.map((topic) => topic.id);
export const LINE_TOPIC_IDS = LINE_CHECKLIST.map((topic) => topic.id);

/** Every topic id a line brief can hold (line ones first). No id is both a line and a station topic. */
export const BRIEF_TOPIC_IDS = [...LINE_TOPIC_IDS, ...STATION_TOPIC_IDS];

/** Any topic of either list, by id: { id, title, ask, need, fills, section }. */
export const TOPIC_BY_ID = Object.freeze(Object.fromEntries([...LINE_CHECKLIST, ...CHECKLIST].map((topic) => [topic.id, topic])));

/** Where a topic's answer came from. Only `open` is unsettled. */
export const SOURCES = ['user', 'accepted', 'assumed', 'open'];

/** Questions a whole conversation may ask for a line of one station (D16: 5–10 at most). */
export const MAX_QUESTIONS = 10;
/** Extra questions allowed for each station after the first (D40: only the key ones per station). */
export const QUESTIONS_PER_EXTRA_STATION = 3;
/** Questions in one reply. */
export const MAX_QUESTIONS_PER_TURN = 5;

/** The question budget of a conversation about a line of `stationCount` stations. */
export function maxQuestions(stationCount) {
  return MAX_QUESTIONS + QUESTIONS_PER_EXTRA_STATION * Math.max(0, stationCount - 1);
}

const ASK_LABEL = { always: 'always ask (never assume)', ifUnclear: 'ask if the user’s words don’t settle it', rarely: 'usually assume and write it down' };
const listText = (topics) => topics.map((topic) => `- \`${topic.id}\` · ${topic.title} (${ASK_LABEL[topic.ask]}): ${topic.need}`).join('\n');

/** The line's topics as the clarifier's prompt shows them. */
export function lineChecklistText() {
  return listText(LINE_CHECKLIST);
}

/** Each station's topics as the clarifier's prompt shows them. */
export function checklistText() {
  return listText(STATION_CHECKLIST);
}
