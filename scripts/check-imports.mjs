// Import-rule check (hard rule 1 of the kit handbook; D15, D36, D40): every .js file of generated
// code may import only what its folder allows (src/station/importRules.js has the rules).
//
//   npm run check:imports                         every folder under src/station/generated/ and examples/
//   npm run check:imports -- <folder> [more]      only these (e.g. src/station/generated/pizza-line)
//
// Prints each problem as "<file>: <problem>". Exit code 0 when every file keeps the rules, 1 when
// one doesn't. scripts/verify-station.mjs runs the same check on the station it verifies.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IMPORT_ROOTS, importProblems } from '../src/station/importRules.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Every .js file under `folder` (relative to the repo), as repo paths with forward slashes. */
export function sourceFiles(folder) {
  const absolute = path.join(REPO, folder);
  if (!existsSync(absolute)) return [];
  if (statSync(absolute).isFile()) return [folder.split(path.sep).join('/')];
  return readdirSync(absolute, { recursive: true })
    .map((file) => path.join(folder, String(file)).split(path.sep).join('/'))
    .filter((file) => file.endsWith('.js') && !file.endsWith('.test.js') && statSync(path.join(REPO, file)).isFile());
}

/** The problems in these folders: [{ file, problem }]. */
export function checkFolders(folders) {
  return folders.flatMap(sourceFiles).flatMap((file) => importProblems(file, readFileSync(path.join(REPO, file), 'utf8')).map((problem) => ({ file, problem })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folders = process.argv.slice(2).map((folder) => path.relative(REPO, path.resolve(folder)));
  const targets = folders.length ? folders : IMPORT_ROOTS.map((root) => root.replace(/\/$/, ''));
  const files = targets.flatMap(sourceFiles);
  const problems = checkFolders(targets);
  problems.forEach(({ file, problem }) => console.log(`${file}: ${problem}`));
  console.log(problems.length ? `\n${problems.length} import problem(s) in ${files.length} files.` : `Imports: all ${files.length} files keep the rules.`);
  process.exit(problems.length ? 1 : 0);
}
