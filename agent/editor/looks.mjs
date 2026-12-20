/*
 * A request about how a part looks, read by plain rules (the part editor on Mock, D52):
 *
 *   readLooks(request, size) → null when nothing in it is about looks, else
 *     { colour, colourName, shade, finish, scale: [x, y, z], hide, words }
 *
 * colour: 0xrrggbb (the one asked for: "red instead of green" and "from purple to pink" mean the
 * red and the pink); shade: lighter or darker, as a change of lightness; finish: metalness and
 * roughness; scale: factors along x, y and z (y is up); words: what changed, for the user.
 * `size`: the part's size in metres [x, y, z], for sizes given in centimetres.
 */

export const COLOURS = {
  'light blue': 0x7cc0ea, 'sky blue': 0x7cc0ea, 'dark blue': 0x1f3a7a, 'navy blue': 0x1c2a52, navy: 0x1c2a52, blue: 0x2f6fb0,
  'light green': 0x8fd18a, 'dark green': 0x1f5e33, green: 0x3a9d4f, lime: 0x9ccc3a, olive: 0x6b7a2e, teal: 0x1f9c95, turquoise: 0x2ec4b6, cyan: 0x2fc6d6,
  'dark red': 0x8a1f24, red: 0xd23c3c, maroon: 0x6e1f2a, crimson: 0xb81d3a, orange: 0xe0782a, amber: 0xf0a020, yellow: 0xf0c419, gold: 0xc9a23a,
  pink: 0xe86fa6, magenta: 0xc2378f, purple: 0x7d4bb3, violet: 0x8a63d2, lavender: 0xb7a3e0,
  brown: 0x7a5132, tan: 0xc8a878, beige: 0xd9c9a3, cream: 0xf1e8cf, wood: 0xa8774a, copper: 0xb8733e, bronze: 0x8c6a3f, brass: 0xb5a046,
  'dark grey': 0x3b3f45, 'dark gray': 0x3b3f45, 'light grey': 0xc4c8cd, 'light gray': 0xc4c8cd, grey: 0x8a8f96, gray: 0x8a8f96, silver: 0xc0c4c9, steel: 0x9aa1a8,
  black: 0x1d1f22, white: 0xf2f2ef, charcoal: 0x2b2d31,
};
const NAMES = Object.keys(COLOURS).sort((a, b) => b.length - a.length);
const COLOUR = new RegExp(`\\b(${NAMES.join('|')})\\b|#([0-9a-f]{6}|[0-9a-f]{3})\\b`, 'gi');
// A colour that was, not the one asked for: "from green", "instead of green", "not green", "green to".
const WAS_BEFORE = /\b(from|instead of|rather than|not|no longer|was|is now|currently)\s+(?:the\s+|a\s+|an\s+)?$/i;

const GROW = { bigger: [1, 1, 1], larger: [1, 1, 1], taller: [0, 1, 0], higher: [0, 1, 0], wider: [1, 0, 1], longer: [1, 0, 0], thicker: [1, 0, 1], deeper: [0, 0, 1] };
const SHRINK = { smaller: [1, 1, 1], shorter: [0, 1, 0], lower: [0, 1, 0], narrower: [1, 0, 1], thinner: [1, 0, 1], slimmer: [1, 0, 1] };
const AXES = { ...GROW, ...SHRINK };
const WORD = Object.keys(AXES).join('|');
const ADJECTIVE = { bigger: 'big', larger: 'large', taller: 'tall', higher: 'high', wider: 'wide', longer: 'long', thicker: 'thick', deeper: 'deep', smaller: 'small', shorter: 'short', lower: 'low', narrower: 'narrow', thinner: 'thin', slimmer: 'slim' };
const UNITS = { mm: 0.001, cm: 0.01, m: 1, millimetres: 0.001, millimeters: 0.001, centimetres: 0.01, centimeters: 0.01, metres: 1, meters: 1 };
const clamp = (value) => Math.min(4, Math.max(0.2, value));
const round = (value, digits = 3) => Number(value.toFixed(digits));

function colourIn(text) {
  const found = [...text.matchAll(COLOUR)].map((match) => ({
    at: match.index,
    name: match[1]?.toLowerCase() ?? `#${match[2]}`,
    value: match[1] ? COLOURS[match[1].toLowerCase()] : Number.parseInt(match[2].length === 3 ? [...match[2]].map((c) => c + c).join('') : match[2], 16),
    was: WAS_BEFORE.test(text.slice(Math.max(0, match.index - 24), match.index)) || /^\s+(to|into|→)\b/i.test(text.slice(match.index + match[0].length)),
  }));
  return found.find((one) => !one.was) ?? null;
}

/** The size asked for: factors along x, y, z, and the words for it. */
function scaleIn(text, size) {
  const scale = [1, 1, 1];
  const apply = (axes, factor) => axes.forEach((on, i) => { if (on) scale[i] = clamp(scale[i] * factor); });
  let words = null;
  const percent = text.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(?:%|percent)\\s*(${WORD})\\b`, 'i'));
  const length = text.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(mm|cm|m|millimet(?:re|er)s|centimet(?:re|er)s|met(?:re|er)s)\\s*(${WORD})\\b`, 'i'));
  const times = text.match(new RegExp(`\\b(twice|double|three times|triple|half)\\b(?:\\s+(?:as|the))?\\s*(?:(${Object.values(ADJECTIVE).join('|')})|size)?`, 'i'));
  const plain = text.match(new RegExp(`\\b(${WORD})\\b`, 'i'));
  if (percent) {
    const word = percent[2].toLowerCase();
    const share = Number(percent[1]) / 100;
    apply(AXES[word], SHRINK[word] ? 1 - share : 1 + share);
    words = `${percent[1]} % ${word}`;
  } else if (length && size) {
    const word = length[3].toLowerCase();
    const metres = Number(length[1]) * UNITS[length[2].toLowerCase()];
    AXES[word].forEach((on, i) => { if (on && size[i] > 0) scale[i] = clamp((size[i] + (SHRINK[word] ? -metres : metres)) / size[i]); });
    words = `${length[1]} ${length[2]} ${word}`;
  } else if (times) {
    const factor = { twice: 2, double: 2, 'three times': 3, triple: 3, half: 0.5 }[times[1].toLowerCase()];
    const adjective = times[2]?.toLowerCase();
    const word = adjective ? Object.keys(ADJECTIVE).find((key) => ADJECTIVE[key] === adjective && GROW[key]) ?? Object.keys(ADJECTIVE).find((key) => ADJECTIVE[key] === adjective) : 'bigger';
    apply(AXES[word], factor);
    words = `${times[1].toLowerCase() === 'half' ? 'half' : times[1].toLowerCase()} as ${adjective ?? 'big'}`;
  } else if (plain) {
    const word = plain[1].toLowerCase();
    const much = /\b(a (little|bit)|slightly|a touch)\b/i.test(text) ? 0.1 : /\b(much|a lot|way)\b/i.test(text) ? 0.5 : 0.25;
    apply(AXES[word], SHRINK[word] ? 1 - much : 1 + much);
    words = `${Math.round(much * 100)} % ${word}`;
  }
  return words ? { scale: scale.map((value) => round(value)), words } : null;
}

export function readLooks(request, size = null) {
  const text = String(request ?? '');
  const colour = colourIn(text);
  const shade = /\b(darker|deeper shade|dimmer)\b/i.test(text) ? -0.15 : /\b(lighter|brighter|paler)\b/i.test(text) ? 0.15 : null;
  const finish = /\b(shiny|shinier|glossy|polished|chrome|metallic|metal)\b/i.test(text) ? { metalness: 0.8, roughness: 0.22 }
    : /\b(matte|matt|dull|rough|flat finish)\b/i.test(text) ? { metalness: 0.02, roughness: 0.9 } : null;
  const size$ = scaleIn(text, size);
  const hide = /\b(hide|remove|take away|get rid of|invisible)\b/i.test(text);
  if (!colour && shade == null && !finish && !size$ && !hide) return null;
  const words = [
    colour && (colour.name.startsWith('#') ? `the colour ${colour.name}` : colour.name),
    shade != null && (shade < 0 ? 'darker' : 'lighter'),
    finish && (finish.metalness > 0.5 ? 'shiny' : 'matte'),
    size$?.words,
    hide && 'hidden',
  ].filter(Boolean);
  const last = words.pop();
  return {
    colour: colour?.value ?? null,
    colourName: colour?.name ?? null,
    shade,
    finish,
    scale: size$ && size$.scale.some((value) => value !== 1) ? size$.scale : null,
    hide,
    words: words.length ? `${words.join(', ')} and ${last}` : last,
  };
}

export { round as roundLooks };
