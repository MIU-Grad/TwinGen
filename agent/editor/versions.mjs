/*
 * The versions of a line being edited (D45, section 27). The line the builder wrote is only ever
 * read: every edit is a whole copy of it in its own folder, and saving writes another line.
 *
 *   src/station/generated/<line>/           the original, never written here
 *   src/station/drafts/<line>-<series>-r<n>/         version n (git-ignored, not in the scene menu). Same
 *                                           depth as generated/<line>/, so the same relative imports
 *                                           work; a new folder per version, so the browser never
 *                                           shows an old module. The series is new with each
 *                                           record, so not even after the record was deleted
 *   src/station/generated/<line>-edited/    what Save writes: the line to open, commit and show
 *   agent/edits/<line>.json                 the list of versions (git-ignored)
 *
 *   const versions = new LineVersions('toy-car-line-sonnet');
 *   versions.state                  { line, base, current, next, versions: [{ n, parent, at, request, lines, kept }] }
 *   versions.folder()               the folder of the version shown now (the base while nothing is kept)
 *   versions.propose({ files, specs, request, lines })  a candidate: the current version with these
 *                                   files changed ({ 'st2/AxleInsertEquipment.js': text }); returns
 *                                   its entry. `specs`: the copies in line/ that go with them
 *   versions.keep(n) / discard(n)   the user's answer to a candidate
 *   versions.undo()                 back to the version before the current one
 *   versions.save()                 the current version as a line of its own; returns its name. The
 *                                   versions are then gone: the saved line is where to go on
 *
 * An edited line can be edited again: it is then its own base, and Save writes over it. Saving
 * another line never does: the first free name is taken (-edited, -edited-2…).
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LINE_ID = /^[a-z0-9][a-z0-9-]*$/;
// What an edit may change: a station's or the product's own files. line/ is written by the program.
const EDITABLE_FILE = /^(?!line\/)[a-z0-9-]+\/[\w-]+\.(js|json|md)$/;
// What the program keeps in line/; only the program changes it, through `specs`.
const LINE_SPEC = /^line\/((line-spec|line|stations\/[a-z0-9-]+)\.json|manifest\.js)$/;
const EDITED = /-edited(-\d+)?$/;

/** The name a line is saved under: an edited line keeps its own, another gets the first free one. */
export function editedName(line, taken = () => false) {
  if (EDITED.test(line)) return line;
  let name = `${line}-edited`;
  for (let n = 2; taken(name); n += 1) name = `${line}-edited-${n}`;
  return name;
}

export class LineVersions {
  constructor(line, { station = path.join(REPO, 'src/station'), records = path.join(REPO, 'agent/edits'), series = Date.now().toString(36) } = {}) {
    if (!LINE_ID.test(line)) throw new Error('A line is named by its folder: lower-case letters, digits and dashes.');
    this.line = line;
    this.generated = path.join(station, 'generated');
    this.drafts = path.join(station, 'drafts');
    this.record = path.join(records, `${line}.json`);
    this.original = path.join(this.generated, line);
    if (!existsSync(path.join(this.original, 'line/line-spec.json'))) throw new Error(`There is no generated line called ${line}.`);
    this.state = existsSync(this.record)
      ? JSON.parse(readFileSync(this.record, 'utf8'))
      : { line, series, current: null, next: 1, versions: [] };
  }

  write() {
    mkdirSync(path.dirname(this.record), { recursive: true });
    writeFileSync(this.record, `${JSON.stringify(this.state, null, 2)}\n`);
  }

  entry(n) {
    const found = this.state.versions.find((version) => version.n === n);
    if (!found) throw new Error(`There is no version ${n} of this line.`);
    return found;
  }

  /** The folder of version `n`; null is the line as it was built. */
  folder(n = this.state.current) {
    return n == null ? this.original : path.join(this.drafts, `${this.line}-${this.state.series}-r${n}`);
  }

  propose({ files, request, lines = [], specs = {} }) {
    const names = Object.keys(files);
    if (!names.length && !Object.keys(specs).length) throw new Error('The edit changes no file.');
    const refused = names.filter((name) => !EDITABLE_FILE.test(name));
    if (refused.length) throw new Error(`An edit can't write ${refused.join(', ')}.`);
    const from = this.folder();
    // A folder must already be there: an edit changes stations, it doesn't add any.
    const copies = Object.keys(specs);
    const wrong = copies.filter((name) => !LINE_SPEC.test(name));
    if (wrong.length) throw new Error(`${wrong.join(', ')} is not a spec of this line.`);
    const missing = [...names, ...copies].filter((name) => !existsSync(path.dirname(path.join(from, name))));
    if (missing.length) throw new Error(`The line has no folder for ${missing.join(', ')}.`);
    const n = this.state.next;
    const to = this.folder(n);
    rmSync(to, { recursive: true, force: true });
    cpSync(from, to, { recursive: true });
    Object.entries({ ...files, ...specs }).forEach(([name, text]) => writeFileSync(path.join(to, name), text));
    const entry = { n, parent: this.state.current, at: new Date().toISOString(), request, lines, kept: false };
    this.state.versions.push(entry);
    this.state.next = n + 1;
    this.write();
    return entry;
  }

  /** Adds what the edit did, in words, to its entry. */
  describe(n, { message }) {
    this.entry(n).message = message;
    this.write();
  }

  keep(n) {
    const entry = this.entry(n);
    if (entry.kept) throw new Error('That version is already kept.');
    if (entry.parent !== this.state.current) throw new Error('That edit was made on an older version. Ask for it again.');
    entry.kept = true;
    this.state.current = n;
    this.write();
    return entry;
  }

  discard(n) {
    if (this.entry(n).kept) throw new Error('That version is kept: undo it instead.');
    this.state.versions = this.state.versions.filter((version) => version.n !== n);
    rmSync(this.folder(n), { recursive: true, force: true });
    this.write();
  }

  undo() {
    const { current } = this.state;
    if (current == null) throw new Error('There is nothing to undo.');
    this.state.current = this.entry(current).parent;
    this.write();
    return this.state.current;
  }

  save() {
    const { current } = this.state;
    if (current == null) throw new Error('There is no kept edit to save.');
    const name = editedName(this.line, (taken) => existsSync(path.join(this.generated, taken)));
    const target = path.join(this.generated, name);
    // Written beside the old one first, so a failure half-way leaves the old one whole.
    const fresh = path.join(this.drafts, `${name}-saving`);
    rmSync(fresh, { recursive: true, force: true });
    cpSync(this.folder(current), fresh, { recursive: true });
    if (name !== this.line) renameLine(fresh, this.line, name);
    rmSync(target, { recursive: true, force: true });
    renameSync(fresh, target);
    this.state.versions.forEach(({ n }) => rmSync(this.folder(n), { recursive: true, force: true }));
    // The numbers go on, so a version never gets the address of one a browser has loaded before.
    this.state = { line: this.line, series: this.state.series, current: null, next: this.state.next, versions: [] };
    this.write();
    return name;
  }
}

/** Gives a copied line its own ids and menu names, so it never clashes with the line it came from. */
function renameLine(folder, from, to) {
  const label = to.slice(from.length + 1).replace('-', ' ');
  const id = new RegExp(`(?<![a-z0-9-])${from}(?=(-[a-z0-9]+)?(?![a-z0-9-]))`, 'g');
  readdirSync(folder, { recursive: true }).map(String).filter((file) => /\.(js|json)$/.test(file)).forEach((file) => {
    const full = path.join(folder, file);
    const before = readFileSync(full, 'utf8');
    let after = before.replace(id, to);
    if (path.basename(file) === 'manifest.js') after = after.replace(/^( {2}name: )(["'])(.*)\2,/m, (_, key, quote, name) => `${key}${quote}${name} (${label})${quote},`);
    if (after !== before) writeFileSync(full, after);
  });
}
