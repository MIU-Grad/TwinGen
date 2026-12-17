/*
 * The versions of a line being edited, in the 3D view (D46): each is a module of its own in
 * src/station/drafts/, loaded from the dev server and shown in place of the open line, with the
 * same camera and at the same moment of its run, so only the edit differs.
 *
 *   const preview = new LinePreview({ builtIn });      builtIn: the open BuiltInScenes
 *   await preview.show('toy-car-line-sonnet-mj8c-r3')       a version's folder; null is the line as built
 *   preview.forget(folder)                             a discarded version
 *   preview.close()                                    back to the line as built, versions freed
 */
const STEP = 1 / 15;
// A run is caught up in pieces, so the page keeps answering.
const PIECE_MS = 30;

const pause = () => new Promise((resolve) => { setTimeout(resolve); });

function free(runtime) {
  runtime.hide();
  const { root } = runtime;
  root?.traverse((object) => object.geometry?.dispose());
  root?.removeFromParent();
}

export class LinePreview {
  constructor({ builtIn }) {
    this.builtIn = builtIn;
    this.active = builtIn.active;
    this.original = this.active.runtime;
    this.loaded = new Map([[null, this.original]]);
    this.folder = null;
  }

  async load(folder) {
    if (!this.loaded.has(folder)) {
      const { default: manifest } = await import(/* @vite-ignore */ `/src/station/drafts/${folder}/line/manifest.js`);
      // Without the camera: the view stays where the user put it.
      const runtime = await manifest.create({ ...this.builtIn.context, cameraManager: null, controls: null });
      this.builtIn.follow(runtime);
      this.loaded.set(folder, runtime);
    }
    return this.loaded.get(folder);
  }

  async show(folder) {
    if (folder === this.folder) return this.active.runtime;
    const { time } = this.active.runtime;
    const runtime = await this.load(folder);
    if (this.closed) return null;
    await this.builtIn.swap(runtime);
    this.folder = folder;
    await this.catchUp(runtime, time);
    return this.closed ? null : runtime;
  }

  /** Runs a line that was just shown up to `time`; the clock of the page stands still meanwhile. */
  async catchUp(runtime, time) {
    if (!(time > 0)) return;
    const { held } = this.builtIn;
    const speed = runtime.latest?.status.speed ?? 1;
    this.builtIn.held = true;
    runtime.setSpeed(1);
    runtime.start();
    let from = performance.now();
    while (runtime.time < time - STEP / 2 && runtime.latest.running) {
      runtime.update(Math.min(STEP, time - runtime.time));
      if (performance.now() - from < PIECE_MS) continue;
      await pause();
      if (this.closed) return;
      from = performance.now();
    }
    runtime.setSpeed(speed);
    this.builtIn.held = held;
  }

  forget(folder) {
    const runtime = this.loaded.get(folder);
    if (!runtime || folder === this.folder || folder === null) return;
    this.loaded.delete(folder);
    free(runtime);
  }

  /** Not async: whatever comes next (another scene) must find the line as it was opened. */
  close() {
    this.closed = true;
    if (this.folder !== null) void this.builtIn.swap(this.original);
    this.folder = null;
    [...this.loaded.keys()].forEach((folder) => this.forget(folder));
  }
}
