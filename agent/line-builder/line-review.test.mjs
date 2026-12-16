import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { lineMoments, lineReviewDocument, stationContactCriterion, writeStationReview, writeWholeLineReview } from './line-review.mjs';

// What the visual reviewer judges in a line (step 1.6): a station's contact criterion, added only
// when its spec has none, and the whole line's review document, with few screenshots.

const reviewer = (id, text, times, views) => ({ id, text, checkedBy: 'reviewer', times, views });
const station = (acceptance) => ({ products: [{ id: 'ToyCar', name: 'Wooden toy car' }], acceptance: [{ id: 'AC-code', checkedBy: 'code', text: 'x' }, ...acceptance] });

const lineSpec = {
  meta: { id: 'toy-car-line', name: 'Wooden toy car line', revision: 1, summary: 'Toy cars.' },
  product: { id: 'ToyCar', stages: [{ stage: 'body' }, { stage: 'drilled' }, { stage: 'axled' }, { stage: 'checked' }] },
  stations: [{ id: 'drill', code: 'ST1' }, { id: 'axle', code: 'ST2' }, { id: 'check', code: 'ST3' }],
  layout: { template: 'straight' },
  belt: { height: 0.9 },
  runSize: 20,
};
const data = {
  line: 'toy-car-line-sonnet',
  template: 'straight',
  expectedRunSeconds: 630,
  stations: [{ code: 'ST1', cycleSeconds: 12 }, { code: 'ST2', cycleSeconds: 10 }, { code: 'ST3', cycleSeconds: 15 }],
  belts: [{ travelSeconds: 37.3 }, { travelSeconds: 35.8 }],
};
const checker = station([reviewer('AC-look', 'The camera.', [7, 28], ['focus:ToyCar', 'iso'])]);
checker.equipment = [{ id: 'RejectBin', name: 'reject bin' }];
const stationSpecs = { drill: station([]), axle: station([]), check: checker };

describe('a station\'s contact criterion', () => {
  it('is left out when the spec already judges parts passing through each other', () => {
    expect(stationContactCriterion(station([reviewer('AC-no-clipping', 'No part clips through another.', [4], ['front'])]))).toBeNull();
  });

  it('looks at the product close up at two moments: its first and last close-ups', () => {
    const spec = station([reviewer('AC-a', 'The holes.', [8.7, 9.5], ['focus:ToyCar', 'front']), reviewer('AC-b', 'The clamp.', [5], ['iso'])]);
    expect(stationContactCriterion(spec)).toMatchObject({ id: 'AC-contact', checkedBy: 'reviewer', times: [8.7, 9.5], views: ['focus:ToyCar'] });
  });

  it('with one close-up, adds the station\'s moment farthest from it', () => {
    const spec = station([reviewer('AC-a', 'The holes.', [8.7], ['focus:ToyCar']), reviewer('AC-b', 'The clamp.', [5, 7.2], ['iso'])]);
    expect(stationContactCriterion(spec).times).toEqual([5, 8.7]);
  });

  it('is written to line/review/<code>.json, or not at all', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'twingen-review-'));
    try {
      const file = writeStationReview(root, 'ST1', station([reviewer('AC-a', 'The holes.', [8.7], ['focus:ToyCar'])]), root);
      expect(file).toBe(path.join('line', 'review', 'st1.json'));
      expect(JSON.parse(readFileSync(path.join(root, file), 'utf8')).acceptance[0].id).toBe('AC-contact');
      expect(writeStationReview(root, 'ST2', station([reviewer('AC-x', 'Nothing clips.', [1], ['front'])]), root)).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('the whole line\'s review document', () => {
  it('times each belt from the first product\'s way along the line', () => {
    const { belts, busy } = lineMoments(data);
    expect(belts).toEqual([
      expect.objectContaining({ name: 'Belt 1→2', from: 'ST1', to: 'ST2', middle: 30.7, arrives: 50.3 }),
      expect.objectContaining({ name: 'Belt 2→3', from: 'ST2', to: 'ST3', middle: 77.2, arrives: 96.1 }),
    ]);
    expect(busy).toBe(283.5);
  });

  it('judges the layout, the flow, each belt\'s hand-overs, contact and rejects, in at most 12 pictures', () => {
    const document = lineReviewDocument(lineSpec, data, stationSpecs);
    expect(document.meta).toMatchObject({ id: 'toy-car-line-sonnet', code: 'Line', name: 'Wooden toy car line' });
    expect(document.reviewNote).toMatch(/whole production line/);
    expect(document.acceptance.map((entry) => entry.id)).toEqual(['LINE-layout', 'LINE-flow', 'LINE-belt-1', 'LINE-belt-2', 'LINE-contact', 'LINE-rejects']);
    expect(document.acceptance.every((entry) => entry.checkedBy === 'reviewer')).toBe(true);
    expect(document.acceptance.find((entry) => entry.id === 'LINE-belt-2').views).toEqual(['focus:Belt 2→3']);
    expect(document.acceptance.find((entry) => entry.id === 'LINE-contact').text).toMatch(/passes through/);
    const pictures = new Set(document.acceptance.flatMap((entry) => entry.times.flatMap((t) => entry.views.slice(0, 2).map((view) => `${t}|${view}`))));
    expect(pictures.size).toBeLessThanOrEqual(12);
  });

  it('has no reject criterion for a line without a bin', () => {
    const document = lineReviewDocument(lineSpec, data, { drill: station([]) });
    expect(document.acceptance.map((entry) => entry.id)).not.toContain('LINE-rejects');
  });

  it('is written to line/review/line.json', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'twingen-review-'));
    try {
      const file = writeWholeLineReview(root, { lineSpec, data, stationSpecs, repo: root });
      expect(JSON.parse(readFileSync(path.join(root, file), 'utf8')).meta.code).toBe('Line');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
