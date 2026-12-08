import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { manifestProblems } from './StationManifest.js';

// The kit handbook (HANDBOOK.md) is what the Station Builder Agent reads instead of the code, so
// these tests keep it honest: every kit export is described, the example station's code in the
// handbook is exactly the code that runs, and that station follows the handbook's own rules.

const KIT = path.dirname(fileURLToPath(import.meta.url));
const EXAMPLE = path.join(KIT, '..', 'examples', 'pick-demo');
const handbook = readFileSync(path.join(KIT, 'HANDBOOK.md'), 'utf8');
const kitFiles = readdirSync(KIT).filter((file) => file.endsWith('.js') && !file.endsWith('.test.js'));
const exampleFiles = readdirSync(EXAMPLE).filter((file) => file.endsWith('.js'));

// Stations draw labels and screens on canvases; Node has none, so hand them a canvas that
// accepts every drawing call and draws nothing.
const context = new Proxy({}, {
  get: (target, key) => (key === 'measureText' ? () => ({ width: 10 }) : key in target ? target[key] : () => {}),
  set: (target, key, value) => { target[key] = value; return true; },
});
globalThis.document ??= { createElement: () => ({ width: 1, height: 1, getContext: () => context }) };

/** Station budget (handbook "Quality bar"): the hand-written stations use 34k–171k triangles. */
const BUDGET = { triangles: 150_000, meshes: 800 };

describe('kit handbook', () => {
  it('describes every kit file and every kit export', () => {
    kitFiles.forEach((file) => expect(handbook, `kit/${file} is not in the handbook`).toContain(`\`${file}\``));
    kitFiles.forEach((file) => {
      const source = readFileSync(path.join(KIT, file), 'utf8');
      [...source.matchAll(/^export (?:async )?(?:function|class|const) (\w+)/gm)].forEach(([, name]) => {
        expect(handbook, `${file} exports ${name}, which the handbook doesn't mention`).toMatch(new RegExp(`\`${name}[\`(]`));
      });
    });
  });

  it('shows the example station exactly as it is in src/station/examples/pick-demo/', () => {
    const blocks = [...handbook.matchAll(/```js\n\/\/ (src\/station\/examples\/pick-demo\/[\w.]+)\n([\s\S]*?)```/g)];
    const shown = blocks.map(([, file]) => path.basename(file)).sort();
    expect(shown).toEqual([...exampleFiles].sort());
    blocks.forEach(([, file, code]) => {
      expect(code, `${file} in the handbook differs from the file`).toBe(readFileSync(path.join(EXAMPLE, path.basename(file)), 'utf8'));
    });
  });
});

describe('example station (pick-demo) follows the handbook rules', () => {
  it('imports only from the kit, its own folder and three', () => {
    exampleFiles.forEach((file) => {
      const source = readFileSync(path.join(EXAMPLE, file), 'utf8');
      [...source.matchAll(/(?:from|import\()\s*'([^']+)'/g)].forEach(([, target]) => {
        const allowed = target === 'three' || /^\.\.\/\.\.\/kit\/\w+\.js$/.test(target) || /^\.\/\w+\.js$/.test(target);
        expect(allowed, `${file} imports ${target}`).toBe(true);
      });
    });
  });

  it('builds, runs its cycle and keeps every check', async () => {
    const { default: manifest } = await import('../examples/pick-demo/manifest.js');
    expect(manifestProblems(manifest)).toEqual([]);

    const scene = new THREE.Scene();
    const runtime = await manifest.create({ scene, renderer: null, cameraManager: null, controls: null });
    let latest = null;
    runtime.listen((status, running) => { latest = { status, running }; });
    runtime.show();
    runtime.setSpeed(1);
    runtime.start();

    const root = runtime.root;
    let triangles = 0;
    let meshes = 0;
    root.traverse((object) => {
      expect(object.name, `unnamed ${object.type} under ${object.parent?.name}`).not.toBe('');
      if (!object.isMesh) return;
      meshes += 1;
      triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3;
    });
    expect(triangles).toBeLessThan(BUDGET.triangles);
    expect(meshes).toBeLessThan(BUDGET.meshes);

    // 120 simulated seconds at 30 frames per second: several parts and at least one tote swap.
    const robot = root.getObjectByName('ScaraRobot');
    const position = new THREE.Vector3();
    for (let frame = 0; frame < 120 * 30; frame += 1) {
      runtime.update(1 / 30);
      if (frame % 15) continue;
      root.traverse((object) => {
        object.getWorldPosition(position);
        expect(Number.isFinite(position.x + position.y + position.z), `${object.name} has an invalid position`).toBe(true);
        if (object.isMesh && object.name === 'Part body') expect(position.y, `${object.parent.name} below the floor`).toBeGreaterThan(0);
      });
    }
    expect(robot).toBeTruthy();
    const { status, running } = latest;
    expect(running).toBe(true);
    expect(status.picked).toBeGreaterThanOrEqual(8);
    expect(status.totes).toBeGreaterThanOrEqual(1);
    manifest.fields.forEach(([label, read]) => {
      const text = String(read(status));
      expect(text, label).not.toMatch(/undefined|NaN/);
    });

    runtime.reset();
    expect(latest.status.picked).toBe(0);
    expect(root.children.some((child) => child.name.startsWith('Part '))).toBe(false);
  });
});
