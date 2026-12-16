// Prints the path of the spec.json whose meta.id is the given station id (under src/station/).
//   node agent/review/find-spec.mjs <station-id>
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const id = process.argv[2];
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/station');
const found = readdirSync(root, { recursive: true })
  .filter((file) => path.basename(file) === 'spec.json' && !file.startsWith('drafts')) // not a line being edited
  .map((file) => path.join(root, file))
  .find((file) => JSON.parse(readFileSync(file, 'utf8')).meta?.id === id);
if (!found) {
  console.error(`find-spec: no spec.json with meta.id "${id}"`);
  process.exit(1);
}
console.log(found);
