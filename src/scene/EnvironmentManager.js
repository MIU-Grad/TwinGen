import * as THREE from 'three';
import { createHallTextures, TILE } from './HallTextures.js';
import { BAY, buildFactoryHall, createHallMaterials, disposeFactoryHall } from './FactoryHall.js';

// The world around what is shown, switched from the header:
//   Studio: the plain grey backdrop (grey floor, fog and studio lights).
//   Factory Hall: a real-looking factory building (FactoryHall.js) sized around what is shown,
//     with a concrete floor and its own lighting. The camera stays inside it: above the floor,
//     within the walls and under the roof.
// Only the surroundings change; models and stations keep their own materials. Digital Twin View
// still works on top of either one (the hall steps aside while it is on).
//
// Speed notes:
// - The hall lights have exactly the studio's make-up (one ambient, two directional, one of them
//   casting shadows). three.js builds light counts and types into every shader, so any other
//   make-up would recompile every material in the scene on each switch.
// - The building is made only once the size of what is shown is known, rebuilt only when that
//   size changes a lot, and its shaders compile in the background before it appears.

const STORAGE_KEY = 'digital-twin:environment';

export const ENVIRONMENTS = {
  studio: { label: 'Studio', next: 'Factory Hall' },
  hall: { label: 'Factory Hall', next: 'Studio' },
};

const HALL_HAZE = new THREE.Color(0xc4c2bc); // air colour in the hall: fog and anything past it
const MIN_HALL = 24; // metres; a single robot still stands in a proper hall
const MAX_HALL = 240; // beyond this the building stops growing (huge imports poke through)
const MIN_HEIGHT = 9;
const MAX_HEIGHT = 24;
const CLEARANCE = 0.5; // how close the camera may come to a wall or the roof
// The hall is kept while the content fits and the hall is no more than this much too big, so
// moving things about in the scene editor doesn't rebuild it at every step.
const SHRINK_AFTER = 1.6;

function readMode() {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function rememberMode(mode) {
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Not remembered: the next visit starts in the Factory Hall.
  }
}

const fraction = (value) => value - Math.floor(value);

export class EnvironmentManager {
  // studioLights: the studio light group (hidden in the hall, which brings its own).
  // onChange(): the environment was switched; the app refits it to what is shown.
  constructor({ scene, renderer, camera, controls, floor, studioLights, viewManager, toggleButton, modeElement, onChange }) {
    this.scene = scene;
    this.renderer = renderer;
    this.camera = camera;
    this.controls = controls;
    this.floor = floor;
    this.studioLights = studioLights;
    this.viewManager = viewManager;
    this.toggleButton = toggleButton;
    this.modeElement = modeElement;
    this.onChange = onChange;

    this.studio = {
      floor: floor.material,
      background: viewManager.originalBackground.clone(),
      fog: viewManager.originalFog?.color.clone() ?? viewManager.originalBackground.clone(),
    };
    this.lights = this.createHallLights();
    this.hall = null;
    this.hallKey = '';
    this.hallReady = false;
    // Nothing is built until the first fit says how big the hall has to be.
    this.fitted = false;
    this.dims = { width: MIN_HALL, depth: MIN_HALL, height: MIN_HEIGHT };
    this.center = new THREE.Vector3();
    this.eyeHeight = 0.1;
    this.cameraBounds = new THREE.Box3();
    this.targetBounds = new THREE.Box3();
    this.updateBounds();

    this.mode = readMode() === 'studio' ? 'studio' : 'hall';
    this.toggleButton?.addEventListener('click', () => this.toggle());
    this.apply();
  }

  get isHall() {
    return this.mode === 'hall';
  }

  toggle() {
    this.setMode(this.isHall ? 'studio' : 'hall');
  }

  setMode(mode) {
    if (mode === this.mode || !ENVIRONMENTS[mode]) return;
    this.mode = mode;
    rememberMode(mode);
    this.apply();
    this.onChange?.();
  }

  apply() {
    const hall = this.isHall;
    if (hall) this.ensureResources();
    this.viewManager.setFloorMaterial(hall ? this.floorMaterial : this.studio.floor);
    this.viewManager.setBaseColors(hall ? HALL_HAZE : this.studio.background, hall ? HALL_HAZE : this.studio.fog);
    this.studioLights.visible = !hall;
    // Lights first: the hall's shaders are compiled for the lights that are on.
    this.syncVisibility();
    if (hall) {
      if (this.fitted) this.rebuild();
      this.fitFloor();
    }
    this.updateUi();
  }

  // Textures and materials are made the first time the hall is needed.
  ensureResources() {
    if (this.materials) return;
    this.textures = createHallTextures(this.renderer);
    this.materials = createHallMaterials(this.textures);
    const { map, roughnessMap } = this.textures.concrete;
    // Sealed concrete, mostly matte. Built-in scenes add their own soft reflections.
    this.floorMaterial = new THREE.MeshStandardMaterial({ map, roughnessMap, roughness: 1, metalness: 0 });
  }

  createHallLights() {
    const lights = new THREE.Group();
    lights.name = 'FactoryHallLights';
    // Light bounced round the hall off the concrete and the walls.
    const bounce = new THREE.AmbientLight(0xefe9df, 1.75);
    // Daylight from the skylights and the lamps above.
    const key = new THREE.DirectionalLight(0xfff4e4, 2.9);
    key.position.set(3, 12, 2.5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 0.1;
    key.shadow.camera.far = 50;
    key.shadow.camera.left = -15;
    key.shadow.camera.right = 15;
    key.shadow.camera.top = 15;
    key.shadow.camera.bottom = -15;
    key.shadow.bias = -0.0002;
    key.shadow.normalBias = 0.02;
    // Cooler light from the windows along the long walls.
    const windows = new THREE.DirectionalLight(0xdce8f6, 0.9);
    windows.position.set(-4, 6, -9);
    lights.add(bounce, key, windows);
    lights.visible = false;
    this.scene.add(lights);
    return lights;
  }

  // Sizes the hall around root (what is shown). span: its size when it shouldn't be measured.
  // Called after the app's own floor/fog/light fitting, so the hall can widen the floor.
  fit(root, span) {
    const box = root ? new THREE.Box3().setFromObject(root) : new THREE.Box3();
    if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(0, 1, 0), new THREE.Vector3(span || 4, 2, span || 4));
    const size = box.getSize(new THREE.Vector3());
    const across = Math.max(size.x, size.z, Number.isFinite(span) ? span : 0);
    // Room to walk round the line and for the camera to stand back.
    const margin = Math.max(8, across * 0.6);
    const side = (length) => THREE.MathUtils.clamp(Math.ceil((length + margin * 2) / BAY) * BAY, MIN_HALL, MAX_HALL);
    const tallest = Math.max(box.max.y, 0);
    const height = Math.min(Math.max(Math.ceil(Math.max(tallest + 5, across * 0.45)), MIN_HEIGHT), Math.max(MAX_HEIGHT, Math.ceil(tallest + 3)));
    const needed = { width: side(size.x), depth: side(size.z), height };
    this.eyeHeight = THREE.MathUtils.clamp(across * 0.015, 0.02, 0.25);

    if (!this.fitted || !this.stillFits(box, margin, needed)) {
      const center = box.getCenter(new THREE.Vector3());
      this.dims = needed;
      this.center.set(Math.round(center.x), 0, Math.round(center.z));
    }
    this.fitted = true;
    this.updateBounds();
    if (!this.isHall) return;
    this.rebuild();
    this.fitFloor();
  }

  // Whether the current hall can stay: the content (with half the usual margin round it) is
  // inside, it is tall enough, and it isn't far too big.
  stillFits(box, margin, needed) {
    const { width, depth, height } = this.dims;
    const { x, z } = this.center;
    const room = margin / 2;
    const inside = box.min.x - room >= x - width / 2 && box.max.x + room <= x + width / 2
      && box.min.z - room >= z - depth / 2 && box.max.z + room <= z + depth / 2;
    const tooBig = width > needed.width * SHRINK_AFTER || depth > needed.depth * SHRINK_AFTER || height > needed.height * SHRINK_AFTER;
    return inside && height >= needed.height && !tooBig;
  }

  // Rebuilds the building only when its size changed; otherwise it just moves.
  rebuild() {
    const { width, depth, height } = this.dims;
    const key = `${width}x${depth}x${height}`;
    if (key !== this.hallKey || !this.hall) {
      disposeFactoryHall(this.hall);
      const hall = buildFactoryHall(this.dims, this.materials);
      this.hall = hall;
      this.hallKey = key;
      this.hallReady = false;
      hall.visible = false;
      this.scene.add(hall);
      this.compile(hall);
    }
    this.hall.position.copy(this.center);
  }

  // Compiles the hall's shaders without stalling the page (where the browser can), then shows it.
  compile(hall) {
    const ready = () => {
      if (this.hall !== hall) return;
      this.hallReady = true;
      this.syncVisibility();
    };
    if (!this.renderer?.compileAsync) {
      ready();
      return;
    }
    this.renderer.compileAsync(hall, this.camera, this.scene).then(ready, ready);
  }

  // The shared floor covers the whole hall, with the slab joints on the column lines, and the
  // haze is set to the building's size.
  fitFloor() {
    const { width, depth } = this.dims;
    const floorSize = this.floor.geometry.parameters?.width ?? 200;
    const reach = Math.max(Math.abs(this.center.x) + width / 2, Math.abs(this.center.z) + depth / 2) + 4;
    this.floor.scale.setScalar(Math.max(this.floor.scale.x, (reach * 2) / floorSize));
    const span = floorSize * this.floor.scale.x;
    const x0 = this.center.x - width / 2;
    const z0 = this.center.z - depth / 2;
    const { map, roughnessMap } = this.textures.concrete;
    [map, roughnessMap].forEach((texture) => {
      texture.repeat.set(span / TILE.slab, span / TILE.slab);
      // The floor's u runs along +x and v along -z, from its far corner.
      texture.offset.set(-fraction((x0 + span / 2) / TILE.slab), -fraction((-z0 + span / 2) / TILE.slab));
    });
    if (this.scene.fog) {
      const diagonal = Math.hypot(width, depth);
      this.scene.fog.near = diagonal * 0.45;
      this.scene.fog.far = diagonal * 2.6;
    }
  }

  updateBounds() {
    const { width, depth, height } = this.dims;
    const { x, z } = this.center;
    this.cameraBounds.min.set(x - width / 2 + CLEARANCE, this.eyeHeight, z - depth / 2 + CLEARANCE);
    this.cameraBounds.max.set(x + width / 2 - CLEARANCE, height - CLEARANCE, z + depth / 2 - CLEARANCE);
    this.targetBounds.min.set(x - width / 2 + CLEARANCE, 0, z - depth / 2 + CLEARANCE);
    this.targetBounds.max.set(x + width / 2 - CLEARANCE, height - 1, z + depth / 2 - CLEARANCE);
  }

  // The hall and its lights step aside while Digital Twin View is on (it has its own look).
  syncVisibility() {
    const shown = this.isHall && !this.viewManager.isDigitalTwin;
    this.lights.visible = shown;
    if (this.hall) this.hall.visible = shown && this.hallReady;
  }

  // Every frame, after the orbit controls: in the hall the camera can't go under the floor,
  // through a wall or above the roof, however it was moved (orbit, pan, zoom or a camera flight).
  update() {
    this.syncVisibility();
    if (!this.isHall) return;
    const { camera, controls } = this;
    if (this.cameraBounds.containsPoint(camera.position) && this.targetBounds.containsPoint(controls.target)) return;
    controls.target.clamp(this.targetBounds.min, this.targetBounds.max);
    camera.position.clamp(this.cameraBounds.min, this.cameraBounds.max);
    camera.lookAt(controls.target);
  }

  updateUi() {
    const { label, next } = ENVIRONMENTS[this.mode];
    if (this.modeElement) this.modeElement.textContent = label;
    if (this.toggleButton) this.toggleButton.title = `Switch to the ${next} environment`;
  }
}
