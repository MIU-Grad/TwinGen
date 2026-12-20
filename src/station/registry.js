import { manifestProblems } from './kit/StationManifest.js';

// Built-in scenes, found at startup: every `manifest.js` in a folder under src/station/ is one
// scene (kit/StationManifest.js describes the format). Adding a station means adding a folder;
// nothing here changes. A manifest with a problem is left out and reported in the console, so one
// broken station never takes the others down.

/**
 * Turns manifest modules ({ path: manifest }) into the scene list and the production lines.
 * Scenes come in menu order: each line's full-line scene then its stations, lines by `order`,
 * then scenes that belong to no line, by id.
 */
export function collectStations(modules) {
  const problems = [];
  const byId = new Map();
  Object.entries(modules)
    .sort(([a], [b]) => a.localeCompare(b))
    .forEach(([path, manifest]) => {
      const found = manifestProblems(manifest);
      if (found.length) {
        problems.push(`${path}: ${found.join('; ')}. Left out.`);
        return;
      }
      if (byId.has(manifest.id)) {
        problems.push(`${path}: id "${manifest.id}" is already used by ${byId.get(manifest.id).path}. Left out.`);
        return;
      }
      byId.set(manifest.id, { path, manifest });
    });

  const byOrder = (a, b) => a.line.order - b.line.order || a.id.localeCompare(b.id);
  const manifests = [...byId.values()].map(({ manifest }) => manifest);
  const lines = new Map();
  manifests.filter((entry) => entry.line?.full).sort(byOrder).forEach((entry) => {
    if (lines.has(entry.line.id)) {
      problems.push(`${byId.get(entry.id).path}: line "${entry.line.id}" already has a full-line scene (${lines.get(entry.line.id).full}). Listed as a loose scene.`);
      return;
    }
    lines.set(entry.line.id, { id: entry.line.id, name: entry.line.name, full: entry.id, members: [] });
  });
  manifests.filter((entry) => entry.line && !entry.line.full).sort(byOrder).forEach((entry) => {
    const line = lines.get(entry.line.id);
    if (line) line.members.push(entry);
    else problems.push(`${byId.get(entry.id).path}: line "${entry.line.id}" has no full-line scene. Listed as a loose scene.`);
  });

  const productionLines = [...lines.values()].map(({ id, name, full, members }) => ({
    id,
    name,
    full,
    stations: members.map((entry) => ({ id: entry.id, tag: entry.line.tag, short: entry.line.short })),
  }));
  productionLines.push(...generatedLines(byId, new Set(manifests.filter((entry) => entry.line).map((entry) => entry.id))));
  const placed = productionLines.flatMap((line) => [line.full, ...line.stations.map((station) => station.id)]);
  const loose = manifests.filter((entry) => !placed.includes(entry.id)).sort((a, b) => a.id.localeCompare(b.id));
  const scenes = [...placed.map((id) => byId.get(id).manifest), ...loose];
  return { scenes, lines: productionLines, ...looseFolders(byId, loose), problems };
}

/**
 * Where the scenes that belong to no line go in the menu: `folders` (examples, and each `group` a
 * manifest names, with their scene ids) and `singles` (every other one, a station on its own).
 */
function looseFolders(byId, loose) {
  const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true });
  const folders = new Map();
  const singles = [];
  loose.forEach((entry) => {
    const name = entry.group ?? (byId.get(entry.id).path.startsWith('./examples/') ? 'Handbook examples' : null);
    if (!name) {
      singles.push(entry.id);
      return;
    }
    if (!folders.has(name)) folders.set(name, { id: name === 'Handbook examples' ? 'examples' : `group:${name}`, name, scenes: [] });
    folders.get(name).scenes.push(entry);
  });
  const sorted = [...folders.values()].sort((a, b) => (a.id === 'examples' ? -1 : b.id === 'examples' ? 1 : natural(a.name, b.name)));
  return {
    folders: sorted.map(({ id, name, scenes }) => ({ id, name, scenes: scenes.sort((a, b) => natural(a.name, b.name)).map((entry) => entry.id) })),
    singles: singles.sort((a, b) => natural(byId.get(a).manifest.name, byId.get(b).manifest.name)),
  };
}

/**
 * Lines the line builder wrote (src/station/generated/<line>/): their manifests carry no `line`
 * field, so the folder says where each belongs. <line>/line/manifest.js is the full line and every
 * other <line>/<folder>/manifest.js one of its stations, in folder order (st1, st2, … st10). A
 * station's tag and short name come from its name, "ST2 · Cap screwing (<id>)". Listed after the
 * hand-written lines, by name; `generated: true` tells them apart.
 */
function generatedLines(byId, taken) {
  const folders = new Map();
  byId.forEach(({ path, manifest }) => {
    const match = path.match(/^\.\/generated\/([^/]+)\/([^/]+)\/manifest\.js$/);
    if (!match || taken.has(manifest.id)) return;
    const [, slug, folder] = match;
    if (!folders.has(slug)) folders.set(slug, { full: null, members: [] });
    if (folder === 'line') folders.get(slug).full = manifest;
    else folders.get(slug).members.push({ folder, manifest });
  });
  const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true });
  return [...folders.entries()]
    .filter(([, { full }]) => full)
    .map(([slug, { full, members }]) => ({
      id: slug,
      name: full.name,
      full: full.id,
      generated: true,
      stations: members.sort((a, b) => natural(a.folder, b.folder)).map(({ folder, manifest }) => {
        const [, tag, short] = manifest.name.match(/^(\S+) · (.+?)(?: \([^)]*\))?$/) ?? [];
        return { id: manifest.id, tag: tag ?? folder.toUpperCase(), short: short ?? manifest.name };
      }),
    }))
    .sort((a, b) => natural(a.name, b.name));
}

// drafts/ holds versions of a line being edited (agent/editor/versions.mjs): not scenes of their own.
const modules = import.meta.glob(['./**/manifest.js', '!./drafts/**'], { eager: true, import: 'default' });
const found = collectStations(modules);
found.problems.forEach((problem) => console.error(`Built-in scenes: ${problem}`));

/** Every built-in scene's manifest, in menu order. */
export const BUILT_IN_SCENES = found.scenes;

/**
 * Production lines and their stations, for the scene menu: each line is listed as one section,
 * its full-line scene first, then its stations. `tag` is the short code shown in the menu,
 * `short` the station's name inside its line's section.
 */
export const PRODUCTION_LINES = found.lines;

/** The menu's folders for scenes that belong to no line: [{ id, name, scenes: [ids] }]. */
export const SCENE_FOLDERS = found.folders;

/** Scenes that belong to no line and no folder, by name: each one a station on its own. */
export const SINGLE_SCENES = found.singles;

export const getBuiltInScene = (id) => BUILT_IN_SCENES.find((entry) => entry.id === id) || null;

/** Where a built-in scene sits: { line, kind: 'line' | 'station', station? }. */
export function builtInPlace(id) {
  for (const line of PRODUCTION_LINES) {
    if (line.full === id) return { line, kind: 'line' };
    const station = line.stations.find((candidate) => candidate.id === id);
    if (station) return { line, kind: 'station', station };
  }
  return null;
}
