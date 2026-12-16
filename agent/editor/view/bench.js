import * as THREE from 'three';
import { openAt } from '../moment.mjs';

/*
 * The page pictures.mjs draws with: one station of a line, alone, at one moment, seen from one
 * side. window.shoot({ line, station, step | time, focus, view, zoom }) → { jpeg, at }
 */
const WIDTH = 880;
const HEIGHT = 660;
const FOV = 32;
const VIEWS = {
  iso: [1, 0.7, 1],
  'iso-left': [-1, 0.7, 1],
  'iso-back': [1, 0.7, -1],
  front: [0, 0.15, 1],
  back: [0, 0.15, -1],
  left: [-1, 0.15, 0],
  right: [1, 0.15, 0],
  top: [0, 1, 0.02],
  below: [0.4, -0.8, 0.9],
};

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(WIDTH, HEIGHT);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.append(renderer.domElement);

function isShown(object) {
  for (let node = object; node; node = node.parent) if (!node.visible) return false;
  return true;
}

function boundsOf(root, names) {
  const bounds = new THREE.Box3();
  const missing = names.filter((name) => {
    const own = new THREE.Box3();
    root.traverse((object) => {
      if (object.name !== name || !isShown(object)) return;
      object.traverseVisible((mesh) => { if (mesh.isMesh) own.union(new THREE.Box3().setFromObject(mesh)); });
    });
    bounds.union(own);
    return own.isEmpty();
  });
  if (missing.length) throw new Error(`Nothing shown at that moment is named ${missing.join(', ')}.`);
  return bounds;
}

window.shoot = async ({ line, station, focus, view, zoom = 1, ...moment }) => {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xb9c3cb);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f94, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(3, 6, 4);
  scene.add(key);

  const { default: manifest } = await import(/* @vite-ignore */ `/${line}/${station}/manifest.js`);
  let last = null;
  const { runtime, at } = await openAt(async () => {
    last?.hide();
    last = await manifest.create({ scene, renderer, cameraManager: null, controls: null });
    let status = {};
    last.listen((now) => { status = now; });
    await last.show();
    return { runtime: last, read: () => status };
  }, moment);

  const { root } = runtime;
  root.updateMatrixWorld(true);
  const bounds = boundsOf(root, focus);
  const centre = bounds.getCenter(new THREE.Vector3());
  const radius = Math.max(bounds.getSize(new THREE.Vector3()).length() / 2, 0.01);
  const camera = new THREE.PerspectiveCamera(FOV, WIDTH / HEIGHT, radius / 50, 60);
  const distance = radius / Math.sin(THREE.MathUtils.degToRad(FOV / 2)) / THREE.MathUtils.clamp(zoom, 0.1, 6);
  camera.position.copy(centre).addScaledVector(new THREE.Vector3(...VIEWS[view]).normalize(), distance);
  camera.lookAt(centre);
  renderer.render(scene, camera);
  const jpeg = renderer.domElement.toDataURL('image/jpeg', 0.85).split(',')[1];
  // The page goes on to the next picture: this station's shapes leave the graphics card.
  root.traverse((object) => object.geometry?.dispose());
  runtime.hide();
  return { jpeg, at };
};
