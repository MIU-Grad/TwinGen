import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LineVersions, editedName } from './versions.mjs';

// Run on a copy of the real toy-car line, so the names being replaced are real ones.
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LINE = 'toy-car-line-sonnet';
const FILE = 'st2/AxleInsertEquipment.js';

let root;
let options;
const at = (...parts) => path.join(options.station, ...parts);
const read = (...parts) => readFileSync(at(...parts), 'utf8');
const snapshot = (folder) => Object.fromEntries(readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => [path.relative(folder, path.join(entry.parentPath, entry.name)), readFileSync(path.join(entry.parentPath, entry.name), 'utf8')]));

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'twingen-versions-'));
  options = { station: path.join(root, 'station'), records: path.join(root, 'edits'), series: 's' };
  mkdirSync(at('generated'), { recursive: true });
  cpSync(path.join(REPO, 'src/station/generated', LINE), at('generated', LINE), { recursive: true });
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('the versions of an edited line', () => {
  it('keeps, undoes and discards edits without touching the original', () => {
    const before = snapshot(at('generated', LINE));
    const versions = new LineVersions(LINE, options);
    expect(versions.folder()).toBe(at('generated', LINE));

    const first = versions.propose({ files: { [FILE]: '// one\n' }, request: 'first' });
    expect(versions.folder()).toBe(at('generated', LINE)); // a candidate isn't the line yet
    versions.keep(first.n);
    expect(read('drafts', `${LINE}-s-r1`, FILE)).toBe('// one\n');

    const second = versions.propose({ files: { 'st1/spec.json': '{}' }, request: 'second' });
    expect(read('drafts', `${LINE}-s-r2`, FILE)).toBe('// one\n'); // it builds on the kept one
    versions.keep(second.n);
    expect(versions.undo()).toBe(1);

    const third = versions.propose({ files: { [FILE]: '// three\n' }, request: 'third' });
    versions.discard(third.n);
    expect(existsSync(at('drafts', `${LINE}-s-r3`))).toBe(false);
    expect(versions.undo()).toBe(null);
    expect(() => versions.undo()).toThrow('nothing to undo');
    expect(snapshot(at('generated', LINE))).toEqual(before);
  });

  it('goes on from its record after a restart, and refuses an answer to an outdated edit', () => {
    const versions = new LineVersions(LINE, options);
    const a = versions.propose({ files: { [FILE]: '// a\n' }, request: 'a' });
    const b = versions.propose({ files: { [FILE]: '// b\n' }, request: 'b' });
    versions.keep(a.n);
    const again = new LineVersions(LINE, options);
    expect(again.state.current).toBe(1);
    expect(() => again.keep(b.n)).toThrow('older version');
  });

  it('writes only station and product files that stay inside the line', () => {
    const versions = new LineVersions(LINE, options);
    ['line/manifest.js', '../../kit/Robots.js', 'st2/../../../kit/Robots.js', 'st2\\x.js', '/etc/x.js', 'st2/run.sh'].forEach((file) => {
      expect(() => versions.propose({ files: { [file]: 'x' }, request: 'x' }), file).toThrow("can't write");
    });
    expect(() => versions.propose({ files: { 'st9/New.js': 'x' }, request: 'x' })).toThrow('no folder');
    expect(() => new LineVersions('../kit', options)).toThrow();
    expect(() => new LineVersions('no-such-line', options)).toThrow('no generated line');
  });

  it('saves beside the original, under its own ids', () => {
    const versions = new LineVersions(LINE, options);
    expect(() => versions.save()).toThrow('no kept edit');
    const { n } = versions.propose({ files: { [FILE]: '// saved\n' }, request: 'x' });
    versions.keep(n);
    expect(versions.save()).toBe(`${LINE}-edited`);
    const saved = snapshot(at('generated', `${LINE}-edited`));
    expect(saved[path.normalize(FILE)]).toBe('// saved\n');
    // Every id is the edited line's: none of the original's is left to clash with.
    Object.entries(saved).filter(([file]) => /\.(js|json)$/.test(file)).forEach(([file, text]) => {
      expect(text.replaceAll(`${LINE}-edited`, ''), file).not.toContain(LINE);
    });
    expect(saved[path.normalize('line/manifest.js')]).toContain('  name: "Wooden toy car line (edited)",');
    expect(JSON.parse(saved[path.normalize('st1/spec.json')]).meta.id).toBe(`${LINE}-edited-st1`);
    // Its versions are gone, and another edit of the original never writes over the saved line.
    expect(versions.state).toMatchObject({ current: null, next: 2, versions: [] });
    versions.keep(versions.propose({ files: { [FILE]: '// other\n' }, request: 'y' }).n);
    expect(versions.save()).toBe(`${LINE}-edited-2`);
    expect(read('generated', `${LINE}-edited`, FILE)).toBe('// saved\n');
    expect(read('generated', `${LINE}-edited-2`, 'line/manifest.js')).toContain('  name: "Wooden toy car line (edited 2)",');
    expect(editedName(`${LINE}-edited`, () => true)).toBe(`${LINE}-edited`);
  });
});
