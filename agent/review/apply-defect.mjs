// Plants a defect in a snapshot of the repo (never in the repo itself), for the reviewer
// benchmark (step 10, D32):
//
//   node agent/review/apply-defect.mjs <snapshot folder> <defect.json>
//
// Each edit replaces text that must occur exactly once in its file, so a defect file that no
// longer matches the code fails loudly instead of planting nothing.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [root, defectFile] = process.argv.slice(2);
if (!defectFile) {
  console.error('usage: node agent/review/apply-defect.mjs <snapshot folder> <defect.json>');
  process.exit(2);
}
const variant = JSON.parse(readFileSync(defectFile, 'utf8'));
for (const { file, find, replace } of variant.edits) {
  const target = path.join(root, file);
  const text = readFileSync(target, 'utf8');
  const count = text.split(find).length - 1;
  if (count !== 1) throw new Error(`${variant.id}: "${find.slice(0, 60)}" occurs ${count} times in ${file} (needs exactly 1)`);
  writeFileSync(target, text.replace(find, () => replace));
}
console.log(`apply-defect: ${variant.id}: ${variant.edits.length} edits (${variant.defects.map((defect) => defect.id).join(', ') || 'no defects'})`);
