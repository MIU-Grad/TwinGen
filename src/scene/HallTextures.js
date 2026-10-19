import * as THREE from 'three';

// Procedural textures for the factory hall, drawn once on canvases (no image files to ship).
// Each covers a fixed real-world size (TILE, in metres), so geometry whose UVs are in
// metres / TILE shows it at true scale. All of them tile without seams.
//
// Kept cheap on purpose (they are drawn on the main thread): soft detail is painted on small
// canvases and scaled up, and grain is a small noise tile used as a pattern, so no full-size
// pixel read-backs or per-pixel loops are needed.

export const TILE = {
  slab: 6, // concrete floor slab between saw cuts
  block: { width: 2.4, height: 1.2 }, // painted concrete block wall
  cladding: 1, // ribbed metal wall/roof panel (one metre across, three ribs)
  slats: 1, // roller door slats (one metre tall)
  window: { width: 1.5, height: 1.4 }, // one window module
};

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return [canvas, canvas.getContext('2d')];
}

// Seeded, so the hall looks the same on every visit.
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// Calls draw at (x, y) and at its copies one tile over, so marks that cross an edge carry on
// from the opposite edge.
function wrapped(width, height, x, y, reach, draw) {
  for (const dx of [-width, 0, width]) {
    for (const dy of [-height, 0, height]) {
      const cx = x + dx;
      const cy = y + dy;
      if (cx + reach < 0 || cx - reach > width || cy + reach < 0 || cy - reach > height) continue;
      draw(cx, cy);
    }
  }
}

// Soft round patches of colour (stains, trowel marks, uneven curing).
function blotches(ctx, width, height, random, { count, minRadius, maxRadius, colors }) {
  for (let i = 0; i < count; i += 1) {
    const x = random() * width;
    const y = random() * height;
    const radius = minRadius + random() * (maxRadius - minRadius);
    const [r, g, b, a] = colors[Math.floor(random() * colors.length)];
    wrapped(width, height, x, y, radius, (cx, cy) => {
      const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      gradient.addColorStop(0, `rgba(${r},${g},${b},${a})`);
      gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = gradient;
      ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    });
  }
}

// Blotches painted on a small canvas and stretched over the target: same look, a fraction of
// the fill work.
function softBlotches(ctx, size, random, smallSize, options) {
  const [small, smallCtx] = makeCanvas(smallSize, smallSize);
  blotches(smallCtx, smallSize, smallSize, random, options);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, 0, 0, size, size);
}

// A small tile of light and dark specks, laid over a surface as a repeating pattern, so
// surfaces never look like flat paint. amount: strongest speck, 0–255.
function grain(ctx, width, height, random, amount) {
  const size = 128;
  const [tile, tileCtx] = makeCanvas(size, size);
  const image = tileCtx.createImageData(size, size);
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const noise = (random() - 0.5) * 2;
    const value = noise > 0 ? 255 : 0;
    data[i] = value;
    data[i + 1] = value;
    data[i + 2] = value;
    data[i + 3] = Math.abs(noise) * amount;
  }
  tileCtx.putImageData(image, 0, 0);
  ctx.fillStyle = ctx.createPattern(tile, 'repeat');
  ctx.fillRect(0, 0, width, height);
}

function toTexture(canvas, { color = true, anisotropy = 1 } = {}) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

// Sealed industrial concrete: mottled grey with aggregate specks, faint tyre marks and saw cuts
// along the slab edges. Returns the colour map and a roughness map (worn paths are smoother).
function concrete(anisotropy) {
  const size = 1024;
  const random = seeded(7);
  const [colorCanvas, color] = makeCanvas(size, size);
  color.fillStyle = '#8e8b86';
  color.fillRect(0, 0, size, size);
  softBlotches(color, size, random, 128, {
    count: 60,
    minRadius: 12,
    maxRadius: 40,
    colors: [[160, 156, 150, 0.14], [112, 108, 102, 0.12], [128, 122, 112, 0.1]],
  });
  softBlotches(color, size, random, 256, {
    count: 260,
    minRadius: 3,
    maxRadius: 11,
    colors: [[170, 166, 160, 0.08], [96, 92, 88, 0.08]],
  });
  // Tyre and pallet-jack marks: long faint arcs.
  color.lineCap = 'round';
  for (let i = 0; i < 14; i += 1) {
    const x = random() * size;
    const y = random() * size;
    const angle = random() * Math.PI * 2;
    const length = 300 + random() * 500;
    const bend = (random() - 0.5) * 220;
    color.strokeStyle = `rgba(52,50,48,${0.025 + random() * 0.035})`;
    color.lineWidth = 6 + random() * 10;
    wrapped(size, size, x, y, length, (cx, cy) => {
      const ex = cx + Math.cos(angle) * length;
      const ey = cy + Math.sin(angle) * length;
      color.beginPath();
      color.moveTo(cx, cy);
      color.quadraticCurveTo((cx + ex) / 2 - Math.sin(angle) * bend, (cy + ey) / 2 + Math.cos(angle) * bend, ex, ey);
      color.stroke();
    });
  }
  grain(color, size, size, random, 22);
  // Aggregate showing through the surface.
  for (let i = 0; i < 2500; i += 1) {
    const shade = random() < 0.5 ? 70 + random() * 30 : 150 + random() * 40;
    color.fillStyle = `rgba(${shade},${shade - 2},${shade - 5},${0.25 + random() * 0.4})`;
    color.fillRect(random() * size, random() * size, 1 + random() * 1.5, 1 + random() * 1.5);
  }
  // Saw-cut joints on every edge of the slab (half on each side, so neighbours meet in one cut).
  color.fillStyle = 'rgba(58,56,53,0.85)';
  color.fillRect(0, 0, size, 2);
  color.fillRect(0, size - 2, size, 2);
  color.fillRect(0, 0, 2, size);
  color.fillRect(size - 2, 0, 2, size);
  color.fillStyle = 'rgba(175,172,166,0.35)';
  color.fillRect(0, 2, size, 1);
  color.fillRect(2, 0, 1, size);

  const roughSize = 256;
  const [roughCanvas, rough] = makeCanvas(roughSize, roughSize);
  rough.fillStyle = 'rgb(150,150,150)';
  rough.fillRect(0, 0, roughSize, roughSize);
  blotches(rough, roughSize, roughSize, random, {
    count: 40,
    minRadius: 20,
    maxRadius: 80,
    colors: [[95, 95, 95, 0.35], [200, 200, 200, 0.25]],
  });
  grain(rough, roughSize, roughSize, random, 30);

  return {
    map: toTexture(colorCanvas, { anisotropy }),
    roughnessMap: toTexture(roughCanvas, { color: false, anisotropy }),
  };
}

// Painted concrete blocks in running bond, mortar joints shaded in.
function blockWall() {
  const width = 512;
  const height = 256;
  const random = seeded(11);
  const columns = 6;
  const rows = 6;
  const blockWidth = width / columns;
  const blockHeight = height / rows;
  const [canvas, ctx] = makeCanvas(width, height);
  ctx.fillStyle = '#9fa3a3';
  ctx.fillRect(0, 0, width, height);
  for (let row = 0; row < rows; row += 1) {
    const shift = row % 2 ? blockWidth / 2 : 0;
    for (let column = -1; column < columns; column += 1) {
      const x = column * blockWidth + shift + 2;
      const y = row * blockHeight + 2;
      const tone = 196 + random() * 14;
      ctx.fillStyle = `rgb(${tone},${tone + 2},${tone + 1})`;
      ctx.fillRect(x, y, blockWidth - 4, blockHeight - 4);
      // Light catches the top edge of each block; the bottom sits in the joint's shadow.
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(x, y, blockWidth - 4, 2);
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(x, y + blockHeight - 6, blockWidth - 4, 2);
    }
  }
  grain(ctx, width, height, random, 18);
  return { map: toTexture(canvas) };
}

// Trapezoidal-rib metal sheet (walls above the blocks, and the roof deck seen from below).
// The ribs run along the texture's v axis, their light and shade painted in.
function cladding() {
  const width = 384;
  const height = 64;
  const random = seeded(23);
  const [canvas, ctx] = makeCanvas(width, height);
  const pitch = width / 3;
  for (let x = 0; x < width; x += 1) {
    const t = (x % pitch) / pitch;
    // Flat pan, lit flank, flat rib crown, shaded flank, flat pan.
    let shade = 214;
    if (t >= 0.3 && t < 0.4) shade = 236;
    else if (t >= 0.4 && t < 0.6) shade = 226;
    else if (t >= 0.6 && t < 0.7) shade = 192;
    ctx.fillStyle = `rgb(${shade},${shade + 1},${shade})`;
    ctx.fillRect(x, 0, 1, height);
  }
  grain(ctx, width, height, random, 10);
  return { map: toTexture(canvas) };
}

// Roller door: horizontal slats, about 10 cm each.
function slats() {
  const width = 32;
  const height = 256;
  const [canvas, ctx] = makeCanvas(width, height);
  const pitch = height / 10;
  for (let y = 0; y < height; y += 1) {
    const t = (y % pitch) / pitch;
    const shade = t < 0.12 ? 140 : Math.round(196 + Math.sin(t * Math.PI) * 24);
    ctx.fillStyle = `rgb(${shade},${shade + 4},${shade + 8})`;
    ctx.fillRect(0, y, width, 1);
  }
  return { map: toTexture(canvas) };
}

// Daylight through a window: bright panes in a dark aluminium frame. Used as both colour and
// emissive map, so the glass glows and the frame doesn't.
function windowPanes() {
  const width = 256;
  const height = 240;
  const [canvas, ctx] = makeCanvas(width, height);
  ctx.fillStyle = '#3a3f44';
  ctx.fillRect(0, 0, width, height);
  const frame = 10;
  const panes = [[frame, frame, width - frame * 2, height * 0.45 - frame * 1.5], [frame, height * 0.45 + frame / 2, width - frame * 2, height * 0.55 - frame * 1.5]];
  panes.forEach(([x, y, w, h]) => {
    const gradient = ctx.createLinearGradient(x, y, x + w * 0.4, y + h);
    gradient.addColorStop(0, '#f4f8fc');
    gradient.addColorStop(0.55, '#dce8f2');
    gradient.addColorStop(1, '#c4d4e2');
    ctx.fillStyle = gradient;
    ctx.fillRect(x, y, w, h);
  });
  return { map: toTexture(canvas) };
}

// One shared set per renderer (anisotropy depends on the GPU).
export function createHallTextures(renderer) {
  const anisotropy = Math.min(renderer?.capabilities.getMaxAnisotropy() ?? 1, 8);
  return {
    concrete: concrete(anisotropy),
    block: blockWall(),
    cladding: cladding(),
    slats: slats(),
    window: windowPanes(),
  };
}
