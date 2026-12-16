/*
 * The import rules of generated code (hard rule 1 of the kit handbook, D15, D36, D40), as plain
 * code, so they are checked instead of only written down. A file's folder decides what it may
 * import:
 *
 *   <root>/<station>/file.js          a station on its own:
 *                                       ../../kit/<File>.js, ./<file>.js, three
 *   <root>/<line>/<station>/file.js   a station of a line:
 *                                       ../../../kit/<File>.js, ./<file>.js, three,
 *                                       and its line's product: ../product/index.js
 *   <root>/<line>/product/file.js     the line's product:
 *                                       ../../../kit/<File>.js, ./<file>.js, three
 *   <root>/<line>/line/file.js        the line's scene, written by the program from the line spec:
 *                                       ../../../kit/<File>.js, ./<file>.js, three,
 *                                       and anything else inside its own line folder
 *
 * <root> is src/station/generated/ (and src/station/examples/, whose folders follow the same
 * rules so the builder can copy them). Import paths must be plain strings: a path built at run
 * time can't be checked, so it is refused.
 *
 *   importsOf(source)                    → ['three', '../../kit/Geometry.js', …]
 *   importProblems(file, source)         → ['imports ../st2/St2Cycle.js: …', …] (empty when fine)
 *   folderRole(file)                     → { role, depth } or null when the rules don't apply
 *
 * `file` is the path from the repository root with forward slashes. Used by
 * scripts/check-imports.mjs (npm run check:imports), by scripts/verify-station.mjs and by the
 * handbook's tests. Plain code, no file system: it runs in Node and in the browser.
 */

export const IMPORT_ROOTS = Object.freeze(['src/station/generated/', 'src/station/examples/']);

/** Every module path a source file imports: static, re-exported, side-effect and dynamic. */
export function importsOf(source) {
  const found = [];
  const patterns = [
    /\bimport\s+(?:[\w*{}\s,]+?\s+from\s+)?(['"])([^'"]+)\1/g, // import x from '…', import '…'
    /\bexport\s+(?:\*|\{[^}]*\})(?:\s+as\s+\w+)?\s+from\s+(['"])([^'"]+)\1/g, // export … from '…'
    /\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g, // import('…')
  ];
  patterns.forEach((pattern) => { for (const match of source.matchAll(pattern)) found.push(match[2]); });
  return [...new Set(found)];
}

/** Dynamic imports whose path is not a plain string, e.g. import(`./${name}.js`). */
function computedImports(source) {
  return [...source.matchAll(/\bimport\s*\(\s*(?!['"]\S+['"]\s*\))([^)]*)\)/g)].map((match) => match[1].trim());
}

/** Which rules a file follows, from its folder; null outside the generated folders. */
export function folderRole(file) {
  const root = IMPORT_ROOTS.find((prefix) => file.startsWith(prefix));
  if (!root) return null;
  const parts = file.slice(root.length).split('/');
  if (parts.length === 2) return { role: 'station', depth: 2 };
  if (parts.length === 3) {
    if (parts[1] === 'product') return { role: 'product', depth: 3 };
    if (parts[1] === 'line') return { role: 'line', depth: 3 };
    return { role: 'lineStation', depth: 3 };
  }
  return { role: 'tooDeep', depth: parts.length };
}

const OWN_FOLDER = /^\.\/[\w.-]+\.js$/;
const kitPath = (depth) => new RegExp(`^${'\\.\\./'.repeat(depth)}kit/\\w+\\.js$`);

/** Is `target` allowed for a file in this role? */
function allowed(role, depth, target) {
  if (target === 'three' || OWN_FOLDER.test(target) || kitPath(depth).test(target)) return true;
  if (role === 'lineStation') return target === '../product/index.js';
  // The line's scene imports its stations and its product: anything in its own line folder.
  if (role === 'line') return /^\.\.\/[\w-]+\/[\w.-]+\.js$/.test(target);
  return false;
}

const RULES = {
  station: 'a station may import only ../../kit/<File>.js, its own folder (./<file>.js) and three',
  lineStation: "a station of a line may import only ../../../kit/<File>.js, its own folder (./<file>.js), three and its line's product (../product/index.js)",
  product: "a line's product may import only ../../../kit/<File>.js, its own folder (./<file>.js) and three",
  line: "a line's scene may import only ../../../kit/<File>.js, three and its own line's folders",
};

/** What breaks the rules in one file; empty when it keeps them or the rules don't apply to it. */
export function importProblems(file, source) {
  const where = folderRole(file);
  if (!where) return [];
  if (where.role === 'tooDeep') return [`is ${where.depth - 1} folders deep; generated code lives in a station's folder, or a line's station, product or line folder`];
  const problems = importsOf(source)
    .filter((target) => !allowed(where.role, where.depth, target))
    .map((target) => `imports ${target}: ${RULES[where.role]}`);
  computedImports(source).forEach((expression) => problems.push(`imports ${expression}: an import path must be a plain string, so it can be checked`));
  return problems;
}
