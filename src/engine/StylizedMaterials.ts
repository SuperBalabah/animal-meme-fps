import * as THREE from 'three';

export interface SurfaceTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

const outlineMaterialCache = new Map<number, THREE.ShaderMaterial>();
let sharedClayBump: THREE.CanvasTexture | null = null;
let sharedCoffeeSleeve: THREE.CanvasTexture | null = null;
const faceDecalCache = new Map<string, THREE.CanvasTexture>();

const OUTLINE_COLOR = new THREE.Color('#232638');

/**
 * Computes welded smooth vertex normals averaged across coincident vertex positions
 * so inverted-hull normal extrusion never splits open sharp box/cone corners.
 */
function ensureSmoothNormalAttribute(geometry: THREE.BufferGeometry): void {
  if (geometry.getAttribute('aSmoothNormal')) return;
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();

  const pos = geometry.getAttribute('position');
  const norm = geometry.getAttribute('normal');
  const count = pos.count;

  const accum = new Map<string, [number, number, number]>();
  const keyAt = (i: number): string =>
    `${Math.round(pos.getX(i) * 1000)}_${Math.round(pos.getY(i) * 1000)}_${Math.round(pos.getZ(i) * 1000)}`;

  for (let i = 0; i < count; i++) {
    const key = keyAt(i);
    let entry = accum.get(key);
    if (!entry) {
      entry = [0, 0, 0];
      accum.set(key, entry);
    }
    entry[0] += norm.getX(i);
    entry[1] += norm.getY(i);
    entry[2] += norm.getZ(i);
  }

  const smoothArr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const entry = accum.get(keyAt(i))!;
    const len = Math.hypot(entry[0], entry[1], entry[2]) || 1;
    smoothArr[i * 3] = entry[0] / len;
    smoothArr[i * 3 + 1] = entry[1] / len;
    smoothArr[i * 3 + 2] = entry[2] / len;
  }

  geometry.setAttribute('aSmoothNormal', new THREE.BufferAttribute(smoothArr, 3));
}

/**
 * Shared normal-extrusion toon outline shader material (view-space uniform thickness).
 * Uses Three.js built-in `normalMatrix` (inverse-transpose of modelViewMatrix) so even
 * non-uniformly scaled capsules, bangs, barrels and sleeves keep crisp even outlines.
 */
export function getOutlineMaterial(width = 0.015): THREE.ShaderMaterial {
  // Gracefully map any legacy scale factor (> 0.25) to metric world width
  const metric = width > 0.25 ? Math.min(0.024, Math.max(0.011, (width - 1) * 0.28)) : width;
  const key = Math.round(metric * 1000);
  const existing = outlineMaterialCache.get(key);
  if (existing) return existing;

  const qWidth = key / 1000;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uColor: { value: OUTLINE_COLOR.clone() },
      uOutlineWidth: { value: qWidth },
    },
    vertexShader: `
      attribute vec3 aSmoothNormal;
      uniform float uOutlineWidth;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vec3 mvNormal = normalize(normalMatrix * aSmoothNormal);
        mvPos.xyz += mvNormal * uOutlineWidth;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
      }
    `,
  });
  mat.userData.shared = true;
  outlineMaterialCache.set(key, mat);
  return mat;
}

/**
 * Adds a crisp, uniform-thickness normal-extruded cel outline around a mesh.
 * Shares the original geometry buffer (zero duplicate geometry memory!).
 * @param width Metric extrusion thickness (default ~0.015m; typical range 0.010 - 0.022).
 */
export function addToonOutline(mesh: THREE.Mesh, width = 0.015): THREE.Mesh {
  ensureSmoothNormalAttribute(mesh.geometry);
  const outline = new THREE.Mesh(mesh.geometry, getOutlineMaterial(width));
  outline.castShadow = false;
  outline.receiveShadow = false;
  outline.userData.isOutline = true;
  mesh.add(outline);
  return outline;
}

/** Shared subtle micro-grain bump map giving plastic primitives a soft clay/vinyl feel. */
export function getClayBumpTexture(): THREE.CanvasTexture {
  if (sharedClayBump) return sharedClayBump;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 1600; i++) {
    const v = 110 + Math.floor(Math.random() * 36);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.userData.shared = true;
  sharedClayBump = tex;
  return tex;
}

/** Convenience helper for tactile vinyl/clay toy PBR materials. */
export function toyMat(
  color: string,
  opts?: { roughness?: number; metalness?: number; bump?: boolean; bumpScale?: number }
): THREE.MeshStandardMaterial {
  const useBump = opts?.bump ?? true;
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts?.roughness ?? 0.62,
    metalness: opts?.metalness ?? 0.04,
    bumpMap: useBump ? getClayBumpTexture() : undefined,
    bumpScale: useBump ? (opts?.bumpScale ?? 0.008) : 0,
    envMapIntensity: 0.9,
  });
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function gray(v: number): string {
  const c = Math.max(0, Math.min(255, Math.round(v * 255)));
  return `rgb(${c},${c},${c})`;
}

/**
 * Warm terrazzo concrete rooftop pavers with paired roughness & bump maps:
 * recessed matte grout seams (~0.95) vs gently worn satin paver faces (~0.62-0.78).
 */
export function createRooftopTileTextureSet(repeatX = 12, repeatY = 12): SurfaceTextureSet {
  const size = 512;
  const [cCol, col] = makeCanvas(size, size);
  const [cRgh, rgh] = makeCanvas(size, size);
  const [cBmp, bmp] = makeCanvas(size, size);

  // Grout seams base
  col.fillStyle = '#c8c0b2';
  col.fillRect(0, 0, size, size);
  rgh.fillStyle = gray(0.95);
  rgh.fillRect(0, 0, size, size);
  bmp.fillStyle = gray(0.18);
  bmp.fillRect(0, 0, size, size);

  const tiles = 4;
  const ts = size / tiles;
  const palette = ['#eee9de', '#e8e1d3', '#f2ede3', '#e5ded0'];
  const roughBase = [0.74, 0.68, 0.78, 0.65];

  for (let y = 0; y < tiles; y++) {
    for (let x = 0; x < tiles; x++) {
      const px = x * ts;
      const py = y * ts;
      const idx = (x * 3 + y * 5) % palette.length;

      col.fillStyle = palette[idx];
      col.fillRect(px + 4, py + 4, ts - 8, ts - 8);
      rgh.fillStyle = gray(roughBase[idx]);
      rgh.fillRect(px + 4, py + 4, ts - 8, ts - 8);
      bmp.fillStyle = gray(0.76);
      bmp.fillRect(px + 5, py + 5, ts - 10, ts - 10);

      // Subtle worn center sheen on pavers
      const grad = rgh.createRadialGradient(px + ts / 2, py + ts / 2, 6, px + ts / 2, py + ts / 2, ts * 0.45);
      grad.addColorStop(0, gray(roughBase[idx] - 0.14));
      grad.addColorStop(1, gray(roughBase[idx] + 0.04));
      rgh.fillStyle = grad;
      rgh.fillRect(px + 4, py + 4, ts - 8, ts - 8);

      // Top-left bevel highlight + bottom-right recess
      col.strokeStyle = 'rgba(255,255,255,0.52)';
      col.lineWidth = 3;
      col.beginPath();
      col.moveTo(px + 5, py + ts - 6);
      col.lineTo(px + 5, py + 5);
      col.lineTo(px + ts - 6, py + 5);
      col.stroke();

      col.strokeStyle = 'rgba(120,112,98,0.24)';
      col.lineWidth = 3;
      col.beginPath();
      col.moveTo(px + ts - 5, py + 6);
      col.lineTo(px + ts - 5, py + ts - 5);
      col.lineTo(px + 6, py + ts - 5);
      col.stroke();

      bmp.strokeStyle = gray(0.95);
      bmp.lineWidth = 2;
      bmp.strokeRect(px + 6, py + 6, ts - 12, ts - 12);
    }
  }

  // Terrazzo mineral speckles across albedo, roughness & micro height
  for (let i = 0; i < 2000; i++) {
    const rx = Math.random() * size;
    const ry = Math.random() * size;
    const sz = 1 + Math.random() * 2.6;
    const light = Math.random() > 0.52;
    col.fillStyle = light ? 'rgba(255,255,255,0.3)' : 'rgba(118,110,96,0.14)';
    col.fillRect(rx, ry, sz, sz);
    rgh.fillStyle = light ? gray(0.54) : gray(0.84);
    rgh.fillRect(rx, ry, sz, sz);
    bmp.fillStyle = light ? gray(0.88) : gray(0.62);
    bmp.fillRect(rx, ry, sz, sz);
  }

  return {
    map: finalizeTexture(cCol, repeatX, repeatY, true),
    roughnessMap: finalizeTexture(cRgh, repeatX, repeatY, false),
    bumpMap: finalizeTexture(cBmp, repeatX, repeatY, false),
  };
}

/** Crisp 2nd-floor elevated slate-mint deck tiles with paired roughness & bump maps. */
export function createDeckTileTextureSet(repeatX = 4, repeatY = 3): SurfaceTextureSet {
  const size = 256;
  const [cCol, col] = makeCanvas(size, size);
  const [cRgh, rgh] = makeCanvas(size, size);
  const [cBmp, bmp] = makeCanvas(size, size);

  col.fillStyle = '#9aa8b8';
  col.fillRect(0, 0, size, size);
  rgh.fillStyle = gray(0.92);
  rgh.fillRect(0, 0, size, size);
  bmp.fillStyle = gray(0.16);
  bmp.fillRect(0, 0, size, size);

  const step = 64;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const alt = ((x + y) / step) % 2 === 0;
      col.fillStyle = alt ? '#e2ebf3' : '#d2dde8';
      col.fillRect(x + 2, y + 2, step - 4, step - 4);
      col.fillStyle = 'rgba(255,255,255,0.4)';
      col.fillRect(x + 2, y + 2, step - 4, 4);

      rgh.fillStyle = gray(alt ? 0.56 : 0.66);
      rgh.fillRect(x + 2, y + 2, step - 4, step - 4);

      bmp.fillStyle = gray(alt ? 0.8 : 0.72);
      bmp.fillRect(x + 3, y + 3, step - 6, step - 6);
    }
  }
  for (let i = 0; i < 600; i++) {
    const rx = Math.random() * size;
    const ry = Math.random() * size;
    rgh.fillStyle = Math.random() > 0.5 ? gray(0.5) : gray(0.76);
    rgh.fillRect(rx, ry, 2, 2);
    bmp.fillStyle = Math.random() > 0.5 ? gray(0.86) : gray(0.66);
    bmp.fillRect(rx, ry, 2, 2);
  }

  return {
    map: finalizeTexture(cCol, repeatX, repeatY, true),
    roughnessMap: finalizeTexture(cRgh, repeatX, repeatY, false),
    bumpMap: finalizeTexture(cBmp, repeatX, repeatY, false),
  };
}

/** Warm oak wood planks with grain streaks, recessed plank seams & nail dimples. */
export function createWoodPlankTextureSet(repeatX = 2, repeatY = 1): SurfaceTextureSet {
  const size = 256;
  const [cCol, col] = makeCanvas(size, size);
  const [cRgh, rgh] = makeCanvas(size, size);
  const [cBmp, bmp] = makeCanvas(size, size);

  const planks = 6;
  const ph = size / planks;
  const tones = ['#df9d52', '#d79246', '#e5a75f', '#cf8940'];

  for (let i = 0; i < planks; i++) {
    const py = i * ph;
    col.fillStyle = tones[i % tones.length];
    col.fillRect(0, py, size, ph);
    rgh.fillStyle = gray(0.74 + (i % 2) * 0.05);
    rgh.fillRect(0, py, size, ph);
    bmp.fillStyle = gray(0.68);
    bmp.fillRect(0, py, size, ph);

    for (let g = 0; g < 14; g++) {
      const gy = py + (g * ph) / 14;
      const hi = g % 2 === 0;
      col.fillStyle = hi ? 'rgba(255,232,190,0.16)' : 'rgba(110,60,18,0.14)';
      col.fillRect(0, gy, size, 2);
      rgh.fillStyle = hi ? gray(0.64) : gray(0.84);
      rgh.fillRect(0, gy, size, 2);
      bmp.fillStyle = hi ? gray(0.78) : gray(0.56);
      bmp.fillRect(0, gy, size, 2);
    }

    // Plank seam
    col.fillStyle = 'rgba(82,42,12,0.5)';
    col.fillRect(0, py + ph - 3, size, 3);
    rgh.fillStyle = gray(0.95);
    rgh.fillRect(0, py + ph - 3, size, 3);
    bmp.fillStyle = gray(0.14);
    bmp.fillRect(0, py + ph - 3, size, 3);

    // Nail heads (slightly metallic/smooth)
    [14, size - 14].forEach((nx) => {
      [0.28, 0.72].forEach((fy) => {
        col.fillStyle = 'rgba(66,44,28,0.65)';
        col.beginPath();
        col.arc(nx, py + ph * fy, 3.2, 0, Math.PI * 2);
        col.fill();
        rgh.fillStyle = gray(0.32);
        rgh.beginPath();
        rgh.arc(nx, py + ph * fy, 3.2, 0, Math.PI * 2);
        rgh.fill();
        bmp.fillStyle = gray(0.3);
        bmp.beginPath();
        bmp.arc(nx, py + ph * fy, 3.4, 0, Math.PI * 2);
        bmp.fill();
      });
    });
  }

  return {
    map: finalizeTexture(cCol, repeatX, repeatY, true),
    roughnessMap: finalizeTexture(cRgh, repeatX, repeatY, false),
    bumpMap: finalizeTexture(cBmp, repeatX, repeatY, false),
  };
}

/** Framed shipping crate with X-bracing, paw stencil, raised frame bump & shiny corner bolts. */
export function createCrateTextureSet(): SurfaceTextureSet {
  const size = 256;
  const [cCol, col] = makeCanvas(size, size);
  const [cRgh, rgh] = makeCanvas(size, size);
  const [cBmp, bmp] = makeCanvas(size, size);

  // Inner wood slats
  col.fillStyle = '#e0a259';
  col.fillRect(0, 0, size, size);
  rgh.fillStyle = gray(0.76);
  rgh.fillRect(0, 0, size, size);
  bmp.fillStyle = gray(0.45);
  bmp.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 32) {
    col.fillStyle = y % 64 === 0 ? 'rgba(255,232,190,0.18)' : 'rgba(120,66,20,0.1)';
    col.fillRect(0, y, size, 30);
    col.fillStyle = 'rgba(92,50,15,0.3)';
    col.fillRect(0, y + 30, size, 2);
    rgh.fillStyle = gray(0.92);
    rgh.fillRect(0, y + 30, size, 2);
    bmp.fillStyle = gray(0.2);
    bmp.fillRect(0, y + 30, size, 2);
  }

  // Raised diagonal X-brace
  col.strokeStyle = '#c47d34';
  col.lineWidth = 22;
  col.beginPath();
  col.moveTo(22, 22);
  col.lineTo(size - 22, size - 22);
  col.moveTo(size - 22, 22);
  col.lineTo(22, size - 22);
  col.stroke();

  rgh.strokeStyle = gray(0.84);
  rgh.lineWidth = 22;
  rgh.beginPath();
  rgh.moveTo(22, 22);
  rgh.lineTo(size - 22, size - 22);
  rgh.moveTo(size - 22, 22);
  rgh.lineTo(22, size - 22);
  rgh.stroke();

  bmp.strokeStyle = gray(0.74);
  bmp.lineWidth = 22;
  bmp.beginPath();
  bmp.moveTo(22, 22);
  bmp.lineTo(size - 22, size - 22);
  bmp.moveTo(size - 22, 22);
  bmp.lineTo(22, size - 22);
  bmp.stroke();

  // Raised thick outer wood frame
  col.strokeStyle = '#b46f2b';
  col.lineWidth = 26;
  col.strokeRect(13, 13, size - 26, size - 26);
  rgh.strokeStyle = gray(0.88);
  rgh.lineWidth = 26;
  rgh.strokeRect(13, 13, size - 26, size - 26);
  bmp.strokeStyle = gray(0.92);
  bmp.lineWidth = 26;
  bmp.strokeRect(13, 13, size - 26, size - 26);

  col.strokeStyle = 'rgba(72,40,14,0.45)';
  col.lineWidth = 4;
  col.strokeRect(2, 2, size - 4, size - 4);
  col.strokeRect(26, 26, size - 52, size - 52);

  // Glossy dark metal corner bolts
  [
    [16, 16],
    [size - 16, 16],
    [16, size - 16],
    [size - 16, size - 16],
  ].forEach(([x, y]) => {
    col.fillStyle = '#534538';
    col.beginPath();
    col.arc(x, y, 5.5, 0, Math.PI * 2);
    col.fill();
    rgh.fillStyle = gray(0.28);
    rgh.beginPath();
    rgh.arc(x, y, 5.5, 0, Math.PI * 2);
    rgh.fill();
    bmp.fillStyle = gray(1.0);
    bmp.beginPath();
    bmp.arc(x, y, 5.5, 0, Math.PI * 2);
    bmp.fill();
  });

  // Paw stamp painted slightly glossier than raw wood
  const drawPaw = (ctx: CanvasRenderingContext2D, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(128, 138, 20, 0, Math.PI * 2);
    ctx.fill();
    [
      [102, 108],
      [118, 96],
      [138, 96],
      [154, 108],
    ].forEach(([px, py]) => {
      ctx.beginPath();
      ctx.arc(px, py, 9, 0, Math.PI * 2);
      ctx.fill();
    });
  };
  drawPaw(col, 'rgba(255, 248, 232, 0.62)');
  drawPaw(rgh, gray(0.56));

  return {
    map: finalizeTexture(cCol, 1, 1, true),
    roughnessMap: finalizeTexture(cRgh, 1, 1, false),
    bumpMap: finalizeTexture(cBmp, 1, 1, false),
  };
}

/** Concrete half-barrier with yellow/charcoal diagonal caution stripes (matte concrete + satin paint). */
export function createBarrierTextureSet(): SurfaceTextureSet {
  const w = 256;
  const h = 128;
  const [cCol, col] = makeCanvas(w, h);
  const [cRgh, rgh] = makeCanvas(w, h);
  const [cBmp, bmp] = makeCanvas(w, h);

  const grad = col.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#cad3de');
  grad.addColorStop(0.75, '#aeb8c4');
  grad.addColorStop(1, '#8791a0');
  col.fillStyle = grad;
  col.fillRect(0, 0, w, h);

  rgh.fillStyle = gray(0.88);
  rgh.fillRect(0, 0, w, h);
  bmp.fillStyle = gray(0.52);
  bmp.fillRect(0, 0, w, h);

  // Subtle concrete pores
  for (let i = 0; i < 650; i++) {
    const rx = Math.random() * w;
    const ry = Math.random() * h;
    col.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.14)' : 'rgba(60,70,84,0.14)';
    col.fillRect(rx, ry, 2, 2);
    bmp.fillStyle = Math.random() > 0.5 ? gray(0.65) : gray(0.35);
    bmp.fillRect(rx, ry, 2, 2);
  }

  // Painted yellow/charcoal caution band (slightly smoother paint roughness!)
  col.save();
  col.beginPath();
  col.rect(0, 12, w, 28);
  col.clip();
  col.fillStyle = '#ffd43b';
  col.fillRect(0, 12, w, 28);
  col.fillStyle = '#2b303a';
  for (let x = -40; x < w + 40; x += 32) {
    col.beginPath();
    col.moveTo(x, 40);
    col.lineTo(x + 16, 40);
    col.lineTo(x + 32, 12);
    col.lineTo(x + 16, 12);
    col.closePath();
    col.fill();
  }
  col.restore();

  rgh.fillStyle = gray(0.48);
  rgh.fillRect(0, 12, w, 28);
  bmp.fillStyle = gray(0.72);
  bmp.fillRect(0, 12, w, 28);

  col.fillStyle = 'rgba(255,255,255,0.3)';
  col.fillRect(0, 0, w, 5);
  col.fillStyle = 'rgba(40,48,60,0.25)';
  col.fillRect(0, h - 8, w, 8);
  rgh.fillStyle = gray(0.96);
  rgh.fillRect(0, h - 8, w, 8);

  return {
    map: finalizeTexture(cCol, 1, 1, true),
    roughnessMap: finalizeTexture(cRgh, 1, 1, false),
    bumpMap: finalizeTexture(cBmp, 1, 1, false),
  };
}

/** Stucco parapet wall texture set with vertical AO, rougher bottom damp band & recessed panel seams. */
export function createParapetTextureSet(repeatX = 6, repeatY = 1): SurfaceTextureSet {
  const w = 256;
  const h = 128;
  const [cCol, col] = makeCanvas(w, h);
  const [cRgh, rgh] = makeCanvas(w, h);
  const [cBmp, bmp] = makeCanvas(w, h);

  const grad = col.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#f4f0e7');
  grad.addColorStop(0.6, '#e2ddd1');
  grad.addColorStop(1, '#bab2a3');
  col.fillStyle = grad;
  col.fillRect(0, 0, w, h);

  const rGrad = rgh.createLinearGradient(0, 0, 0, h);
  rGrad.addColorStop(0, gray(0.78));
  rGrad.addColorStop(0.75, gray(0.86));
  rGrad.addColorStop(1, gray(0.96));
  rgh.fillStyle = rGrad;
  rgh.fillRect(0, 0, w, h);

  bmp.fillStyle = gray(0.6);
  bmp.fillRect(0, 0, w, h);

  for (let i = 0; i < 800; i++) {
    const rx = Math.random() * w;
    const ry = Math.random() * h;
    const hi = Math.random() > 0.5;
    col.fillStyle = hi ? 'rgba(255,255,255,0.22)' : 'rgba(120,112,96,0.09)';
    col.fillRect(rx, ry, 2, 2);
    bmp.fillStyle = hi ? gray(0.74) : gray(0.44);
    bmp.fillRect(rx, ry, 2, 2);
  }

  col.fillStyle = 'rgba(126,118,104,0.26)';
  col.fillRect(126, 0, 3, h);
  rgh.fillStyle = gray(0.95);
  rgh.fillRect(126, 0, 3, h);
  bmp.fillStyle = gray(0.18);
  bmp.fillRect(126, 0, 3, h);

  return {
    map: finalizeTexture(cCol, repeatX, repeatY, true),
    roughnessMap: finalizeTexture(cRgh, repeatX, repeatY, false),
    bumpMap: finalizeTexture(cBmp, repeatX, repeatY, false),
  };
}

/** Cute rooftop AC outdoor unit grill front. */
export function createACGrillTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);

  ctx.fillStyle = '#eef3f7';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#c2ccd6';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, size - 8, size - 8);

  // Dark circular fan cavity
  ctx.fillStyle = '#2d3748';
  ctx.beginPath();
  ctx.arc(96, 128, 72, 0, Math.PI * 2);
  ctx.fill();

  // Fan blades
  ctx.fillStyle = '#4a5568';
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.translate(96, 128);
    ctx.rotate((i * Math.PI * 2) / 3 + 0.3);
    ctx.beginPath();
    ctx.ellipse(26, 0, 30, 14, 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Protective white grille rings
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 4;
  [24, 46, 68].forEach((r) => {
    ctx.beginPath();
    ctx.arc(96, 128, r, 0, Math.PI * 2);
    ctx.stroke();
  });

  // Side slats & mini label
  ctx.fillStyle = '#94a3b8';
  for (let y = 78; y < 210; y += 14) {
    ctx.fillRect(184, y, 52, 6);
  }
  ctx.fillStyle = '#ff6b35';
  ctx.fillRect(184, 34, 44, 18);

  return finalizeTexture(canvas, 1, 1);
}

/** Sunlit pastel skyscraper window grid for distant rooftop skyline. */
export function createSkylineWindowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 256);

  ctx.fillStyle = '#eef4fb';
  ctx.fillRect(0, 0, 128, 256);

  for (let y = 14; y < 244; y += 22) {
    for (let x = 10; x < 118; x += 22) {
      const lit = Math.random() > 0.28;
      ctx.fillStyle = lit ? 'rgba(255,244,205,0.72)' : 'rgba(130,165,205,0.45)';
      ctx.fillRect(x, y, 14, 14);
    }
  }
  return finalizeTexture(canvas, 1, 2);
}

/** Adorable glowing cartoon drink vending machine panel! */
export function createVendingMachineTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 512);

  ctx.fillStyle = '#ff5c4d';
  ctx.fillRect(0, 0, 256, 512);

  ctx.fillStyle = '#fff9ee';
  ctx.fillRect(18, 28, 220, 210);
  ctx.strokeStyle = '#d93829';
  ctx.lineWidth = 6;
  ctx.strokeRect(18, 28, 220, 210);

  const drinkColors = ['#4dabf7', '#ffd43b', '#2ec4b6', '#ff8a5b', '#a78bfa', '#8d5524'];
  for (let row = 0; row < 3; row++) {
    const sy = 44 + row * 64;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(22, sy + 42, 212, 6);
    for (let col = 0; col < 5; col++) {
      ctx.fillStyle = drinkColors[(row * 3 + col) % drinkColors.length];
      ctx.beginPath();
      ctx.roundRect(30 + col * 40, sy + 8, 26, 34, 6);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillRect(34 + col * 40, sy + 12, 6, 22);
    }
  }

  ctx.fillStyle = '#ffe9e6';
  ctx.fillRect(26, 262, 204, 62);
  ctx.fillStyle = '#ff6b35';
  ctx.font = 'bold 26px "Noto Sans TC", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('MEME DRINK', 128, 302);

  ctx.fillStyle = '#2b303a';
  ctx.beginPath();
  ctx.roundRect(26, 368, 204, 86, 12);
  ctx.fill();
  ctx.fillStyle = '#475569';
  ctx.fillRect(38, 382, 180, 14);

  return finalizeTexture(canvas, 1, 1);
}

/** Shared cached coffee takeaway cup cardboard sleeve texture with cute `996` badge. */
export function getCoffeeSleeveTexture(): THREE.CanvasTexture {
  if (sharedCoffeeSleeve) return sharedCoffeeSleeve;
  const [canvas, ctx] = makeCanvas(256, 128);
  ctx.fillStyle = '#8e5a31';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#6f4320';
  for (let x = 0; x < 256; x += 12) ctx.fillRect(x, 0, 4, 128);
  ctx.fillStyle = '#fff3e2';
  ctx.beginPath();
  ctx.arc(128, 64, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#4a2b14';
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('996', 128, 64);
  const tex = finalizeTexture(canvas, 1, 1);
  tex.userData.shared = true;
  sharedCoffeeSleeve = tex;
  return tex;
}

/** Shared cached 256×256 vinyl-toy cartoon face decal texture per character. */
export function getFaceDecalTexture(
  style: 'sheep' | 'capybara' | 'panda' | 'rb_bangs' | 'leather_ceo'
): THREE.CanvasTexture {
  const cached = faceDecalCache.get(style);
  if (cached) return cached;

  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  const drawGlossyEye = (cx: number, cy: number, rx: number, ry: number, iris = '#1d202b') => {
    ctx.fillStyle = 'rgba(255, 130, 140, 0.36)';
    ctx.beginPath();
    ctx.ellipse(cx + (cx < 128 ? -20 : 20), cy + 36, 22, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx + 4, ry + 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#202430';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = iris;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 2, rx * 0.72, ry * 0.78, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx - rx * 0.28, cy - ry * 0.28, rx * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx + rx * 0.25, cy + ry * 0.28, rx * 0.12, 0, Math.PI * 2);
    ctx.fill();
  };

  if (style === 'sheep') {
    drawGlossyEye(80, 126, 20, 22);
    drawGlossyEye(176, 126, 20, 22);
    ctx.strokeStyle = '#2f2924';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(56, 86);
    ctx.lineTo(100, 100);
    ctx.moveTo(200, 86);
    ctx.lineTo(156, 100);
    ctx.stroke();
    ctx.strokeStyle = '#5c4636';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(106, 168);
    ctx.quadraticCurveTo(117, 182, 128, 168);
    ctx.quadraticCurveTo(139, 182, 150, 168);
    ctx.stroke();
  } else if (style === 'capybara') {
    ctx.fillStyle = 'rgba(255, 130, 120, 0.25)';
    ctx.beginPath();
    ctx.ellipse(54, 154, 22, 11, 0, 0, Math.PI * 2);
    ctx.ellipse(202, 154, 22, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    [76, 180].forEach((cx) => {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(cx, 122, 20, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1f1914';
      ctx.beginPath();
      ctx.ellipse(cx, 124, 12, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#7c5332';
      ctx.fillRect(cx - 24, 104, 48, 18);
      ctx.strokeStyle = '#2a1d14';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(cx - 24, 121);
      ctx.lineTo(cx + 24, 121);
      ctx.stroke();
    });
    ctx.fillStyle = '#3d281a';
    ctx.beginPath();
    ctx.ellipse(110, 156, 7, 10, -0.3, 0, Math.PI * 2);
    ctx.ellipse(146, 156, 7, 10, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3d281a';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(100, 186);
    ctx.lineTo(156, 186);
    ctx.stroke();
  } else if (style === 'panda') {
    ctx.fillStyle = '#1e222b';
    ctx.save();
    ctx.translate(78, 128);
    ctx.rotate(-0.22);
    ctx.beginPath();
    ctx.ellipse(0, 0, 36, 28, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(178, 128);
    ctx.rotate(0.22);
    ctx.beginPath();
    ctx.ellipse(0, 0, 36, 28, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    [78, 178].forEach((cx) => {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(cx, 128, 14, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1a1d24';
      ctx.beginPath();
      ctx.arc(cx, 130, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1e222b';
      ctx.fillRect(cx - 18, 114, 36, 12);
    });
    ctx.fillStyle = '#1e222b';
    ctx.beginPath();
    ctx.ellipse(128, 160, 16, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#1e222b';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(108, 188);
    ctx.quadraticCurveTo(128, 180, 148, 188);
    ctx.stroke();
  } else if (style === 'rb_bangs') {
    drawGlossyEye(82, 130, 18, 20);
    drawGlossyEye(174, 130, 18, 20);
    ctx.strokeStyle = '#1d191e';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(62, 102);
    ctx.lineTo(102, 92);
    ctx.moveTo(154, 92);
    ctx.lineTo(194, 102);
    ctx.stroke();
    ctx.fillStyle = '#8b2f3c';
    ctx.beginPath();
    ctx.ellipse(128, 184, 18, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#2c1f22';
    ctx.lineWidth = 4;
    ctx.stroke();
  } else {
    drawGlossyEye(82, 124, 17, 18, '#262933');
    drawGlossyEye(174, 124, 17, 18, '#262933');
    ctx.strokeStyle = '#6c727c';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(62, 92);
    ctx.quadraticCurveTo(82, 82, 102, 90);
    ctx.moveTo(154, 90);
    ctx.quadraticCurveTo(174, 82, 194, 92);
    ctx.stroke();
    ctx.strokeStyle = '#3b2820';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(96, 174);
    ctx.quadraticCurveTo(130, 198, 162, 170);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData.shared = true;
  faceDecalCache.set(style, tex);
  return tex;
}

/** Disposes a non-shared texture safely (used by component cleanup). */
export function disposeOwnedMaterialTextures(mat: THREE.Material): void {
  for (const val of Object.values(mat)) {
    if (val && typeof val === 'object' && 'isTexture' in val) {
      const tex = val as THREE.Texture;
      if (!tex.userData?.shared) tex.dispose();
    }
  }
}

/** Explicit cleanup of module-level cached shared textures/materials on app unload. */
export function disposeSharedStylizedResources(): void {
  outlineMaterialCache.forEach((m) => m.dispose());
  outlineMaterialCache.clear();
  if (sharedClayBump) {
    sharedClayBump.dispose();
    sharedClayBump = null;
  }
  if (sharedCoffeeSleeve) {
    sharedCoffeeSleeve.dispose();
    sharedCoffeeSleeve = null;
  }
  faceDecalCache.forEach((t) => t.dispose());
  faceDecalCache.clear();
}
