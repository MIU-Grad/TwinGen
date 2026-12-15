import * as THREE from 'three';
import { getBuiltInScene } from '../station/registry.js';
import { StationRun, budgetFor } from './StationChecks.js';

/*
 * The test address: opens one station at a chosen moment and view, for screenshots and checks.
 *
 *   http://localhost:5173/?station=printer-st2&t=12.5&cam=front
 *
 *   station  a built-in scene id (its manifest id). Only that scene is built.
 *   t        simulated seconds since Start (default 0). The station runs at speed 1 with fixed
 *            steps of 1/30 s, so the same address always shows the same moment.
 *   cam      iso (default) | front | back | left | right | top | focus:<object name>
 *   env      studio | hall (default: whatever the browser used last; the app's default is hall)
 *   seed     makes Math.random repeatable (noise textures), e.g. seed=1
 *   clean    1 hides the header and side panel: the 3D view only
 *
 * The station's clock is held: it moves only when told to, through window.__station:
 *   ready / error          set once the station is open at t (or couldn't be)
 *   time                   simulated seconds since Start
 *   seek(t)                run to time t (going back restarts the cycle)
 *   setView(cam)           one of the cam values above; false if the object isn't found
 *   settled()              resolves once what is on screen is final (loading screen gone, the
 *                          Factory Hall compiled, a frame drawn)
 *   report()               the checks so far (src/verify/StationChecks.js) as plain data
 *   fields()               the sidebar read-out: [[label, text], …]
 *   acceptance(spec)       validates a spec and checks the station against its acceptance
 *                          criteria (src/verify/SpecChecks.js): { validation, results }. It runs
 *                          the cycle from the start and leaves the clock at 0.
 */

/** Camera directions, in the station's own space (+Z is the front). */
export const VIEWS = Object.freeze({
  iso: [1, 0.7, 1],
  front: [0, 0.35, 1],
  back: [0, 0.35, -1],
  left: [-1, 0.35, 0],
  right: [1, 0.35, 0],
  top: [0, 1, 0.02],
});

/** The test address in a page address's query string, or null when there is none. */
export function readTestAddress(search) {
  const params = new URLSearchParams(search);
  const station = params.get('station');
  if (!station) return null;
  const number = (key, fallback) => {
    const value = Number(params.get(key));
    return params.has(key) && Number.isFinite(value) ? value : fallback;
  };
  const env = params.get('env');
  return {
    station,
    t: Math.max(0, number('t', 0)),
    cam: params.get('cam') || 'iso',
    env: env === 'studio' || env === 'hall' ? env : null,
    seed: params.has('seed') ? number('seed', 1) : null,
    clean: params.get('clean') === '1',
  };
}

/** Replaces Math.random with a repeatable generator (mulberry32). */
export function seedRandom(seed) {
  let value = Math.floor(seed) | 0;
  Math.random = () => {
    value = (value + 0x6d2b79f5) | 0;
    let mixed = Math.imul(value ^ (value >>> 15), 1 | value);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Box around the meshes actually drawn (hidden spares and markers left out). */
export function visibleBounds(object) {
  const bounds = new THREE.Box3();
  const box = new THREE.Box3();
  object.updateMatrixWorld(true);
  object.traverseVisible((child) => {
    if (!child.isMesh || !child.geometry) return;
    if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
    bounds.union(box.copy(child.geometry.boundingBox).applyMatrix4(child.matrixWorld));
  });
  return bounds;
}

/**
 * How far from `center`, along `back` (pointing from the box towards the camera), the camera has
 * to be for all 8 corners of `bounds` to fit in its view: tighter than fitting a sphere.
 */
function fitDistance(bounds, center, back, camera) {
  const forward = back.clone().negate();
  const worldUp = Math.abs(forward.y) > 0.99 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(forward, worldUp).normalize();
  const up = new THREE.Vector3().crossVectors(right, forward);
  const tanVertical = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const tanHorizontal = tanVertical * camera.aspect;
  let distance = 0.05;
  const corner = new THREE.Vector3();
  [bounds.min.x, bounds.max.x].forEach((x) => [bounds.min.y, bounds.max.y].forEach((y) => [bounds.min.z, bounds.max.z].forEach((z) => {
    corner.set(x, y, z).sub(center);
    const towardsCamera = corner.dot(back);
    distance = Math.max(distance, towardsCamera + Math.abs(corner.dot(right)) / tanHorizontal, towardsCamera + Math.abs(corner.dot(up)) / tanVertical);
  })));
  return distance;
}

const nextFrame = () => new Promise((resolve) => { requestAnimationFrame(() => resolve()); });

export class StationProbe {
  constructor({ address, sceneTab, cameraManager, controls, environment }) {
    this.address = address;
    this.builtIn = sceneTab.builtIn;
    this.cameraManager = cameraManager;
    this.controls = controls;
    this.environment = environment;
    this.run = null;
    this.hook = {
      id: address.station,
      ready: false,
      error: null,
      time: 0,
      seek: (time) => this.seek(time),
      setView: (cam) => this.setView(cam),
      settled: () => this.settled(),
      report: () => this.run?.report() ?? null,
      fields: () => this.fields(),
      acceptance: (spec) => this.acceptance(spec),
    };
    window.__station = this.hook;
  }

  /** openScene(): opens Scene mode on this station (main.js does it, so it can pick the scene). */
  async start(openScene) {
    const { address, builtIn } = this;
    try {
      if (!getBuiltInScene(address.station)) throw new Error(`There is no station "${address.station}".`);
      if (address.clean) document.body.classList.add('is-test-shot');
      if (address.env) this.environment.setMode(address.env);
      builtIn.held = true;
      await openScene();
      if (builtIn.activeId !== address.station) throw new Error(`Station "${address.station}" did not open (see the console).`);
      this.seek(address.t);
      if (!this.setView(address.cam)) throw new Error(`Unknown view "${address.cam}".`);
      await this.settled();
      this.hook.ready = true;
    } catch (error) {
      this.hook.error = error.message || String(error);
      console.error('Test address:', error);
    }
  }

  get runtime() {
    return this.builtIn.active?.runtime ?? null;
  }

  seek(time) {
    const { runtime } = this;
    if (!runtime) return null;
    if (!this.run || time < this.run.time - 1e-9) {
      if (this.run) runtime.reset();
      this.run = new StationRun(runtime, { budget: budgetFor(runtime) });
    }
    this.run.advanceTo(time);
    this.hook.time = Number(this.run.time.toFixed(3));
    this.builtIn.renderStatus();
    return this.hook.time;
  }

  setView(cam) {
    const root = this.runtime?.root;
    if (!root) return false;
    let target = root;
    let direction = VIEWS[cam];
    if (cam.startsWith('focus:')) {
      target = root.getObjectByName(cam.slice('focus:'.length));
      direction = VIEWS.iso;
    }
    if (!target || !direction) return false;
    root.updateMatrixWorld(true);
    const bounds = visibleBounds(target);
    if (bounds.isEmpty()) return false;
    // Directions are in station space: a station turned inside a line is still seen from its front.
    const turn = root.getWorldQuaternion(new THREE.Quaternion());
    const back = new THREE.Vector3(...direction).normalize().applyQuaternion(turn);
    const { camera } = this.cameraManager;
    const center = bounds.getCenter(new THREE.Vector3());
    const distance = fitDistance(bounds, center, back, camera) * 1.06;
    camera.position.copy(center).addScaledVector(back, distance);
    const radius = bounds.getSize(new THREE.Vector3()).length() / 2;
    camera.near = Math.max(radius / 500, 0.001);
    camera.far = Math.max((distance + radius) * 20, 100);
    camera.updateProjectionMatrix();
    const { controls } = this;
    controls.minDistance = Math.min(controls.minDistance, distance * 0.5);
    controls.maxDistance = Math.max(controls.maxDistance, distance * 2);
    controls.target.copy(center);
    controls.update();
    return true;
  }

  // Polled by the clock, not by frames: drawing one frame in software can take many seconds.
  async settled(timeoutMs = 300_000) {
    const loading = this.builtIn.loading?.root;
    const waitUntil = Date.now() + timeoutMs;
    while (Date.now() < waitUntil) {
      const covered = loading && !loading.hidden;
      const compiling = this.environment.isHall && !this.environment.hallReady;
      if (!covered && !compiling) break;
      await new Promise((resolve) => { setTimeout(resolve, 100); });
    }
    await nextFrame();
    await nextFrame();
    return true;
  }

  // Loaded only when asked for, so the spec validator stays out of the app's own bundle.
  async acceptance(spec) {
    const { runtime } = this;
    if (!runtime) return null;
    const [{ validateSpec }, { runAcceptance }] = await Promise.all([import('../spec/validateSpec.js'), import('./SpecChecks.js')]);
    const validation = validateSpec(spec);
    if (!validation.valid) return { validation, results: [] };
    const restart = () => {
      runtime.reset();
      this.run = null;
    };
    restart();
    try {
      return { validation, results: runAcceptance(runtime, spec, { readStatus: () => runtime.latest?.status }) };
    } finally {
      restart();
      this.seek(0);
    }
  }

  fields() {
    const entry = this.builtIn.active?.entry;
    const status = this.runtime?.latest?.status;
    if (!entry || !status) return [];
    return entry.fields.map(([label, read]) => {
      try {
        return [label, String(read(status) ?? '—')];
      } catch {
        return [label, '—'];
      }
    });
  }
}
