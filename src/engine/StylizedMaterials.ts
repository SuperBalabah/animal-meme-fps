import * as THREE from 'three';

let sharedOutlineMat: THREE.MeshBasicMaterial | null = null;
let sharedClayBump: THREE.CanvasTexture | null = null;

/** Warm charcoal-navy toon silhouette outline material (softer than harsh pure black). */
export function getSharedOutlineMaterial(): THREE.MeshBasicMaterial {
  if (!sharedOutlineMat) {
    sharedOutlineMat = new THREE.MeshBasicMaterial({
      color: '#232638',
      side: THREE.BackSide,
    });
  }
  return sharedOutlineMat;
}

/**
 * Adds a crisp inverted-hull cartoon outline around a mesh.
 * Note: clones geometry reference only (zero extra geometry memory!).
 */
export function addToonOutline(mesh: THREE.Mesh, thickness = 1.045): THREE.Mesh {
  const outline = new THREE.Mesh(mesh.geometry, getSharedOutlineMaterial());
  outline.scale.setScalar(thickness);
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
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

/** Warm terrazzo concrete rooftop pavers with beveled seams & subtle color variation. */
export function createRooftopTileTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ddd7cb';
  ctx.fillRect(0, 0, size, size);

  const tiles = 4;
  const ts = size / tiles;
  const palette = ['#eee9de', '#e9e3d6', '#f2ede3', '#e6dfd1'];

  for (let y = 0; y < tiles; y++) {
    for (let x = 0; x < tiles; x++) {
      const px = x * ts;
      const py = y * ts;
      ctx.fillStyle = palette[(x * 3 + y * 5) % palette.length];
      ctx.fillRect(px + 3, py + 3, ts - 6, ts - 6);

      // Soft top-left bevel highlight
      ctx.strokeStyle = 'rgba(255,255,255,0.52)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(px + 4, py + ts - 5);
      ctx.lineTo(px + 4, py + 4);
      ctx.lineTo(px + ts - 5, py + 4);
      ctx.stroke();

      // Subtle bottom-right recess shadow
      ctx.strokeStyle = 'rgba(130,122,108,0.22)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(px + ts - 4, py + 5);
      ctx.lineTo(px + ts - 4, py + ts - 4);
      ctx.lineTo(px + 5, py + ts - 4);
      ctx.stroke();
    }
  }

  // Subtle terrazzo speckles
  for (let i = 0; i < 1800; i++) {
    const rx = Math.random() * size;
    const ry = Math.random() * size;
    const sz = 1 + Math.random() * 2.6;
    ctx.fillStyle =
      Math.random() > 0.55 ? 'rgba(255,255,255,0.28)' : 'rgba(120,112,98,0.12)';
    ctx.fillRect(rx, ry, sz, sz);
  }

  return finalizeTexture(canvas, 12, 12);
}

/** Crisp 2nd-floor elevated deck tiles (cool slate-mint accent for height readability!). */
export function createDeckTileTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#c2ccd6';
  ctx.fillRect(0, 0, size, size);

  const step = 64;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const alt = ((x + y) / step) % 2 === 0;
      ctx.fillStyle = alt ? '#dfe7ef' : '#d5dfe9';
      ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(x + 2, y + 2, step - 4, 4);
    }
  }
  return finalizeTexture(canvas, 4, 3);
}

/** Warm oak wood planks with grain, board seams, and nail dots. */
export function createWoodPlankTexture(repeatX = 1, repeatY = 2): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const planks = 6;
  const ph = size / planks;
  const tones = ['#df9d52', '#d79246', '#e5a75f', '#cf8940'];

  for (let i = 0; i < planks; i++) {
    const py = i * ph;
    ctx.fillStyle = tones[i % tones.length];
    ctx.fillRect(0, py, size, ph);

    // Subtle horizontal wood grain streaks
    for (let g = 0; g < 14; g++) {
      ctx.fillStyle = g % 2 === 0 ? 'rgba(255,232,190,0.14)' : 'rgba(110,60,18,0.12)';
      ctx.fillRect(0, py + (g * ph) / 14, size, 2);
    }

    // Plank seam
    ctx.fillStyle = 'rgba(88,48,16,0.45)';
    ctx.fillRect(0, py + ph - 3, size, 3);

    // Cute nail heads
    ctx.fillStyle = 'rgba(72,46,28,0.55)';
    [14, size - 14].forEach((nx) => {
      ctx.beginPath();
      ctx.arc(nx, py + ph * 0.28, 3, 0, Math.PI * 2);
      ctx.arc(nx, py + ph * 0.72, 3, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  return finalizeTexture(canvas, repeatX, repeatY);
}

/** Detailed stylized shipping crate with framed border, X-bracing, and paw stencil! */
export function createCrateTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Inner wood slats
  ctx.fillStyle = '#e0a259';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 32) {
    ctx.fillStyle = y % 64 === 0 ? 'rgba(255,232,190,0.18)' : 'rgba(120,66,20,0.09)';
    ctx.fillRect(0, y, size, 30);
    ctx.fillStyle = 'rgba(92,50,15,0.28)';
    ctx.fillRect(0, y + 30, size, 2);
  }

  // Diagonal X-brace
  ctx.strokeStyle = '#c47d34';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(22, 22);
  ctx.lineTo(size - 22, size - 22);
  ctx.moveTo(size - 22, 22);
  ctx.lineTo(22, size - 22);
  ctx.stroke();

  // Outer thick wood frame
  ctx.strokeStyle = '#b46f2b';
  ctx.lineWidth = 26;
  ctx.strokeRect(13, 13, size - 26, size - 26);

  // Subtle dark border trim
  ctx.strokeStyle = 'rgba(72,40,14,0.45)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);
  ctx.strokeRect(26, 26, size - 52, size - 52);

  // Corner metal bolts
  ctx.fillStyle = '#5a4634';
  [
    [16, 16],
    [size - 16, 16],
    [16, size - 16],
    [size - 16, size - 16],
  ].forEach(([x, y]) => {
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
  });

  // Cute coral paw stamp in center
  ctx.fillStyle = 'rgba(255, 248, 232, 0.55)';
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

  return finalizeTexture(canvas, 1, 1);
}

/** Concrete half-barrier with yellow/charcoal diagonal caution stripes. */
export function createBarrierTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Smooth concrete base with vertical AO gradient (darker at bottom)
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#c8d1dc');
  grad.addColorStop(0.75, '#aeb8c4');
  grad.addColorStop(1, '#8c96a4');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Caution stripe band along top
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 12, w, 28);
  ctx.clip();
  ctx.fillStyle = '#ffd43b';
  ctx.fillRect(0, 12, w, 28);
  ctx.fillStyle = '#2b303a';
  for (let x = -40; x < w + 40; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, 40);
    ctx.lineTo(x + 18, 40);
    ctx.lineTo(x + 34, 12);
    ctx.lineTo(x + 16, 12);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Subtle top highlight & bottom trim
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.fillRect(0, 0, w, 5);
  ctx.fillStyle = 'rgba(40,48,60,0.22)';
  ctx.fillRect(0, h - 8, w, 8);

  return finalizeTexture(canvas, 1, 1);
}

/** Stucco parapet wall texture with vertical grounding AO gradient. */
export function createParapetTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#f3efe6');
  grad.addColorStop(0.6, '#e2ddd1');
  grad.addColorStop(1, '#bdb6a7');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 600; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(120,112,96,0.08)';
    ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
  // Subtle panel seam
  ctx.fillStyle = 'rgba(130,122,108,0.22)';
  ctx.fillRect(126, 0, 3, h);
  return finalizeTexture(canvas, 6, 1);
}

/** Cute rooftop AC outdoor unit grill front. */
export function createACGrillTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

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
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#eef4fb';
  ctx.fillRect(0, 0, w, h);

  for (let y = 14; y < h - 12; y += 22) {
    for (let x = 10; x < w - 10; x += 22) {
      const lit = Math.random() > 0.28;
      ctx.fillStyle = lit ? 'rgba(255,244,205,0.72)' : 'rgba(130,165,205,0.45)';
      ctx.fillRect(x, y, 14, 14);
    }
  }
  return finalizeTexture(canvas, 1, 2);
}

/** Adorable glowing cartoon drink vending machine panel! */
export function createVendingMachineTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ff5c4d';
  ctx.fillRect(0, 0, w, h);

  // Cream display window
  ctx.fillStyle = '#fff9ee';
  ctx.fillRect(18, 28, w - 36, 210);
  ctx.strokeStyle = '#d93829';
  ctx.lineWidth = 6;
  ctx.strokeRect(18, 28, w - 36, 210);

  // Drink shelves
  const drinkColors = ['#4dabf7', '#ffd43b', '#2ec4b6', '#ff8a5b', '#a78bfa', '#8d5524'];
  for (let row = 0; row < 3; row++) {
    const sy = 44 + row * 64;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(22, sy + 42, w - 44, 6);
    for (let col = 0; col < 5; col++) {
      ctx.fillStyle = drinkColors[(row * 3 + col) % drinkColors.length];
      ctx.beginPath();
      ctx.roundRect(30 + col * 40, sy + 8, 26, 34, 6);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillRect(34 + col * 40, sy + 12, 6, 22);
    }
  }

  // Control buttons & coin slot
  ctx.fillStyle = '#ffe9e6';
  ctx.fillRect(26, 262, w - 52, 62);
  ctx.fillStyle = '#ff6b35';
  ctx.font = 'bold 26px "Noto Sans TC", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('MEME DRINK', 128, 302);

  // Pickup tray
  ctx.fillStyle = '#2b303a';
  ctx.beginPath();
  ctx.roundRect(26, 368, w - 52, 86, 12);
  ctx.fill();
  ctx.fillStyle = '#475569';
  ctx.fillRect(38, 382, w - 76, 14);

  return finalizeTexture(canvas, 1, 1);
}

/** Coffee takeaway cup cardboard sleeve texture with cute coffee badge. */
export function createCoffeeSleeveTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#8e5a31';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#6f4320';
  for (let x = 0; x < w; x += 12) ctx.fillRect(x, 0, 4, h);
  ctx.fillStyle = '#fff3e2';
  ctx.beginPath();
  ctx.arc(128, 64, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#4a2b14';
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('996', 128, 64);
  return finalizeTexture(canvas, 1, 1);
}

/**
 * Hand-crafted crisp 256×256 vinyl-toy cartoon face texture per character!
 * Applied on a front-facing curved face patch so expressions pop with personality.
 */
export function createFaceDecalTexture(
  style: 'sheep' | 'capybara' | 'panda' | 'rb_bangs' | 'leather_ceo'
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const drawGlossyEye = (cx: number, cy: number, rx: number, ry: number, iris = '#1d202b') => {
    // Soft blush cheek below outer corner
    ctx.fillStyle = 'rgba(255, 130, 140, 0.36)';
    ctx.beginPath();
    ctx.ellipse(cx + (cx < 128 ? -20 : 20), cy + 36, 22, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    // Eye white
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx + 4, ry + 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#202430';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Pupil
    ctx.fillStyle = iris;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 2, rx * 0.72, ry * 0.78, 0, 0, Math.PI * 2);
    ctx.fill();

    // Glossy catchlights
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
    // Cute grumpy brows
    ctx.strokeStyle = '#2f2924';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(56, 86);
    ctx.lineTo(100, 100);
    ctx.moveTo(200, 86);
    ctx.lineTo(156, 100);
    ctx.stroke();
    // Little 'w' sheep nose/mouth
    ctx.strokeStyle = '#5c4636';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(106, 168);
    ctx.quadraticCurveTo(117, 182, 128, 168);
    ctx.quadraticCurveTo(139, 182, 150, 168);
    ctx.stroke();
  } else if (style === 'capybara') {
    // Ultra-iconic deadpan sleepy half-lidded eyes!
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
      // Sleepy heavy eyelid bar
      ctx.fillStyle = '#7c5332';
      ctx.fillRect(cx - 24, 104, 48, 18);
      ctx.strokeStyle = '#2a1d14';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(cx - 24, 121);
      ctx.lineTo(cx + 24, 121);
      ctx.stroke();
    });
    // Calm straight nostrils & flat mouth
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
    // Big plush black oval patches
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

    // Tired eyes inside patches
    [78, 178].forEach((cx) => {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(cx, 128, 14, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1a1d24';
      ctx.beginPath();
      ctx.arc(cx, 130, 7, 0, Math.PI * 2);
      ctx.fill();
      // Heavy "overtime" upper eyelid
      ctx.fillStyle = '#1e222b';
      ctx.fillRect(cx - 18, 114, 36, 12);
    });
    // Cute nose + tiny meh frown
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
    // Melancholy R&B brows
    ctx.strokeStyle = '#1d191e';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(62, 102);
    ctx.lineTo(102, 92);
    ctx.moveTo(154, 92);
    ctx.lineTo(194, 102);
    ctx.stroke();
    // Expressive singing "ooh-ahh" mouth!
    ctx.fillStyle = '#8b2f3c';
    ctx.beginPath();
    ctx.ellipse(128, 184, 18, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#2c1f22';
    ctx.lineWidth = 4;
    ctx.stroke();
  } else {
    // leather_ceo: confident sparkling smile!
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
    // Confident bright smirk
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
  return tex;
}
