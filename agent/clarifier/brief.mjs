/*
 * The clarifier's brief (D33, D40): what one conversation settles about a whole line.
 *
 *   {
 *     station:   a short working title for the line ("Pizza line"; for a line of one, the station's
 *                name). Kept under this name because the pipeline and the page read it.
 *     stations:  [{ id, code, name }]  the line's stations in flow order (empty until known)
 *     topics:    [{ id, station, source, value }]
 *                  every line topic once, with station ''         (LINE_CHECKLIST)
 *                  every station topic once per listed station,
 *                  with station = that station's id                (STATION_CHECKLIST)
 *     conflicts: [{ text, topics: [{ topic, station }], resolved, resolution }]
 *     notes:     [text]
 *   }
 *
 * Before D40 a brief covered one station: 17 topics with no `station`, and no `stations` list.
 * That shape is still what the spec writer reads, so this file converts both ways:
 *
 *   stationBrief(brief, stationId)   one station of a line brief → a 17-topic station brief
 *   lineBriefFromStation(brief)      a station brief → a line brief of one station (old records)
 *   upgradeBrief(brief)              any brief → a line brief (unchanged when it already is one)
 *   upgradeTurn(turn)                a recorded clarifier turn with an old brief → the new shape
 *   topicKey(topic, station)         'layout' for a line topic, 'st2/cycleTime' for a station's
 */
import { CHECKLIST, FROM_LINE, LINE_CHECKLIST, LINE_TOPIC_IDS, STATION_TOPIC_IDS } from './checklist.mjs';

/** The key a topic is known by in checks and state: its id, prefixed with its station's id. */
export const topicKey = (topic, station = '') => (station ? `${station}/${topic}` : topic);

/** Is this a line brief (D40), rather than a single-station brief from before? */
export const isLineBrief = (brief) => Array.isArray(brief?.stations);

/** A topic of a line brief, or undefined. */
export function findTopic(brief, id, station = '') {
  return (brief?.topics ?? []).find((topic) => topic.id === id && (topic.station ?? '') === station);
}

const settled = (topic) => (topic && topic.source !== 'open' ? topic.value : '');

/**
 * One station of a line brief, as the 17-topic station brief the spec writer reads (CHECKLIST
 * order). The station's own topics are copied; the topics a line settles once are filled from it:
 *   product      the line's product, with its stages and the station's place
 *   looks        the line's colours and materials
 *   neighbours   the stations before and after it, the belts between them and the layout
 * Their source is the line topic's (neighbours: the station list's, which the user gives).
 */
export function stationBrief(brief, stationId) {
  const line = upgradeBrief(brief);
  const index = line.stations.findIndex((station) => station.id === stationId);
  if (index < 0) throw new Error(`the brief has no station '${stationId}'`);
  const station = line.stations[index];
  const label = (entry) => `${entry.code} ${entry.name}`;
  const before = line.stations[index - 1];
  const after = line.stations[index + 1];
  const place = line.stations.length === 1
    ? 'A line of this one station.'
    : `Station ${index + 1} of ${line.stations.length} in the line "${line.station}".`;

  const lineTopic = (id) => findTopic(line, id);
  const fromLine = {
    product: {
      source: lineTopic('product')?.source ?? 'open',
      value: [settled(lineTopic('product')), settled(lineTopic('stages')) && `Stages along the line: ${settled(lineTopic('stages'))}`, place].filter(Boolean).join(' '),
    },
    looks: { source: lineTopic('looks')?.source ?? 'open', value: settled(lineTopic('looks')) },
    neighbours: {
      source: lineTopic('stations')?.source ?? 'open',
      value: [
        place,
        `Upstream: ${before ? label(before) : 'none (the first station)'}. Downstream: ${after ? label(after) : 'none (the last station)'}.`,
        settled(lineTopic('transfer')) && `Between stations: ${settled(lineTopic('transfer'))}`,
        settled(lineTopic('layout')) && `Layout: ${settled(lineTopic('layout'))}`,
      ].filter(Boolean).join(' '),
    },
  };
  const topics = CHECKLIST.map(({ id }) => {
    if (FROM_LINE.includes(id)) {
      const { source, value } = fromLine[id];
      return { id, source, value: source === 'open' ? '' : value };
    }
    const own = findTopic(line, id, station.id);
    return { id, source: own?.source ?? 'open', value: own?.value ?? '' };
  });
  return { station: label(station), topics, conflicts: [], notes: [...(line.notes ?? [])] };
}

/** Where an old (single-station) topic id goes in a line brief of one station 'st1'. */
function lineKeyOf(id) {
  if (id === 'neighbours') return { topic: 'transfer', station: '' };
  if (FROM_LINE.includes(id)) return { topic: id, station: '' };
  return { topic: id, station: 'st1' };
}

/**
 * A single-station brief (before D40) as a line brief of one station, 'st1'. The topics a line
 * settles once are taken from the station's (product, looks) or written as assumptions about a
 * line of one (stages, layout, floor, belts, run size); the station list is the station itself,
 * which the user described. Used for clarifier records made before D40 (the mock set, saved builds).
 */
export function lineBriefFromStation(brief) {
  const old = new Map((brief?.topics ?? []).map((topic) => [topic.id, topic]));
  const title = brief?.station ?? 'Station';
  const copied = (id) => ({ source: old.get(id)?.source ?? 'open', value: old.get(id)?.value ?? '' });
  const assumed = (value) => ({ source: 'assumed', value });
  const lineValues = {
    stations: { source: 'user', value: `One station: ${title}.` },
    product: copied('product'),
    stages: assumed('Two stages: as the product arrives at the station, and as it leaves.'),
    looks: copied('looks'),
    layout: assumed('Straight: a line of one station.'),
    floor: assumed("The station's own floor space; no separate limit for the line."),
    transfer: assumed('No belts between stations: one station on its own, fed and emptied by its own conveyor.'),
    runSize: assumed('8 units per run.'),
  };
  const topics = [
    ...LINE_TOPIC_IDS.map((id) => ({ id, station: '', ...lineValues[id] })),
    ...STATION_TOPIC_IDS.map((id) => ({ id, station: 'st1', ...copied(id) })),
  ];
  const conflicts = (brief?.conflicts ?? []).map((conflict) => ({
    ...conflict,
    topics: (conflict.topics ?? []).map((topic) => (typeof topic === 'string' ? lineKeyOf(topic) : topic)),
  }));
  return { station: title, stations: [{ id: 'st1', code: 'ST1', name: title }], topics, conflicts, notes: [...(brief?.notes ?? [])] };
}

/** Any brief as a line brief: a line brief is returned as it is. */
export function upgradeBrief(brief) {
  if (!brief || isLineBrief(brief)) return brief;
  return lineBriefFromStation(brief);
}

/** A recorded turn whose brief is from before D40, with its brief and questions in the new shape. */
export function upgradeTurn(turn) {
  if (!turn || isLineBrief(turn.brief)) return turn;
  return {
    ...turn,
    questions: (turn.questions ?? []).map((question) => ({ ...question, ...lineKeyOf(question.topic) })),
    brief: lineBriefFromStation(turn.brief),
  };
}

/** The titles of every topic, by id, for the page. */
export const TOPIC_TITLES = Object.freeze(Object.fromEntries([...LINE_CHECKLIST, ...CHECKLIST].map((topic) => [topic.id, topic.title])));
