/**
 * Station manifests: how a station folder tells the app about itself.
 *
 * Every folder under src/station/ with a `manifest.js` is a scene in the app's menu. The app finds
 * them at startup (src/station/registry.js), so adding a station means adding a folder and nothing
 * shared is edited. The default export of a manifest is `defineStation({ … })`:
 *
 *   id           Unique and stable: the browser remembers it as the last scene used. Lower-case
 *                letters, digits and dashes.
 *   name         Full name: sidebar card and loading screen.
 *   type         One line under the name in the menu and on the loading screen.
 *   description  A few sentences for the sidebar card.
 *   line         Optional. Where the scene sits in a production line's menu section:
 *                  the line's full-line scene  { id, name, order, full: true }   (order sorts lines)
 *                  one station of the line     { id, tag, short, order }        (tag e.g. 'ST2',
 *                                               short = its name inside the line's section)
 *                With no line the scene is listed under "Single stations" (or its `group`), except in a
 *                generated line (src/station/generated/<line>/), which is grouped by its folders:
 *                <line>/line/ is the full line, every other folder one of its stations (registry.js).
 *   group        Optional. A folder for a scene that belongs to no line, e.g. 'ST2 pilot runs': the
 *                menu lists scenes of the same group in one folder under "Examples & tests".
 *                Without it, examples (src/station/examples/) go in "Handbook examples" and every
 *                other scene with no line is listed under "Single stations".
 *   robot        Optional true: the app loads the shared ABB robot and passes it to show(robot).
 *   debug        Optional true: the card offers the debug toggle (runtime.setDebug).
 *   fields       The status read-out, in order: [label, (status) => text] pairs. A field that
 *                throws or returns null/undefined shows '—'.
 *   create(ctx)  Builds the scene's runtime; may be async. ctx = { scene, renderer, cameraManager,
 *                controls, container, floor }. Import the station's code inside it
 *                (`await import('./MyStation.js')`): the code then loads only when the scene is
 *                opened, and a station that fails to load can't stop the app from starting.
 *
 * The runtime create() returns:
 *   { root, show(robot?), hide(), start(), reset(), setSpeed(speed), update(delta),
 *     listen(report), setDebug?(enabled) }
 * listen(report) must call report(status, running) whenever the status changes; `fields` read
 * that status. A station class with the standard interface gets its runtime from cycleStation().
 */

/** Marks a manifest's default export. Returns the manifest unchanged; the registry checks it. */
export function defineStation(manifest) {
  return manifest;
}

/**
 * Runtime for a station with the standard interface:
 * show / hide / startCycle / resetCycle / setCycleSpeed / update(delta), a `root` object, and
 * setCycleUpdateHandler(handler) that calls handler({ status, running }) on every change.
 */
export function cycleStation(station) {
  return {
    get root() { return station.root; },
    show: () => station.show(),
    hide: () => station.hide(),
    start: () => station.startCycle(),
    reset: () => station.resetCycle(),
    setSpeed: (speed) => station.setCycleSpeed(speed),
    update: (delta) => station.update(delta),
    listen: (report) => station.setCycleUpdateHandler(({ status, running }) => report(status, running)),
  };
}

/** Status text helper: 'PICK_4_CANS' → 'PICK 4 CANS'. */
export const words = (value) => String(value).replace(/_/g, ' ');

const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const isText = (value) => typeof value === 'string' && value.trim() !== '';
const isOptionalFlag = (value) => value === undefined || typeof value === 'boolean';

/** What is wrong with a manifest, as a list of sentences (empty when it is fine). */
export function manifestProblems(manifest) {
  if (!manifest || typeof manifest !== 'object') return ['the manifest has no default export object'];
  const problems = [];
  if (!isText(manifest.id) || !ID_PATTERN.test(manifest.id)) problems.push('id must be lower-case letters, digits and dashes');
  ['name', 'type', 'description'].forEach((key) => {
    if (!isText(manifest[key])) problems.push(`${key} must be a non-empty string`);
  });
  if (typeof manifest.create !== 'function') problems.push('create must be a function');
  if (!Array.isArray(manifest.fields)) problems.push('fields must be an array of [label, read] pairs');
  else {
    manifest.fields.forEach((field, index) => {
      if (!Array.isArray(field) || field.length !== 2 || !isText(field[0]) || typeof field[1] !== 'function') {
        problems.push(`fields[${index}] must be [label, (status) => text]`);
      }
    });
  }
  if (!isOptionalFlag(manifest.robot)) problems.push('robot must be true, false or left out');
  if (!isOptionalFlag(manifest.debug)) problems.push('debug must be true, false or left out');
  if (manifest.group !== undefined && !isText(manifest.group)) problems.push('group must be a non-empty string or left out');
  const { line } = manifest;
  if (line !== undefined) {
    if (!line || typeof line !== 'object') problems.push('line must be an object');
    else {
      if (!isText(line.id)) problems.push('line.id must be a non-empty string');
      if (!Number.isFinite(line.order)) problems.push('line.order must be a number');
      if (line.full) {
        if (!isText(line.name)) problems.push('line.name must be a non-empty string for a full-line scene');
      } else {
        if (!isText(line.tag)) problems.push('line.tag must be a non-empty string');
        if (!isText(line.short)) problems.push('line.short must be a non-empty string');
      }
    }
  }
  return problems;
}
