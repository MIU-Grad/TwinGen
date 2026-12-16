/*
 * What replacing a part may change in a station's spec (D46, section 28), by plain code. The new
 * part may do its work in its own way and its own time; what the station makes of a unit, in what
 * order, and what it was approved to achieve stay.
 *
 *   replaceFieldAllowed(pointer, spec, allowed)   may the patch touch this field? `allowed`: machine ids
 *   replaceSpecProblems(before, after)            what the changed spec no longer promises
 */
const OPEN = /^\/((process|states|simulation|kpis|assumptions|acceptance)(\/|$)|meta\/summary$)/;
const MACHINE = /^\/equipment\/(\d+)\/(?!id$|id\/)/;
const PART = /^\/products\/\d+\/parts\/\d+\/(start\/at|grasp)(\/|$)/;

export function replaceFieldAllowed(pointer, spec, allowed) {
  if (OPEN.test(pointer) || PART.test(pointer)) return true;
  const machine = pointer.match(MACHINE);
  return Boolean(machine) && allowed.includes(spec.equipment[Number(machine[1])]?.id);
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// A time may become another time, and a step another name; how strictly it is judged may not change.
const MAY_DIFFER = { unitInterval: ['target'], stateTime: ['target', 'states'], stepOrder: ['contains'] };
const strict = (check) => Object.fromEntries(Object.entries(check ?? {}).filter(([key]) => !MAY_DIFFER[check.kind]?.includes(key)));

export function replaceSpecProblems(before, after) {
  const problems = [];
  const toolIds = (spec) => spec.equipment.flatMap((item) => (item.tools ?? []).map((tool) => tool.id));
  const lost = toolIds(before).filter((id) => !toolIds(after).includes(id));
  if (lost.length) problems.push(`The spec lost the tool id ${lost.join(', ')}: an id stays when the thing behind it is replaced (change its name, kind and details)`);

  // The work on a unit: the same steps on the same parts in the same order. New ones may come between.
  let at = -1;
  before.process.steps.forEach((step) => {
    const found = after.process.steps.findIndex((other) => other.id === step.id);
    if (found < 0) {
      problems.push(`The process step "${step.id}" is gone: every approved step stays (its name, time, tool and details may change)`);
      return;
    }
    if (found < at) problems.push(`The process step "${step.id}" moved: the order of the work stays`);
    at = Math.max(at, found);
    const now = after.process.steps[found];
    ['part', 'phase'].filter((key) => !same(step[key], now[key])).forEach((key) => problems.push(`The process step "${step.id}" has another ${key} now; that is the station's job, and it stays`));
  });

  before.acceptance.forEach((criterion) => {
    const now = after.acceptance.find((other) => other.id === criterion.id);
    if (!now) problems.push(`The acceptance criterion "${criterion.id}" is gone: what the station was approved for stays`);
    else if (now.checkedBy !== criterion.checkedBy || !same(strict(criterion.check), strict(now.check))) problems.push(`The acceptance criterion "${criterion.id}" is judged another way now: only its text, a time's target and step names may follow the new part`);
  });
  return problems;
}
