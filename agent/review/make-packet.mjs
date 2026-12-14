// Builds the visual reviewer's packet (step 10, D32) from a `npm run verify -- <id> --review` run:
//
//   node agent/review/make-packet.mjs <verify folder> <spec.json> <packet folder>
//
// <verify folder> is verify-out/<id>/ (report.json and the PNGs). The packet holds only what the
// reviewer may see: REVIEW.md (the criteria, their screenshots and the panel read-outs),
// spec.json (a copy) and shots/ (the review screenshots). No code, no builder notes.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [verifyDir, specFile, packetDir] = process.argv.slice(2);
if (!packetDir) {
  console.error('usage: node agent/review/make-packet.mjs <verify folder> <spec.json> <packet folder>');
  process.exit(2);
}

const report = JSON.parse(readFileSync(path.join(verifyDir, 'report.json'), 'utf8'));
const spec = JSON.parse(readFileSync(specFile, 'utf8'));
if (report.error) throw new Error(`the verify run failed: ${report.error}`);
if (!Array.isArray(report.review)) throw new Error('report.json has no review screenshots (run verify with --review)');

rmSync(path.join(packetDir, 'shots'), { recursive: true, force: true });
mkdirSync(path.join(packetDir, 'shots'), { recursive: true });
copyFileSync(specFile, path.join(packetDir, 'spec.json'));

const criteria = spec.acceptance.filter((entry) => entry.checkedBy === 'reviewer');
const panelText = (fields) => (fields ?? []).map(([label, text]) => `${label}: ${text}`).join(' · ');
const lines = [
  `# Review: ${spec.meta.code ?? ''} ${spec.meta.name} (\`${spec.meta.id}\`), spec revision ${spec.meta.revision}`,
  '',
  `${spec.meta.summary}`,
  '',
  `${criteria.length} criteria, ${report.review.reduce((sum, entry) => sum + entry.screenshots.length, 0)} screenshots in \`shots/\`. Judge each criterion from all of its screenshots; look at every screenshot for anything else that contradicts the spec.`,
];
let missing = 0;
for (const criterion of criteria) {
  const entry = report.review.find((item) => item.id === criterion.id);
  lines.push('', `## ${criterion.id}`, '', `**Criterion:** ${criterion.text}`, '');
  if (!entry) {
    lines.push('No screenshots were taken for this criterion: judge it `unsure`.');
    continue;
  }
  for (const { time, fields } of entry.panel ?? []) lines.push(`- Panel at t = ${time} s: ${panelText(fields) || '(empty)'}`);
  lines.push('', 'Screenshots:', '');
  for (const shot of entry.screenshots) {
    if (shot.missing) {
      missing += 1;
      lines.push(`- t = ${shot.time} s, view \`${shot.cam}\`: **not taken**, ${shot.missing}.`);
      continue;
    }
    const name = path.basename(shot.file);
    const from = path.join(verifyDir, name);
    if (!existsSync(from)) throw new Error(`screenshot ${from} is missing`);
    copyFileSync(from, path.join(packetDir, 'shots', name));
    lines.push(`- \`shots/${name}\`: t = ${shot.time} s, view \`${shot.cam}\``);
  }
}
writeFileSync(path.join(packetDir, 'REVIEW.md'), `${lines.join('\n')}\n`);
console.log(`make-packet: ${packetDir} (${criteria.length} criteria${missing ? `, ${missing} views missing` : ''})`);
