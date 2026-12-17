/*
 * The approved specs of the generated lines, for the part editor: which built-in scenes are
 * editable lines, and each station's spec in line order.
 */
const lineSpecs = import.meta.glob('../station/generated/*/line/line-spec.json', { import: 'default' });
const stationSpecs = import.meta.glob('../station/generated/*/*/spec.json', { import: 'default' });

const folderOf = (line) => `../station/generated/${line}`;

/** A station's folder inside its line, as agent/line-builder/line-files.mjs names it ('ST1' → 'st1'). */
const stationFolder = (code) => String(code).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const isEditableLine = (id) => `${folderOf(id)}/line/line-spec.json` in lineSpecs;

/** { line, stations: [{ code, name, folder, spec }] } */
export async function loadLineSpecs(id) {
  const line = await lineSpecs[`${folderOf(id)}/line/line-spec.json`]();
  const stations = await Promise.all(line.stations.map(async ({ code, name }) => {
    const folder = stationFolder(code);
    return { code, name, folder, spec: await stationSpecs[`${folderOf(id)}/${folder}/spec.json`]() };
  }));
  return { line, stations };
}
