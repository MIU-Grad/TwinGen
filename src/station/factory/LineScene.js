import * as THREE from 'three';
import { FactoryOverlay } from './FactoryOverlay.js';

// The runtime of a whole production line (the Lubricant factory, the 3D printer line): the line
// itself, the clickable station overlay, and an overview camera when it opens.

// Overview: from the front corner of the line, looking down at a shallow angle. The generic
// framing fits a sphere round the 40 m line, which puts the camera up in the hall's roof trusses;
// fitting the line's own box from a low angle keeps it below the trusses and lamps.
const LINE_VIEW = { azimuth: 50, elevation: 13, margin: 0.94 };

function frameLineOverview(root, camera, controls) {
  const box = new THREE.Box3().setFromObject(root);
  const target = box.getCenter(new THREE.Vector3());
  const azimuth = THREE.MathUtils.degToRad(LINE_VIEW.azimuth);
  const elevation = THREE.MathUtils.degToRad(LINE_VIEW.elevation);
  const back = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
  const right = new THREE.Vector3().crossVectors(back.clone().negate(), new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, back.clone().negate());
  const tanVertical = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * LINE_VIEW.margin;
  const tanHorizontal = tanVertical * camera.aspect;
  // The nearest distance at which every corner of the line's box is inside the view.
  let distance = 0;
  const corner = new THREE.Vector3();
  for (let i = 0; i < 8; i += 1) {
    corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(target);
    const depth = corner.dot(back);
    distance = Math.max(distance, depth + Math.abs(corner.dot(right)) / tanHorizontal, depth + Math.abs(corner.dot(up)) / tanVertical);
  }
  camera.position.copy(target).addScaledVector(back, distance);
  controls.target.copy(target);
  controls.update();
}

/**
 * line: a built line with root, show(robot?), hide, start, reset, setSpeed, update and an
 * `onUpdate(current)` hook where current = { status, running }. overlayConfig: the station cards
 * (FactoryOverlay's default is the Lubricant line's).
 */
export function lineScene(line, { renderer, cameraManager, controls, container }, overlayConfig) {
  const overlay = new FactoryOverlay({ container, camera: cameraManager.camera, controls, domElement: renderer.domElement, factory: line, config: overlayConfig });
  return {
    get root() { return line.root; },
    async show(robot) {
      await line.show(robot);
      // frameObject still sets the zoom limits and clip planes; the overview pose is the line's own.
      cameraManager.frameObject(line.root, controls);
      frameLineOverview(line.root, cameraManager.camera, controls);
      overlay.activate();
    },
    hide() {
      overlay.deactivate();
      line.hide();
    },
    start: () => line.start(),
    reset: () => line.reset(),
    setSpeed: (speed) => line.setSpeed(speed),
    update(delta) {
      line.update(delta);
      overlay.update(delta);
    },
    listen: (report) => { line.onUpdate = (current) => report(current.status, current.running); },
  };
}
