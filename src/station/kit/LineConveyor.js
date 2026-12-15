import * as THREE from 'three';
import { addMesh, box, cylinder, cylinderGeometry, group, roundedBox } from './Geometry.js';

const BELT_TILE = 0.5;
const RAIL_HEIGHT = 0.07;
const RAIL_WIDTH = 0.03;
const LEG_SPACING = 1.2;
const ARC_PIECES = 8;

/**
 * A flat belt conveyor along a `LinePath` (LineLayout.js): straight pieces and curves, the kind
 * that joins two stations of a line. The product rides loose on the belt and turns with the
 * curves. Built in the frame the path is in (the line's), with the belt top at `beltHeight`.
 *
 *   createLineConveyor({ materials, path, beltHeight, width = 0.4, name = 'LineConveyor' })
 *     → { root, advance(distance) }
 *
 * `advance(distance)` scrolls the straight belts by the distance the products moved.
 */
export function createLineConveyor({ materials, path, beltHeight, width = 0.4, name = 'LineConveyor' }) {
  const root = group(null, name);
  const scrolling = [];
  const half = width / 2;

  path.segments.forEach((segment, index) => {
    const piece = group(root, `${name} piece ${index + 1}`);
    if (segment.kind === 'line') {
      const length = Math.hypot(segment.to[0] - segment.from[0], segment.to[1] - segment.from[1]);
      piece.position.set((segment.from[0] + segment.to[0]) / 2, 0, (segment.from[1] + segment.to[1]) / 2);
      piece.rotation.y = Math.atan2(-(segment.to[1] - segment.from[1]), segment.to[0] - segment.from[0]);
      const belt = materials.belt.clone();
      belt.map = materials.belt.map.clone();
      belt.map.repeat.set(length / BELT_TILE, width / BELT_TILE);
      belt.map.needsUpdate = true;
      scrolling.push(belt);
      box(piece, [length, 0.012, width], [0, beltHeight - 0.006, 0], belt, 'Belt');
      [-1, 1].forEach((side) => {
        roundedBox(piece, [length, RAIL_HEIGHT, RAIL_WIDTH], [0, beltHeight - RAIL_HEIGHT / 2 + 0.012, side * (half + RAIL_WIDTH / 2)], materials.aluminium, 'Side rail', 0.004, 1);
      });
      const legs = Math.max(1, Math.round(length / LEG_SPACING));
      for (let leg = 0; leg < legs; leg += 1) {
        const x = -length / 2 + ((leg + 0.5) * length) / legs;
        addLegs(piece, materials, x, 0, beltHeight, half);
      }
    } else {
      // The belt: a flat ring sector. RingGeometry draws in the XY plane; laid flat (−90° about X)
      // a ring angle θ is the point at heading θ − 90° of the path's curve.
      const { center, radius } = segment;
      piece.position.set(center[0], 0, center[1]);
      const from = Math.min(segment.from, segment.to) + Math.PI / 2;
      const sweep = Math.abs(segment.to - segment.from);
      const ring = new THREE.RingGeometry(radius - half, radius + half, 24, 1, from, sweep);
      const belt = addMesh(piece, ring, materials.belt, 'Curved belt', [0, beltHeight, 0], { castShadow: false });
      belt.rotation.x = -Math.PI / 2;
      // The rails: short straight pieces round the curve, inside and outside.
      for (let n = 0; n < ARC_PIECES; n += 1) {
        const phi = segment.from + ((n + 0.5) / ARC_PIECES) * (segment.to - segment.from);
        [radius - half - RAIL_WIDTH / 2, radius + half + RAIL_WIDTH / 2].forEach((r) => {
          const chord = (2 * r * Math.sin(sweep / ARC_PIECES / 2)) + 0.004;
          const rail = box(piece, [chord, RAIL_HEIGHT, RAIL_WIDTH], [-r * Math.sin(phi), beltHeight - RAIL_HEIGHT / 2 + 0.012, -r * Math.cos(phi)], materials.aluminium, 'Curve rail');
          rail.rotation.y = phi;
        });
      }
      const mid = (segment.from + segment.to) / 2;
      const leg = group(piece, 'Curve support', [-radius * Math.sin(mid), 0, -radius * Math.cos(mid)]);
      leg.rotation.y = mid;
      addLegs(leg, materials, 0, 0, beltHeight, half);
    }
  });

  // End rollers where the belt starts and ends.
  [0, path.length].forEach((s, index) => {
    const at = path.pointAt(s);
    const roller = group(root, index === 0 ? 'Start roller' : 'End roller', [at.x, 0, at.z]);
    roller.rotation.y = at.heading;
    cylinder(roller, 0.03, width + 0.01, [0, beltHeight - 0.03, 0], materials.beltReturn, 'Roller', { axis: 'z', segments: 16 });
  });

  let travelled = 0;
  return {
    root,
    advance(distance) {
      travelled += distance;
      const offset = -(travelled / BELT_TILE) % 1;
      scrolling.forEach((material) => { material.map.offset.x = offset; });
    },
  };
}

/** A pair of legs across the belt at local (x, z), with a tie and levelling feet. */
function addLegs(parent, materials, x, z, beltHeight, half) {
  const legHeight = beltHeight - 0.06;
  box(parent, [0.04, 0.04, half * 2 + RAIL_WIDTH * 2], [x, beltHeight - 0.07, z], materials.aluminium, 'Cross tie');
  [-1, 1].forEach((side) => {
    const lz = z + side * (half + RAIL_WIDTH / 2);
    box(parent, [0.045, legHeight - 0.02, 0.045], [x, legHeight / 2, lz], materials.aluminium, 'Leg');
    addMesh(parent, cylinderGeometry(0.03, 0.012, { segments: 12 }), materials.rubber, 'Levelling foot', [x, 0.006, lz]);
  });
}
