// TwinGen's logo, drawn for the top bar: the two arms (the solid machine on the left, its
// wireframe twin on the right), the dotted arc between them and "Twin Gen" in the middle, as one
// inline SVG so it stays sharp at any size and can move: a signal runs along the arc from the
// machine to its twin, faster while the crew works (body.ag-is-working).
const NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}, ...children) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

const ARC = 'M815 515 Q1195 270 1578 507';

export function emblem() {
  const solid = el('g', { class: 'ag-emblem-solid' },
    el('path', { d: 'M686 1008 v50 a116 28 0 0 0 232 0 v-50 z' }),
    el('ellipse', { cx: 802, cy: 1008, rx: 116, ry: 30, class: 'is-top' }),
    el('path', { d: 'M724 550 L754 922 L846 914 L815 540 Z' }),
    el('circle', { cx: 802, cy: 959, r: 62 }),
    el('circle', { cx: 802, cy: 959, r: 19, class: 'is-hole' }),
    el('path', { d: 'M806 522 L915 598 L930 640 L885 668 L818 622 Z' }),
    el('circle', { cx: 769, cy: 545, r: 46 }),
    el('circle', { cx: 769, cy: 545, r: 19, class: 'is-hole' }),
    el('circle', { cx: 905, cy: 635, r: 33 }),
    el('polyline', { points: '912,600 957,553 996,575', class: 'is-finger' }),
    el('polyline', { points: '912,668 957,716 996,693', class: 'is-finger' }));
  const wire = el('g', { class: 'ag-emblem-wire' },
    el('path', { d: 'M1478 1008 v48 a119 28 0 0 0 238 0 v-48' }),
    el('ellipse', { cx: 1597, cy: 1008, rx: 119, ry: 30 }),
    el('path', { d: 'M1540 1034 v48 M1598 1038 v48 M1656 1034 v48' }),
    el('circle', { cx: 1598, cy: 958, r: 62 }),
    el('path', { d: 'M1552 955 L1588 522 M1643 962 L1677 548 M1573 748 L1655 754 M1558 940 L1668 575' }),
    el('circle', { cx: 1631, cy: 545, r: 46 }),
    el('polyline', { points: '1612,518 1478,603 1520,665 1655,575' }),
    el('path', { d: 'M1484 605 L1650 575' }),
    el('polyline', { points: '1490,622 1441,560 1407,577' }),
    el('polyline', { points: '1490,648 1441,710 1407,693' }),
    el('g', { class: 'is-dots' },
      el('circle', { cx: 1598, cy: 958, r: 15 }), el('circle', { cx: 1631, cy: 545, r: 15 }), el('circle', { cx: 1498, cy: 635, r: 16 }),
      el('circle', { cx: 1407, cy: 577, r: 12 }), el('circle', { cx: 1407, cy: 693, r: 12 })));
  const signal = el('circle', { r: 20, class: 'ag-emblem-signal' },
    el('animateMotion', { dur: '3.2s', repeatCount: 'indefinite', path: ARC, keyPoints: '0;1', keyTimes: '0;1', calcMode: 'spline', keySplines: '0.45 0 0.55 1' }));
  const words = el('g', { class: 'ag-emblem-words' },
    el('text', { x: 1197, y: 618, textLength: 372, lengthAdjust: 'spacingAndGlyphs', class: 'is-twin' }, 'Twin'),
    el('text', { x: 1200, y: 776, textLength: 316, lengthAdjust: 'spacingAndGlyphs', class: 'is-gen' }, 'Gen'));
  return el('svg', { viewBox: '650 370 1100 730', class: 'ag-emblem', role: 'img', 'aria-label': 'TwinGen' },
    el('path', { d: ARC, class: 'ag-emblem-arc' }),
    el('line', { x1: 650, y1: 1091, x2: 1750, y2: 1091, class: 'ag-emblem-ground' }),
    solid, wire, words, signal);
}
