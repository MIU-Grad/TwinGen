/*
 * A moment of a station running on its own, named the way people name it: "halfway through
 * 'Gripping Axle assembly 1'". Used without a browser (check-replace.mjs) and in one (view/).
 *
 *   const { runtime, read, at } = await openAt(open, { step, at, nth } | { time });
 *
 * `open()` gives a freshly built station { runtime, read }: one is run to find the moment and
 * another to it, because a station that is reset half-way may leave something behind.
 * `at` is how far through the step, 0–1; `nth` which time the step comes (1 is the first).
 */
export const STEP = 1 / 30;
const LONGEST = 120; // seconds; a station goes through all its steps long before

function start({ runtime }) {
  runtime.setSpeed(1);
  runtime.start();
}

/** Every step with the time it began, until `LONGEST` or `done(steps)`. */
function stepsOf(station, done) {
  const steps = [];
  start(station);
  for (let now = 0; now < LONGEST && !done(steps); now += STEP) {
    const label = String(station.read().step ?? '');
    if (label !== steps.at(-1)?.label) steps.push({ label, from: now });
    station.runtime.update(STEP);
  }
  return steps;
}

function timeOf(steps, { step, at, nth }) {
  const wanted = step.trim().toLowerCase();
  // A step named in full wins over one that only contains the words.
  for (const fits of [(label) => label === wanted, (label) => label.includes(wanted)]) {
    const index = steps.map(({ label }, i) => (fits(label.toLowerCase()) ? i : -1)).filter((i) => i >= 0)[nth - 1];
    if (index !== undefined) {
      const { from } = steps[index];
      const until = steps[index + 1]?.from ?? from;
      return from + (until - from) * Math.min(Math.max(at, 0), 0.999);
    }
  }
  const seen = [...new Set(steps.map(({ label }) => label))];
  throw new Error(`There is no step "${step}"${nth > 1 ? ` number ${nth}` : ''}. The steps are: ${seen.slice(0, 40).join(' | ')}`);
}

export async function openAt(open, { step = null, at = 0.5, nth = 1, time = 0 }) {
  let goal = Math.min(Math.max(time ?? 0, 0), LONGEST);
  if (step) {
    const wanted = step.trim().toLowerCase();
    const found = (steps) => steps.slice(0, -1).filter(({ label }) => label.toLowerCase() === wanted).length >= nth;
    goal = timeOf(stepsOf(await open(), found), { step, at, nth });
  }
  const station = await open();
  start(station);
  let now = 0;
  for (; now < goal - STEP / 2; now += STEP) station.runtime.update(STEP);
  return { ...station, at: { time: Number(now.toFixed(2)), step: String(station.read().step ?? '') } };
}
