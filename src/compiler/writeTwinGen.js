// Writes the compiler's TwinGen output (emitTwinGen.js) under src/station/generated/ (Node only: the
// compile script, later the agent's dev-server API). Files whose content did not change are left
// alone, so Vite reloads only what changed. Generated .js files the new output no longer has are
// removed; a file without the generator's mark (a spec.json, anything hand-written) is never touched.
import { mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync, existsSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { GENERATED_MARK } from './emitTwinGen.js';

const posix = (p) => p.split('\\').join('/');

function generatedFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return generatedFiles(path);
    return name.endsWith('.js') && readFileSync(path, 'utf8').includes(GENERATED_MARK) ? [path] : [];
  });
}

/**
 * @param {{ folder: string, files: { path, content }[] }} compiled
 * @param {string} outRoot  <repo>/src/station/generated
 * @returns {{ dir, written: string[], unchanged: string[], removed: string[] }}
 */
export function writeTwinGen(compiled, outRoot) {
  const dir = join(outRoot, compiled.folder);
  const result = { dir, written: [], unchanged: [], removed: [] };
  const keep = new Set(compiled.files.map((f) => f.path));
  for (const file of compiled.files) {
    const path = join(outRoot, file.path);
    if (existsSync(path)) {
      const old = readFileSync(path, 'utf8');
      if (old === file.content) {
        result.unchanged.push(file.path);
        continue;
      }
      if (!old.includes(GENERATED_MARK)) throw new Error(`${file.path} exists and was not written by the compiler: not overwritten`);
    }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, file.content);
    result.written.push(file.path);
  }
  for (const path of generatedFiles(dir)) {
    const rel = posix(relative(outRoot, path));
    if (keep.has(rel)) continue;
    rmSync(path);
    result.removed.push(rel);
  }
  return result;
}

/** A spec as it is stored: two-space JSON with a final newline. */
export const specText = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** Writes a JSON source file (spec.json, line.spec.json) only when its content changed. */
export function writeSpec(path, value) {
  const text = specText(value);
  if (existsSync(path) && readFileSync(path, 'utf8') === text) return false;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return true;
}
