import * as THREE from 'three';
import { PhysicsWorld, Ramp } from '../engine/Physics';

export interface ArenaResult {
  group: THREE.Group;
  physics: PhysicsWorld;
  spawnPoints: THREE.Vector3[];
  pickFarthestSpawn: (enemyPositions: THREE.Vector3[]) => THREE.Vector3;
  arenaSize: number;
}

const ARENA_SIZE = 48;
const HALF = ARENA_SIZE / 2;
const PLATFORM_Y = 3.2;

function createConcreteTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ece9e1';
  ctx.fillRect(0, 0, size, size);

  // Subtle tile seams for crisp motion reference
  ctx.strokeStyle = 'rgba(130, 128, 120, 0.28)';
  ctx.lineWidth = 3;
  const step = 64;
  for (let i = 0; i <= size; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Gentle clay speckle
  for (let i = 0; i < 650; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 1 + Math.random() * 2;
    ctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(140,136,125,0.12)';
    ctx.fillRect(x, y, r, r);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(12, 12);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWoodTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#d99b52';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 32) {
    ctx.fillStyle = y % 64 === 0 ? 'rgba(255,220,165,0.16)' : 'rgba(120,70,25,0.1)';
    ctx.fillRect(0, y, 256, 30);
    ctx.fillStyle = 'rgba(95,55,20,0.35)';
    ctx.fillRect(0, y + 30, 256, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function addBoxMeshAndCollider(
  group: THREE.Group,
  physics: PhysicsWorld,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  material: THREE.Material,
  tag?: string,
  receiveShadow = true,
  castShadow = true
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(cx, cy, cz);
  mesh.receiveShadow = receiveShadow;
  mesh.castShadow = castShadow;
  group.add(mesh);

  physics.addBox({
    minX: cx - w / 2,
    maxX: cx + w / 2,
    minY: cy - h / 2,
    maxY: cy + h / 2,
    minZ: cz - d / 2,
    maxZ: cz + d / 2,
    tag,
  });
  return mesh;
}

function addRampMeshAndCollider(
  group: THREE.Group,
  physics: PhysicsWorld,
  ramp: Ramp,
  woodMat: THREE.Material,
  sideMat: THREE.Material
): void {
  const w = ramp.maxX - ramp.minX;
  const d = ramp.maxZ - ramp.minZ;
  const rise = ramp.yEnd - ramp.yStart;

  const isX = ramp.dir === '+x' || ramp.dir === '-x';
  const run = isX ? w : d;
  const slopeLen = Math.hypot(run, rise);
  const angle = Math.atan2(rise, run);

  const deckGeo = isX
    ? new THREE.BoxGeometry(slopeLen, 0.24, d)
    : new THREE.BoxGeometry(w, 0.24, slopeLen);
  const deck = new THREE.Mesh(deckGeo, woodMat);
  deck.position.set(
    (ramp.minX + ramp.maxX) / 2,
    (ramp.yStart + ramp.yEnd) / 2 - 0.12,
    (ramp.minZ + ramp.maxZ) / 2
  );
  if (ramp.dir === '+x') deck.rotation.z = angle;
  if (ramp.dir === '-x') deck.rotation.z = -angle;
  if (ramp.dir === '+z') deck.rotation.x = -angle;
  if (ramp.dir === '-z') deck.rotation.x = angle;
  deck.castShadow = true;
  deck.receiveShadow = true;
  group.add(deck);

  // Side support wedge (visual solid feel underneath)
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(run, 0);
  shape.lineTo(run, rise);
  shape.closePath();

  const wedgeGeo = new THREE.ExtrudeGeometry(shape, {
    depth: isX ? d - 0.2 : w - 0.2,
    bevelEnabled: false,
  });
  const wedge = new THREE.Mesh(wedgeGeo, sideMat);
  if (ramp.dir === '+x') {
    wedge.position.set(ramp.minX, ramp.yStart, ramp.minZ + 0.1);
  } else if (ramp.dir === '-x') {
    wedge.rotation.y = Math.PI;
    wedge.position.set(ramp.maxX, ramp.yStart, ramp.maxZ - 0.1);
  } else if (ramp.dir === '+z') {
    wedge.rotation.y = -Math.PI / 2;
    wedge.position.set(ramp.maxX - 0.1, ramp.yStart, ramp.minZ);
  } else {
    wedge.rotation.y = Math.PI / 2;
    wedge.position.set(ramp.minX + 0.1, ramp.yStart, ramp.maxZ);
  }
  wedge.castShadow = true;
  wedge.receiveShadow = true;
  group.add(wedge);

  physics.addRamp(ramp);
}

export function buildRooftopArena(): ArenaResult {
  const group = new THREE.Group();
  group.name = 'RooftopArena';
  const physics = new PhysicsWorld();

  const concreteTex = createConcreteTexture();
  const woodTex = createWoodTexture();

  const floorMat = new THREE.MeshStandardMaterial({
    map: concreteTex,
    roughness: 0.92,
    metalness: 0.02,
  });
  const platformMat = new THREE.MeshStandardMaterial({
    color: '#d9dfe6',
    roughness: 0.85,
    metalness: 0.04,
  });
  const parapetMat = new THREE.MeshStandardMaterial({
    color: '#c7cfd8',
    roughness: 0.88,
    metalness: 0.05,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: '#ff8a5b',
    roughness: 0.72,
    metalness: 0.04,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    roughness: 0.82,
    metalness: 0.02,
  });
  const railMat = new THREE.MeshStandardMaterial({
    color: '#465468',
    roughness: 0.5,
    metalness: 0.35,
  });
  const supportMat = new THREE.MeshStandardMaterial({
    color: '#b8844c',
    roughness: 0.86,
  });

  // Main rooftop slab (y = 0 top surface)
  addBoxMeshAndCollider(
    group,
    physics,
    0,
    -1,
    0,
    ARENA_SIZE,
    2,
    ARENA_SIZE,
    floorMat,
    'floor',
    true,
    false
  );

  // Playful central plaza painted ring
  const plazaRing = new THREE.Mesh(
    new THREE.RingGeometry(5.5, 6.2, 32),
    new THREE.MeshBasicMaterial({ color: '#ff8a5b', side: THREE.DoubleSide })
  );
  plazaRing.rotation.x = -Math.PI / 2;
  plazaRing.position.y = 0.015;
  group.add(plazaRing);

  // Perimeter parapet walls (visible low wall + taller invisible boundary so players stay inside)
  const parapetH = 1.25;
  const parapetT = 0.9;
  addBoxMeshAndCollider(group, physics, 0, parapetH / 2, -HALF + parapetT / 2, ARENA_SIZE, parapetH, parapetT, parapetMat, 'wall');
  addBoxMeshAndCollider(group, physics, 0, parapetH / 2, HALF - parapetT / 2, ARENA_SIZE, parapetH, parapetT, parapetMat, 'wall');
  addBoxMeshAndCollider(group, physics, -HALF + parapetT / 2, parapetH / 2, 0, parapetT, parapetH, ARENA_SIZE - parapetT * 2, parapetMat, 'wall');
  addBoxMeshAndCollider(group, physics, HALF - parapetT / 2, parapetH / 2, 0, parapetT, parapetH, ARENA_SIZE - parapetT * 2, parapetMat, 'wall');

  // Accent parapet top caps
  const capGeoNS = new THREE.BoxGeometry(ARENA_SIZE, 0.14, parapetT + 0.16);
  const capN = new THREE.Mesh(capGeoNS, stripeMat);
  capN.position.set(0, parapetH + 0.07, -HALF + parapetT / 2);
  const capS = capN.clone();
  capS.position.z = HALF - parapetT / 2;
  group.add(capN, capS);

  const capGeoEW = new THREE.BoxGeometry(parapetT + 0.16, 0.14, ARENA_SIZE);
  const capW = new THREE.Mesh(capGeoEW, stripeMat);
  capW.position.set(-HALF + parapetT / 2, parapetH + 0.07, 0);
  const capE = capW.clone();
  capE.position.x = HALF - parapetT / 2;
  group.add(capW, capE);

  // Invisible upper boundary walls
  const boundH = 7;
  physics.addBox({ minX: -HALF, maxX: HALF, minY: parapetH, maxY: boundH, minZ: -HALF - 0.5, maxZ: -HALF + 0.3, tag: 'bound' });
  physics.addBox({ minX: -HALF, maxX: HALF, minY: parapetH, maxY: boundH, minZ: HALF - 0.3, maxZ: HALF + 0.5, tag: 'bound' });
  physics.addBox({ minX: -HALF - 0.5, maxX: -HALF + 0.3, minY: parapetH, maxY: boundH, minZ: -HALF, maxZ: HALF, tag: 'bound' });
  physics.addBox({ minX: HALF - 0.3, maxX: HALF + 0.5, minY: parapetH, maxY: boundH, minZ: -HALF, maxZ: HALF, tag: 'bound' });

  // Safety corner pipes (decorative, keeps sightlines bright)
  const railPosts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.06, 1.0, 8), railMat, 16);
  const dummy = new THREE.Object3D();
  let postIdx = 0;
  for (const z of [-HALF + 0.45, HALF - 0.45]) {
    for (let x = -18; x <= 18; x += 12) {
      dummy.position.set(x, parapetH + 0.55, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      railPosts.setMatrixAt(postIdx++, dummy.matrix);
    }
  }
  for (const x of [-HALF + 0.45, HALF - 0.45]) {
    for (let z = -18; z <= 18; z += 12) {
      dummy.position.set(x, parapetH + 0.55, z);
      dummy.updateMatrix();
      railPosts.setMatrixAt(postIdx++, dummy.matrix);
    }
  }
  railPosts.instanceMatrix.needsUpdate = true;
  group.add(railPosts);

  // Two 2nd-floor elevated rooftop platforms (NW & SE)
  // Platform A (NW)
  addBoxMeshAndCollider(
    group,
    physics,
    -11.5,
    PLATFORM_Y / 2,
    -13,
    13,
    PLATFORM_Y,
    9,
    platformMat,
    'platform_nw'
  );
  // Platform A wood ramp climbing from east (-5 -> +3) going west (-x)
  addRampMeshAndCollider(
    group,
    physics,
    {
      minX: -5,
      maxX: 3.5,
      minZ: -15.2,
      maxZ: -10.8,
      yStart: 0,
      yEnd: PLATFORM_Y,
      dir: '-x',
    },
    woodMat,
    supportMat
  );

  // Platform B (SE)
  addBoxMeshAndCollider(
    group,
    physics,
    11.5,
    PLATFORM_Y / 2,
    13,
    13,
    PLATFORM_Y,
    9,
    platformMat,
    'platform_se'
  );
  // Platform B wood ramp climbing from west (-3.5 -> +5) going east (+x)
  addRampMeshAndCollider(
    group,
    physics,
    {
      minX: -3.5,
      maxX: 5,
      minZ: 10.8,
      maxZ: 15.2,
      yStart: 0,
      yEnd: PLATFORM_Y,
      dir: '+x',
    },
    woodMat,
    supportMat
  );

  // Side flanking alley wall (creates neat flank lane on the East side)
  addBoxMeshAndCollider(
    group,
    physics,
    17.5,
    2.1,
    -5.5,
    1.1,
    4.2,
    11,
    new THREE.MeshStandardMaterial({ color: '#e5dcd1', roughness: 0.9 }),
    'alley_wall'
  );
  // Subtle accent banner on alley wall
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(1.18, 0.55, 11.1),
    new THREE.MeshStandardMaterial({ color: '#2ec4b6', roughness: 0.65 })
  );
  banner.position.set(17.5, 3.6, -5.5);
  group.add(banner);

  // --- Instanced wooden crates (cover & jumpable props) ---
  const crateSpecs: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [
    // Central combat plaza
    { x: -3.4, y: 0.7, z: -2.6, sx: 1.5, sy: 1.4, sz: 1.5 },
    { x: -3.4, y: 0.7, z: -1.0, sx: 1.4, sy: 1.4, sz: 1.4 },
    { x: 3.4, y: 0.7, z: 2.6, sx: 1.5, sy: 1.4, sz: 1.5 },
    { x: 3.4, y: 0.7, z: 1.0, sx: 1.4, sy: 1.4, sz: 1.4 },
    { x: 0, y: 0.65, z: 0, sx: 2.2, sy: 1.3, sz: 2.2 },
    // Climb steps near NW platform
    { x: -16.8, y: 0.65, z: -5.6, sx: 1.9, sy: 1.3, sz: 1.9 },
    { x: -14.2, y: 1.1, z: -7.5, sx: 1.9, sy: 2.2, sz: 1.9 },
    // Climb steps near SE platform
    { x: 16.8, y: 0.65, z: 5.6, sx: 1.9, sy: 1.3, sz: 1.9 },
    { x: 14.2, y: 1.1, z: 7.5, sx: 1.9, sy: 2.2, sz: 1.9 },
    // Flank alley cover
    { x: 20.5, y: 0.7, z: -9.5, sx: 1.5, sy: 1.4, sz: 1.5 },
    { x: 20.5, y: 0.7, z: -1.0, sx: 1.5, sy: 1.4, sz: 1.5 },
    // Opposite flank cover
    { x: -17.5, y: 0.75, z: 8.5, sx: 1.7, sy: 1.5, sz: 1.7 },
    { x: -15.6, y: 0.65, z: 10.2, sx: 1.4, sy: 1.3, sz: 1.4 },
    // Upper platform crates
    { x: -14.8, y: PLATFORM_Y + 0.65, z: -15.6, sx: 1.5, sy: 1.3, sz: 1.5 },
    { x: 14.8, y: PLATFORM_Y + 0.65, z: 15.6, sx: 1.5, sy: 1.3, sz: 1.5 },
  ];

  const crateMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), woodMat, crateSpecs.length);
  crateMesh.castShadow = true;
  crateMesh.receiveShadow = true;
  crateSpecs.forEach((c, i) => {
    dummy.position.set(c.x, c.y, c.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(c.sx, c.sy, c.sz);
    dummy.updateMatrix();
    crateMesh.setMatrixAt(i, dummy.matrix);
    physics.addBox({
      minX: c.x - c.sx / 2,
      maxX: c.x + c.sx / 2,
      minY: c.y - c.sy / 2,
      maxY: c.y + c.sy / 2,
      minZ: c.z - c.sz / 2,
      maxZ: c.z + c.sz / 2,
      tag: 'crate',
    });
  });
  crateMesh.instanceMatrix.needsUpdate = true;
  group.add(crateMesh);

  // --- Instanced concrete half-barriers ---
  const barrierSpecs: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [
    { x: 0, y: 0.55, z: -7.5, sx: 4.2, sy: 1.1, sz: 0.7 },
    { x: 0, y: 0.55, z: 7.5, sx: 4.2, sy: 1.1, sz: 0.7 },
    { x: -9.5, y: 0.55, z: 0, sx: 0.7, sy: 1.1, sz: 4.2 },
    { x: 9.5, y: 0.55, z: 0, sx: 0.7, sy: 1.1, sz: 4.2 },
    { x: -8.5, y: PLATFORM_Y + 0.52, z: -9.1, sx: 3.6, sy: 1.04, sz: 0.55 },
    { x: 8.5, y: PLATFORM_Y + 0.52, z: 9.1, sx: 3.6, sy: 1.04, sz: 0.55 },
    { x: 11.5, y: 0.55, z: -15.5, sx: 3.4, sy: 1.1, sz: 0.7 },
    { x: -11.5, y: 0.55, z: 15.5, sx: 3.4, sy: 1.1, sz: 0.7 },
  ];

  const barrierMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: '#9aa7b6', roughness: 0.88 }),
    barrierSpecs.length
  );
  barrierMesh.castShadow = true;
  barrierMesh.receiveShadow = true;
  barrierSpecs.forEach((b, i) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(b.sx, b.sy, b.sz);
    dummy.updateMatrix();
    barrierMesh.setMatrixAt(i, dummy.matrix);
    physics.addBox({
      minX: b.x - b.sx / 2,
      maxX: b.x + b.sx / 2,
      minY: b.y - b.sy / 2,
      maxY: b.y + b.sy / 2,
      minZ: b.z - b.sz / 2,
      maxZ: b.z + b.sz / 2,
      tag: 'barrier',
    });
  });
  barrierMesh.instanceMatrix.needsUpdate = true;
  group.add(barrierMesh);

  // --- Instanced rooftop AC outdoor units ---
  const acSpecs: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [
    { x: -10, y: PLATFORM_Y + 0.7, z: -15.6, sx: 2.0, sy: 1.4, sz: 1.3 },
    { x: -7.5, y: PLATFORM_Y + 0.7, z: -15.6, sx: 2.0, sy: 1.4, sz: 1.3 },
    { x: 10, y: PLATFORM_Y + 0.7, z: 15.6, sx: 2.0, sy: 1.4, sz: 1.3 },
    { x: 7.5, y: PLATFORM_Y + 0.7, z: 15.6, sx: 2.0, sy: 1.4, sz: 1.3 },
    { x: 14.2, y: 0.75, z: -19.5, sx: 2.2, sy: 1.5, sz: 1.4 },
    { x: -14.2, y: 0.75, z: 19.5, sx: 2.2, sy: 1.5, sz: 1.4 },
    { x: -20.5, y: 0.75, z: 1.5, sx: 1.4, sy: 1.5, sz: 2.2 },
    { x: 20.5, y: 0.75, z: 14.5, sx: 1.4, sy: 1.5, sz: 2.2 },
  ];

  const acMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: '#eff3f7', roughness: 0.7, metalness: 0.12 }),
    acSpecs.length
  );
  acMesh.castShadow = true;
  acMesh.receiveShadow = true;
  const acFanGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.08, 12);
  const acFanMat = new THREE.MeshStandardMaterial({ color: '#3b4656', roughness: 0.65 });
  const acFans = new THREE.InstancedMesh(acFanGeo, acFanMat, acSpecs.length);

  acSpecs.forEach((a, i) => {
    dummy.position.set(a.x, a.y, a.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(a.sx, a.sy, a.sz);
    dummy.updateMatrix();
    acMesh.setMatrixAt(i, dummy.matrix);

    const onX = a.sx < a.sz;
    dummy.position.set(a.x + (onX ? -a.sx / 2 - 0.02 : 0), a.y + 0.05, a.z + (onX ? 0 : a.sz / 2 + 0.02));
    dummy.rotation.set(onX ? 0 : Math.PI / 2, 0, onX ? Math.PI / 2 : 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    acFans.setMatrixAt(i, dummy.matrix);

    physics.addBox({
      minX: a.x - a.sx / 2,
      maxX: a.x + a.sx / 2,
      minY: a.y - a.sy / 2,
      maxY: a.y + a.sy / 2,
      minZ: a.z - a.sz / 2,
      maxZ: a.z + a.sz / 2,
      tag: 'ac_unit',
    });
  });
  acMesh.instanceMatrix.needsUpdate = true;
  acFans.instanceMatrix.needsUpdate = true;
  group.add(acMesh, acFans);

  // --- Instanced traffic cones (pure visual charm, no annoying snagging) ---
  const conePositions: Array<[number, number, number]> = [
    [-5.5, 0, -9.8],
    [4.4, 0, -10.5],
    [4.4, 0, -15.6],
    [5.5, 0, 9.8],
    [-4.4, 0, 10.5],
    [-4.4, 0, 15.6],
    [16.0, 0, 0.8],
    [19.2, 0, 0.8],
    [-19.5, 0, -10.2],
    [19.5, 0, 10.2],
    [-2.5, 0, -5.8],
    [2.5, 0, 5.8],
  ];
  const coneMesh = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.28, 0.72, 10),
    new THREE.MeshStandardMaterial({ color: '#ff6d24', roughness: 0.65 }),
    conePositions.length
  );
  coneMesh.castShadow = true;
  const coneBase = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.62, 0.08, 0.62),
    new THREE.MeshStandardMaterial({ color: '#2b3440', roughness: 0.8 }),
    conePositions.length
  );
  conePositions.forEach(([x, y, z], i) => {
    dummy.position.set(x, y + 0.39, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    coneMesh.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, y + 0.04, z);
    dummy.updateMatrix();
    coneBase.setMatrixAt(i, dummy.matrix);
  });
  coneMesh.instanceMatrix.needsUpdate = true;
  coneBase.instanceMatrix.needsUpdate = true;
  group.add(coneMesh, coneBase);

  // --- Stylized pastel distant city skyline (instanced, rooftop ambiance) ---
  const skylineColors = ['#b7d3ea', '#cddcf0', '#e3d5ca', '#cfe0dc', '#d5d2ea'];
  const skylineCount = 28;
  const skylineMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95 }),
    skylineCount
  );
  const color = new THREE.Color();
  for (let i = 0; i < skylineCount; i++) {
    const angle = (i / skylineCount) * Math.PI * 2;
    const dist = 42 + ((i * 19) % 24);
    const w = 8 + ((i * 7) % 10);
    const d = 8 + ((i * 11) % 10);
    const h = 22 + ((i * 13) % 34);
    dummy.position.set(Math.cos(angle) * dist, h / 2 - 30, Math.sin(angle) * dist);
    dummy.rotation.set(0, (i % 4) * 0.15, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    skylineMesh.setMatrixAt(i, dummy.matrix);
    color.set(skylineColors[i % skylineColors.length]);
    skylineMesh.setColorAt(i, color);
  }
  skylineMesh.instanceMatrix.needsUpdate = true;
  if (skylineMesh.instanceColor) skylineMesh.instanceColor.needsUpdate = true;
  group.add(skylineMesh);

  // 6 non-overlapping spawn points across lower & upper rooftop
  const spawnPoints = [
    new THREE.Vector3(-19.5, 0.05, -18.5),
    new THREE.Vector3(19.5, 0.05, 18.5),
    new THREE.Vector3(19.5, 0.05, -17.5),
    new THREE.Vector3(-19.5, 0.05, 17.5),
    new THREE.Vector3(-12.5, PLATFORM_Y + 0.05, -12.2),
    new THREE.Vector3(12.5, PLATFORM_Y + 0.05, 12.2),
  ];

  const pickFarthestSpawn = (enemyPositions: THREE.Vector3[]): THREE.Vector3 => {
    if (enemyPositions.length === 0) return spawnPoints[0].clone();
    let best = spawnPoints[0];
    let bestMinDist = -1;
    for (const sp of spawnPoints) {
      let minDist = Infinity;
      for (const e of enemyPositions) {
        const distSq = sp.distanceToSquared(e);
        if (distSq < minDist) minDist = distSq;
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        best = sp;
      }
    }
    return best.clone();
  };

  return { group, physics, spawnPoints, pickFarthestSpawn, arenaSize: ARENA_SIZE };
}
