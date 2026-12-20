import { PickerMenu } from '../ui/PickerMenu.js';
import { BuiltInScenes } from '../station/BuiltInScenes.js';
import { PRODUCTION_LINES, SCENE_FOLDERS, SINGLE_SCENES, builtInPlace, getBuiltInScene } from '../station/registry.js';
import { lastSceneId, listScenes, rememberLastScene } from '../studio/SceneStore.js';
import { isFileScene, SCENE_FILES } from '../scenes/index.js';
import { PartEditor } from '../part-editor/PartEditor.js';
import { isEditableLine } from '../part-editor/lineSpecs.js';

const BUILT_IN_PREFIX = 'builtin:';
const DEFAULT_SCENE = `${BUILT_IN_PREFIX}factory`;

const itemCount = (count) => `${count} item${count === 1 ? '' : 's'}`;

/**
 * A built-in scene's row in the menu, its name shortened: "PZ1 · PZ1 Topping (pizza-topping-opus)"
 * shows as the chip PZ1 and "Topping" (the code said once, the id left out). A suffix that isn't the
 * id ("(pilot · Opus)") stays: it tells builds apart. `taken` holds the names already shown, so two
 * scenes that would look the same keep their ids.
 */
export function sceneRow(entry, taken = new Set()) {
  const match = entry.name.match(/^(\S+) · (.+?)(?: \(([^)]*)\))?$/);
  let tag = null;
  let name = entry.name;
  if (match) {
    const [, code, rest, suffix] = match;
    tag = code;
    name = rest.startsWith(`${code} `) ? rest.slice(code.length + 1) : rest;
    if (suffix && suffix !== entry.id) name = `${name} (${suffix})`;
  }
  const key = name.toLowerCase();
  if (taken.has(key)) name = `${name} (${entry.id})`;
  taken.add(key);
  return { id: `${BUILT_IN_PREFIX}${entry.id}`, name, type: entry.type, tag };
}

// Scene tab: whole scenes, from two sources that share the header picker and the sidebar.
//   Built-in scenes: production lines made in code (src/station), which run but can't be edited,
//     and scene files (src/scenes), which open in the scene editor like any scene of yours.
//   My scenes: scenes built by drag and drop in the scene editor (src/studio), saved in this browser.
// One of the two is active at a time; the other is fully put away (its 3D content, sidebar cards,
// viewport toolbar, Reach and viewport clicks).
export class SceneTab {
  constructor({ view, templates, editor, ui }) {
    this.view = view;
    this.editor = editor;
    this.ui = ui;
    this.active = false;
    this.source = null; // 'builtin' | 'editor'
    this.saved = [];

    this.builtIn = new BuiltInScenes({
      context: {
        scene: view.scene,
        renderer: view.renderer,
        cameraManager: view.cameraManager,
        controls: view.controls,
        container: view.container,
        floor: view.floor,
      },
      templates,
      ui: ui.builtInCard,
      onShown: (root) => {
        // The tint follows the running scene: new products and swapped lamp materials included.
        view.viewManager.replaceRobot(root, { force: true });
        view.fitTo(root, { tightShadows: true });
      },
      onError: (message) => view.status.error(message),
    });

    // Generated lines only: click a part and say how it should look (D46).
    this.partEditor = new PartEditor({ view, builtIn: this.builtIn });
    ui.editLine.addEventListener('click', () => this.partEditor.enter());

    this.picker = new PickerMenu({ root: ui.pickerRoot, noun: 'scene', groups: () => this.groups(), onChoose: (item) => this.open(item.id) });
    ui.newScene.addEventListener('click', () => {
      this.picker.close();
      this.withEditor(() => editor.newScene());
    });
    ui.openFile.addEventListener('click', () => {
      this.picker.close();
      ui.fileInput.click();
    });
    ui.fileInput.addEventListener('change', () => {
      const [file] = ui.fileInput.files;
      ui.fileInput.value = '';
      if (file) this.withEditor(() => editor.openFile(file));
    });
  }

  groups() {
    const opened = this.editor.opened ? this.editor.editor.document : null;
    const current = opened && !isFileScene(opened.id) ? opened : null;
    const saved = this.saved.filter((scene) => !isFileScene(scene.id)).map((scene) => (scene.id === current?.id ? { ...scene, name: current.name, itemCount: current.items.length } : scene));
    if (current && !saved.some((scene) => scene.id === current.id)) saved.unshift({ id: current.id, name: current.name, itemCount: current.items.length });
    // One folder per production line: open it to choose the full line or one of its stations.
    const lineFolders = PRODUCTION_LINES.map((line) => {
      const full = getBuiltInScene(line.full);
      const count = `${line.stations.length} station${line.stations.length === 1 ? '' : 's'}`;
      return {
        id: `line:${line.id}`,
        name: line.name,
        type: line.generated ? `Generated line · ${count}` : `Production line · ${count}`,
        // A search for the line's name shows all of it; one for a station shows just that station.
        children: [
          { id: `${BUILT_IN_PREFIX}${full.id}`, name: 'Full line', type: full.type, tag: 'Line', variant: 'line station', keywords: line.name },
          ...line.stations.map((station, index) => {
            const entry = getBuiltInScene(station.id);
            return {
              id: `${BUILT_IN_PREFIX}${entry.id}`,
              name: station.short,
              type: entry.type,
              tag: station.tag,
              variant: index === line.stations.length - 1 ? 'station last' : 'station',
              keywords: line.name,
            };
          }),
        ],
      };
    });
    // Scenes that belong to no line: stations on their own, then examples and old test runs.
    const taken = new Set();
    const singles = SINGLE_SCENES.map((id) => sceneRow(getBuiltInScene(id), taken));
    const folders = SCENE_FOLDERS.map((folder) => ({
      id: `folder:${folder.id}`,
      name: folder.name,
      type: `${folder.scenes.length} scene${folder.scenes.length === 1 ? '' : 's'}`,
      children: folder.scenes.map((id, index) => ({
        ...sceneRow(getBuiltInScene(id)),
        variant: index === folder.scenes.length - 1 ? 'station last' : 'station',
        keywords: folder.name,
      })),
    }));
    return [
      { title: 'Production lines', items: lineFolders },
      { title: 'Single stations', items: singles },
      { title: 'Examples & tests', items: folders },
      {
        title: 'Scene files',
        items: SCENE_FILES.map((entry) => ({ id: entry.id, name: entry.name, type: entry.description || 'Scene file · open it to play or change it' })),
      },
      {
        title: 'My scenes',
        items: saved.map((scene) => ({ id: scene.id, name: scene.name, type: `Drag and drop · ${itemCount(scene.itemCount)}` })),
        empty: 'Nothing yet. Choose New scene below to build one by drag and drop.',
      },
    ];
  }

  async refreshSaved() {
    this.saved = await listScenes();
    if (this.picker.isOpen) this.picker.render();
  }

  // The header shows the open scene, whichever kind it is.
  showCurrent() {
    if (this.source === 'builtin') {
      const entry = getBuiltInScene(this.builtIn.activeId);
      const place = entry && builtInPlace(entry.id);
      let type = 'Built-in scene · runs in code';
      if (place?.kind === 'line') type = `Production line · ${place.line.stations.length} stations`;
      if (place?.kind === 'station') type = `Station of the ${place.line.name}`;
      if (entry) this.picker.setCurrent({ id: `${BUILT_IN_PREFIX}${entry.id}`, name: entry.name, type });
    } else if (this.source === 'editor' && this.editor.opened) {
      const scene = this.editor.editor.document;
      const kind = isFileScene(scene.id) ? 'Built-in scene' : 'My scene';
      this.picker.setCurrent({ id: scene.id, name: scene.name, type: `${kind} · ${itemCount(scene.items.length)}` });
    }
  }

  setSource(source) {
    this.source = source;
    this.ui.builtInPane.hidden = source !== 'builtin';
    this.ui.editorPane.hidden = source !== 'editor';
  }

  // One thing at a time: opening a scene while another one loads would show both.
  async run(task) {
    if (this.busy) return;
    this.busy = true;
    this.picker.setBusy(true);
    this.view.status.setBusy(true);
    try {
      await task();
    } finally {
      this.view.status.setBusy(false);
      this.picker.setBusy(false);
      this.busy = false;
    }
  }

  // Opens a built-in scene ("builtin:<id>") or a saved scene (its id).
  open(id) {
    return this.run(() => (id.startsWith(BUILT_IN_PREFIX) ? this.openBuiltIn(id.slice(BUILT_IN_PREFIX.length)) : this.openEditor(id)));
  }

  async openBuiltIn(id) {
    this.partEditor.exit();
    this.editor.exit();
    this.setSource('builtin');
    rememberLastScene(`${BUILT_IN_PREFIX}${id}`);
    const opened = await this.builtIn.open(id);
    const editable = opened && isEditableLine(id);
    this.ui.editLine.hidden = !editable;
    this.ui.builtInHint.hidden = Boolean(editable);
    if (opened) this.showCurrent();
    // It couldn't be built (the error is shown): don't leave an empty tab behind.
    else if (this.active) await this.openEditor();
  }

  async openEditor(sceneId = null) {
    this.partEditor.exit();
    this.builtIn.close();
    this.setSource('editor');
    await this.editor.enter(sceneId);
    this.showCurrent();
  }

  // New scene / Open file act on the editor, so it comes forward first.
  withEditor(action) {
    return this.run(async () => {
      if (this.source !== 'editor') await this.openEditor();
      await action();
    });
  }

  // The editor reports changes to the open scene and to the saved list.
  sceneChanged() {
    if (this.source === 'editor') this.showCurrent();
  }

  async enter() {
    this.active = true;
    this.picker.root.hidden = false;
    this.refreshSaved();
    const last = lastSceneId() || DEFAULT_SCENE;
    const gone = (last.startsWith(BUILT_IN_PREFIX) && !getBuiltInScene(last.slice(BUILT_IN_PREFIX.length)))
      || (isFileScene(last) && !SCENE_FILES.some((entry) => entry.id === last));
    await this.open(gone ? DEFAULT_SCENE : last);
  }

  exit() {
    this.active = false;
    this.picker.close();
    this.picker.root.hidden = true;
    this.partEditor.exit();
    this.builtIn.close();
    this.editor.exit();
    this.setSource(null);
  }

  /** The view stands still and the part editor's agent needs the computer: a few frames are enough. */
  get calm() {
    return this.active && this.partEditor.calm;
  }

  update(deltaTime) {
    this.builtIn.update(deltaTime);
    this.partEditor.update();
    this.editor.update(deltaTime);
  }
}
