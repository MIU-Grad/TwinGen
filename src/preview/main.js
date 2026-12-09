// The Station Builder's 3D preview (station-preview.html, shown in a frame on the Build step): one
// station draft, compiled by the server into src/station/generated/_preview-<run>/, built with the
// same library runtime as the twin and played on a loop. ?src= names the file; only preview files
// are loaded.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CameraManager } from '../scene/CameraManager.js';
import { RendererManager } from '../scene/RendererManager.js';
import { LightingManager } from '../scene/LightingManager.js';
import { fitEnvironment } from '../scene/fitEnvironment.js';
import { libraryStation } from '../station/library/runtime/LibraryStation.js';
import './preview.css';

const PREVIEW = /^\/src\/station\/generated\/_preview-[a-f0-9]{12}\/p-[a-f0-9]{12}\.js$/;
const $ = (selector) => document.querySelector(selector);
const words = (value) => String(value ?? '').replace(/_/g, ' ');

const container = $('#viewport');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x15181c);
scene.fog = new THREE.Fog(0x15181c, 30, 100);
const cameraManager = new CameraManager(container);
const rendererManager = new RendererManager(container);
const controls = new OrbitControls(cameraManager.camera, rendererManager.renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.screenSpacePanning = true;
const lights = new LightingManager().createLights();
scene.add(lights);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 0.9, metalness: 0.04 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const grid = new THREE.GridHelper(200, 200, 0x00c1b6, 0x2a3036);
grid.material.transparent = true;
grid.material.opacity = 0.35;
scene.add(grid);

const cover = (text, failed = false) => {
  $('[data-cover-text]').textContent = text;
  $('[data-cover]').classList.toggle('is-error', failed);
  $('[data-cover]').hidden = false;
};

let runtime = null;
let speed = 1;
let again = 0;
let played = false;
let isRunning = false;

async function open() {
  const src = new URLSearchParams(window.location.search).get('src') ?? '';
  if (!PREVIEW.test(src)) return cover('There is no station to show here.', true);
  try {
    const module = await import(/* @vite-ignore */ src);
    runtime = await libraryStation(module, { scene, renderer: rendererManager.renderer, cameraManager, controls });
    runtime.listen(report);
    runtime.show();
    fitEnvironment({ model: runtime.root, scene, floor, grid, lightGroups: [lights] });
    cameraManager.frameObject(runtime.root, controls);
    runtime.setSpeed(speed);
    runtime.start();
    $('[data-cover]').hidden = true;
    $('[data-hud]').hidden = false;
  } catch (error) {
    console.error('The station preview could not be built.', error);
    cover(`The station could not be shown: ${error.message || 'unknown error'}`, true);
  }
}

// The status read-out, and the loop: when a cycle ends, the next unit starts after a short pause.
function report(status, running) {
  $('[data-state]').textContent = words(status.state) || 'Ready';
  $('[data-step]').textContent = status.step ? String(status.step) : '';
  $('[data-count]').textContent = Number.isFinite(status.completed) ? `${status.completed} done` : '';
  $('[data-play]').textContent = running ? 'Replay' : 'Play';
  if (running) played = true;
  isRunning = running;
  if (!running && played && runtime && !again) again = window.setTimeout(() => { again = 0; if (!isRunning) runtime.start(); }, 1600);
}

$('[data-play]').addEventListener('click', () => {
  if (!runtime) return;
  window.clearTimeout(again);
  again = 0;
  runtime.reset();
  runtime.start();
});
$('[data-speed]').addEventListener('click', (event) => {
  speed = speed === 1 ? 2 : speed === 2 ? 4 : 1;
  event.currentTarget.textContent = `${speed}×`;
  runtime?.setSpeed(speed);
});

window.addEventListener('resize', () => {
  cameraManager.updateAspectRatio();
  rendererManager.resize(container);
});

const timer = new THREE.Timer();
timer.connect(document);
function render(timestamp) {
  timer.update(timestamp);
  runtime?.update(Math.min(timer.getDelta(), 0.1));
  controls.update();
  rendererManager.renderer.render(scene, cameraManager.camera);
  requestAnimationFrame(render);
}
render();
void open();
