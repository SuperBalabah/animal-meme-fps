import * as THREE from 'three';
import { PhysicsWorld, Ramp } from '../engine/Physics';
import {
  createACGrillTexture,
  createBarrierTexture,
  createCrateTexture,
  createDeckTileTexture,
  createParapetTexture,
  createRooftopTileTexture,
  createSkylineWindowTexture,
  createVendingMachineTexture,
  createWoodPlankTexture,
  toyMat,
} from '../engine/StylizedMaterials';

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
  sideMat: THREE.Material,
  curbMat: THREE.Material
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

  // Cute raised wooden side curbs so ramps read unmistakably like a crafted diorama!
  if (isX) {
    [-1, 1].forEach((side) => {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(slopeLen + 0.08, 0.36, 0.18), curbMat);
      curb.position.set(
        (ramp.minX + ramp.maxX) / 2,
        (ramp.yStart + ramp.yEnd) / 2 + 0.08,
        (ramp.minZ + ramp.maxZ) / 2 + side * (d / 2 - 0.08)
      );
      curb.rotation.z = ramp.dir === '+x' ? angle : -angle;
      curb.castShadow = true;
      group.add(curb);
    });
  }

  // Side support wedge
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(run, 0);
  shape.lineTo(run, rise);
  shape.closePath();

  const wedgeGeo = new THREE.ExtrudeGeometry(shape, {
    depth: isX ? d - 0.22 : w - 0.22,
    bevelEnabled: false,
  });
  const wedge = new THREE.Mesh(wedgeGeo, sideMat);
  if (ramp.dir === '+x') {
    wedge.position.set(ramp.minX, ramp.yStart, ramp.minZ + 0.11);
  } else if (ramp.dir === '-x') {
    wedge.rotation.y = Math.PI;
    wedge.position.set(ramp.maxX, ramp.yStart, ramp.maxZ - 0.11);
  } else if (ramp.dir === '+z') {
    wedge.rotation.y = -Math.PI / 2;
    wedge.position.set(ramp.maxX - 0.11, ramp.yStart, ramp.minZ);
  } else {
    wedge.rotation.y = Math.PI / 2;
    wedge.position.set(ramp.minX + 0.11, ramp.yStart, ramp.maxZ);
  }
  wedge.castShadow = true;
  wedge.receiveShadow = true;
  group.add(wedge);

  physics.addRamp(ramp);
}

/** Wooden pergola canopy frame casting playful striped golden-hour shadows on 2nd floor! */
function addPergola(
  group: THREE.Group,
  cx: number,
  baseY: number,
  cz: number,
  w: number,
  d: number,
  postMat: THREE.Material,
  beamMat: THREE.Material
): void {
  const h = 3.1;
  const corners = [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [-w / 2, d / 2],
    [w / 2, d / 2],
  ];
  corners.forEach(([ox, oz]) => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, h, 0.24), postMat);
    post.position.set(cx + ox, baseY + h / 2, cz + oz);
    post.castShadow = true;
    post.receiveShadow = true;
    group.add(post);
  });

  // Main crossbeams
  [-d / 2, d / 2].forEach((oz) => {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(w + 0.8, 0.22, 0.22), beamMat);
    beam.position.set(cx, baseY + h + 0.08, cz + oz);
    beam.castShadow = true;
    group.add(beam);
  });
  // Slatted shade rafters
  for (let i = -3; i <= 3; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, d + 0.9), beamMat);
    slat.position.set(cx + (i * w) / 6.5, baseY + h + 0.22, cz);
    slat.castShadow = true;
    group.add(slat);
  }
}

/** Festive triangular pennant bunting flags draped across the rooftop! */
function addBuntingString(
  group: THREE.Group,
  start: THREE.Vector3,
  end: THREE.Vector3,
  sag = 1.65,
  count = 14
): void {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 18; i++) {
    const t = i / 18;
    const p = new THREE.Vector3().lerpVectors(start, end, t);
    p.y -= Math.sin(t * Math.PI) * sag;
    pts.push(p);
  }
  const ropeGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.035, 5, false);
  const rope = new THREE.Mesh(ropeGeo, new THREE.MeshStandardMaterial({ color: '#3b4252', roughness: 0.8 }));
  group.add(rope);

  const flagGeo = new THREE.ConeGeometry(0.28, 0.56, 3);
  flagGeo.rotateX(Math.PI);
  const colors = ['#ff6b6b', '#ffd43b', '#2ec4b6', '#4dabf7', '#ff922b'];
  const flags = new THREE.InstancedMesh(
    flagGeo,
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.65 }),
    count
  );
  const dummy = new THREE.Object3D();
  const c = new THREE.Color();
  const tangent = new THREE.Vector3().subVectors(end, start).normalize();
  const yaw = Math.atan2(tangent.x, tangent.z);

  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const p = new THREE.Vector3().lerpVectors(start, end, t);
    p.y -= Math.sin(t * Math.PI) * sag + 0.28;
    dummy.position.copy(p);
    dummy.rotation.set(0, yaw + Math.PI / 2, 0);
    dummy.scale.set(1, 1, 0.22);
    dummy.updateMatrix();
    flags.setMatrixAt(i, dummy.matrix);
    c.set(colors[i % colors.length]);
    flags.setColorAt(i, c);
  }
  flags.instanceMatrix.needsUpdate = true;
  if (flags.instanceColor) flags.instanceColor.needsUpdate = true;
  group.add(flags);
}

/** Iconic anime rooftop water tower landmark outside the play area! */
function addWaterTower(group: THREE.Group, x: number, z: number): void {
  const tower = new THREE.Group();
  tower.position.set(x, 0, z);
  const legMat = toyMat('#546375', { roughness: 0.55, metalness: 0.35 });
  const tankMat = toyMat('#eef3f7', { roughness: 0.55 });
  const stripeMat = toyMat('#ff6b35', { roughness: 0.6 });

  const legs = [
    [-1.4, -1.4],
    [1.4, -1.4],
    [-1.4, 1.4],
    [1.4, 1.4],
  ];
  legs.forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 5.2, 8), legMat);
    leg.position.set(lx, 2.6, lz);
    leg.castShadow = true;
    tower.add(leg);
  });
  const basePlate = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.7, 0.35, 16), legMat);
  basePlate.position.y = 5.2;
  tower.add(basePlate);

  const tank = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 4.2, 18), tankMat);
  tank.position.y = 7.4;
  tank.castShadow = true;
  tower.add(tank);

  const band = new THREE.Mesh(new THREE.CylinderGeometry(2.34, 2.34, 0.65, 18), stripeMat);
  band.position.y = 8.1;
  tower.add(band);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.55, 1.5, 18), toyMat('#496380', { roughness: 0.5 }));
  roof.position.y = 10.2;
  roof.castShadow = true;
  tower.add(roof);

  group.add(tower);
}

/** Cute rooftop stairwell penthouse shed (`RF`) outside the west wall. */
function addPenthouseShed(group: THREE.Group, x: number, z: number): void {
  const shed = new THREE.Group();
  shed.position.set(x, 0, z);
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(5.5, 5.2, 6.2),
    toyMat('#ebe3d5', { roughness: 0.85 })
  );
  body.position.y = 2.6;
  body.castShadow = true;
  body.receiveShadow = true;
  shed.add(body);

  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(6.1, 0.4, 6.8),
    toyMat('#2ec4b6', { roughness: 0.65 })
  );
  roof.position.y = 5.35;
  roof.castShadow = true;
  shed.add(roof);

  const door = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 2.5, 1.45),
    toyMat('#48586e', { roughness: 0.55, metalness: 0.25 })
  );
  door.position.set(2.75, 1.35, 0);
  shed.add(door);

  const awning = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 0.14, 2.2),
    toyMat('#ff7a45', { roughness: 0.65 })
  );
  awning.position.set(3.2, 2.9, 0);
  awning.rotation.z = -0.22;
  shed.add(awning);

  group.add(shed);
}

export function buildRooftopArena(): ArenaResult {
  const group = new THREE.Group();
  group.name = 'RooftopArena';
  const physics = new PhysicsWorld();

  const floorTex = createRooftopTileTexture();
  const deckTex = createDeckTileTexture();
  const woodTex = createWoodPlankTexture(2, 1);
  const crateTex = createCrateTexture();
  const barrierTex = createBarrierTexture();
  const parapetTex = createParapetTexture();
  const acGrillTex = createACGrillTexture();
  const windowTex = createSkylineWindowTexture();
  const vendTex = createVendingMachineTexture();

  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: 0.86,
    metalness: 0.02,
    envMapIntensity: 0.55,
  });
  const platformMat = new THREE.MeshStandardMaterial({
    map: deckTex,
    roughness: 0.72,
    metalness: 0.05,
    envMapIntensity: 0.7,
  });
  const platformSideMat = toyMat('#94a4b8', { roughness: 0.78 });
  const parapetMat = new THREE.MeshStandardMaterial({
    map: parapetTex,
    roughness: 0.88,
    metalness: 0.02,
  });
  const capMat = toyMat('#ff7e4f', { roughness: 0.58 });
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    roughness: 0.78,
    metalness: 0.02,
  });
  const crateMat = new THREE.MeshStandardMaterial({
    map: crateTex,
    roughness: 0.78,
    metalness: 0.02,
  });
  const barrierMat = new THREE.MeshStandardMaterial({
    map: barrierTex,
    roughness: 0.84,
    metalness: 0.04,
  });
  const railMat = toyMat('#3f4f64', { roughness: 0.42, metalness: 0.52 });
  const supportMat = toyMat('#b87c3e', { roughness: 0.84 });
  const trimDarkMat = toyMat('#9ea7b2', { roughness: 0.9 });

  // Main rooftop slab (y = 0 top surface)
  addBoxMeshAndCollider(group, physics, 0, -1, 0, ARENA_SIZE, 2, ARENA_SIZE, floorMat, 'floor', true, false);

  // Subtle lower building facade underneath rooftop so camera views over edge feel grounded!
  const buildingBase = new THREE.Mesh(
    new THREE.BoxGeometry(ARENA_SIZE + 0.6, 26, ARENA_SIZE + 0.6),
    new THREE.MeshStandardMaterial({ map: windowTex, color: '#e6dfd4', roughness: 0.9 })
  );
  buildingBase.position.y = -15;
  group.add(buildingBase);

  // Playful central sports-court rooftop markings
  const courtFill = new THREE.Mesh(
    new THREE.CircleGeometry(6.0, 40),
    new THREE.MeshStandardMaterial({ color: '#f3d9bf', roughness: 0.9 })
  );
  courtFill.rotation.x = -Math.PI / 2;
  courtFill.position.y = 0.01;
  courtFill.receiveShadow = true;
  group.add(courtFill);

  const plazaRing = new THREE.Mesh(
    new THREE.RingGeometry(5.55, 6.2, 40),
    new THREE.MeshBasicMaterial({ color: '#ff7a45', side: THREE.DoubleSide })
  );
  plazaRing.rotation.x = -Math.PI / 2;
  plazaRing.position.y = 0.02;
  group.add(plazaRing);

  const innerRing = new THREE.Mesh(
    new THREE.RingGeometry(2.55, 2.85, 32),
    new THREE.MeshBasicMaterial({ color: '#2ec4b6', side: THREE.DoubleSide })
  );
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.02;
  group.add(innerRing);

  // Perimeter parapet walls with grounding baseboards & terracotta coping
  const parapetH = 1.25;
  const parapetT = 0.9;
  addBoxMeshAndCollider(group, physics, 0, parapetH / 2, -HALF + parapetT / 2, ARENA_SIZE, parapetH, parapetT, parapetMat, 'wall');
  addBoxMeshAndCollider(group, physics, 0, parapetH / 2, HALF - parapetT / 2, ARENA_SIZE, parapetH, parapetT, parapetMat, 'wall');
  addBoxMeshAndCollider(group, physics, -HALF + parapetT / 2, parapetH / 2, 0, parapetT, parapetH, ARENA_SIZE - parapetT * 2, parapetMat, 'wall');
  addBoxMeshAndCollider(group, physics, HALF - parapetT / 2, parapetH / 2, 0, parapetT, parapetH, ARENA_SIZE - parapetT * 2, parapetMat, 'wall');

  const capGeoNS = new THREE.BoxGeometry(ARENA_SIZE + 0.16, 0.18, parapetT + 0.2);
  const capN = new THREE.Mesh(capGeoNS, capMat);
  capN.position.set(0, parapetH + 0.09, -HALF + parapetT / 2);
  capN.castShadow = true;
  const capS = capN.clone();
  capS.position.z = HALF - parapetT / 2;
  group.add(capN, capS);

  const capGeoEW = new THREE.BoxGeometry(parapetT + 0.2, 0.18, ARENA_SIZE + 0.16);
  const capW = new THREE.Mesh(capGeoEW, capMat);
  capW.position.set(-HALF + parapetT / 2, parapetH + 0.09, 0);
  capW.castShadow = true;
  const capE = capW.clone();
  capE.position.x = HALF - parapetT / 2;
  group.add(capW, capE);

  // Invisible upper boundary walls
  const boundH = 7;
  physics.addBox({ minX: -HALF, maxX: HALF, minY: parapetH, maxY: boundH, minZ: -HALF - 0.5, maxZ: -HALF + 0.3, tag: 'bound' });
  physics.addBox({ minX: -HALF, maxX: HALF, minY: parapetH, maxY: boundH, minZ: HALF - 0.3, maxZ: HALF + 0.5, tag: 'bound' });
  physics.addBox({ minX: -HALF - 0.5, maxX: -HALF + 0.3, minY: parapetH, maxY: boundH, minZ: -HALF, maxZ: HALF, tag: 'bound' });
  physics.addBox({ minX: HALF - 0.3, maxX: HALF + 0.5, minY: parapetH, maxY: boundH, minZ: -HALF, maxZ: HALF, tag: 'bound' });

  // Perimeter safety fence posts + continuous horizontal steel rails
  const railPosts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.055, 0.055, 1.05, 8), railMat, 20);
  const dummy = new THREE.Object3D();
  let postIdx = 0;
  for (const z of [-HALF + 0.45, HALF - 0.45]) {
    for (let x = -20; x <= 20; x += 10) {
      dummy.position.set(x, parapetH + 0.62, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      railPosts.setMatrixAt(postIdx++, dummy.matrix);
    }
  }
  for (const x of [-HALF + 0.45, HALF - 0.45]) {
    for (let z = -20; z <= 20; z += 10) {
      dummy.position.set(x, parapetH + 0.62, z);
      dummy.updateMatrix();
      railPosts.setMatrixAt(postIdx++, dummy.matrix);
    }
  }
  railPosts.instanceMatrix.needsUpdate = true;
  group.add(railPosts);

  const railBarNS = new THREE.Mesh(new THREE.BoxGeometry(ARENA_SIZE - 1, 0.08, 0.08), railMat);
  railBarNS.position.set(0, parapetH + 1.08, -HALF + 0.45);
  const railBarS = railBarNS.clone();
  railBarS.position.z = HALF - 0.45;
  const railBarEW = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, ARENA_SIZE - 1), railMat);
  railBarEW.position.set(-HALF + 0.45, parapetH + 1.08, 0);
  const railBarE = railBarEW.clone();
  railBarE.position.x = HALF - 0.45;
  group.add(railBarNS, railBarS, railBarEW, railBarE);

  // Two 2nd-floor elevated rooftop platforms (NW & SE) with crisp slate deck tiles + yellow drop edge!
  const warnStripeMat = toyMat('#ffd43b', { roughness: 0.6 });
  addBoxMeshAndCollider(group, physics, -11.5, PLATFORM_Y / 2, -13, 13, PLATFORM_Y, 9, [
    platformSideMat, platformSideMat, platformMat, platformSideMat, platformSideMat, platformSideMat,
  ] as unknown as THREE.Material, 'platform_nw');
  const nwTrim = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.22, 9.2), warnStripeMat);
  nwTrim.position.set(-11.5, PLATFORM_Y - 0.1, -13);
  group.add(nwTrim);
  const nwBase = new THREE.Mesh(new THREE.BoxGeometry(13.24, 0.3, 9.24), trimDarkMat);
  nwBase.position.set(-11.5, 0.15, -13);
  group.add(nwBase);

  addRampMeshAndCollider(
    group,
    physics,
    { minX: -5, maxX: 3.5, minZ: -15.2, maxZ: -10.8, yStart: 0, yEnd: PLATFORM_Y, dir: '-x' },
    woodMat,
    supportMat,
    toyMat('#9f642c', { roughness: 0.8 })
  );

  addBoxMeshAndCollider(group, physics, 11.5, PLATFORM_Y / 2, 13, 13, PLATFORM_Y, 9, [
    platformSideMat, platformSideMat, platformMat, platformSideMat, platformSideMat, platformSideMat,
  ] as unknown as THREE.Material, 'platform_se');
  const seTrim = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.22, 9.2), warnStripeMat);
  seTrim.position.set(11.5, PLATFORM_Y - 0.1, 13);
  group.add(seTrim);
  const seBase = new THREE.Mesh(new THREE.BoxGeometry(13.24, 0.3, 9.24), trimDarkMat);
  seBase.position.set(11.5, 0.15, 13);
  group.add(seBase);

  addRampMeshAndCollider(
    group,
    physics,
    { minX: -3.5, maxX: 5, minZ: 10.8, maxZ: 15.2, yStart: 0, yEnd: PLATFORM_Y, dir: '+x' },
    woodMat,
    supportMat,
    toyMat('#9f642c', { roughness: 0.8 })
  );

  // Wooden pergolas on both 2nd-floor platforms (striking shadow silhouettes!)
  addPergola(group, -14.2, PLATFORM_Y, -13.0, 5.2, 6.2, toyMat('#8c582d'), toyMat('#b97b42'));
  addPergola(group, 14.2, PLATFORM_Y, 13.0, 5.2, 6.2, toyMat('#8c582d'), toyMat('#b97b42'));

  // Festive colorful bunting flags strung overhead across the arena!
  addBuntingString(
    group,
    new THREE.Vector3(-11.6, PLATFORM_Y + 3.1, -10.0),
    new THREE.Vector3(11.6, PLATFORM_Y + 3.1, 10.0),
    2.2,
    18
  );
  addBuntingString(
    group,
    new THREE.Vector3(-11.6, PLATFORM_Y + 3.1, -16.0),
    new THREE.Vector3(17.2, 4.2, -10.5),
    1.8,
    13
  );

  // Side flanking alley wall with clean plaster & mint graphic stripe
  addBoxMeshAndCollider(
    group,
    physics,
    17.5,
    2.1,
    -5.5,
    1.1,
    4.2,
    11,
    toyMat('#ece4d7', { roughness: 0.85 }),
    'alley_wall'
  );
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(1.18, 0.65, 11.16),
    toyMat('#2ec4b6', { roughness: 0.55 })
  );
  banner.position.set(17.5, 3.6, -5.5);
  group.add(banner);
  const wallCap = new THREE.Mesh(
    new THREE.BoxGeometry(1.32, 0.22, 11.24),
    toyMat('#6c7a89', { roughness: 0.72 })
  );
  wallCap.position.set(17.5, 4.28, -5.5);
  group.add(wallCap);

  // Charming glowing cartoon Vending Machine tucked cleanly next to East alley wall!
  const vendBodyMat = toyMat('#e74c3c', { roughness: 0.45, metalness: 0.15 });
  const vendFrontMat = new THREE.MeshStandardMaterial({
    map: vendTex,
    roughness: 0.35,
    emissive: '#fff4df',
    emissiveMap: vendTex,
    emissiveIntensity: 0.28,
  });
  addBoxMeshAndCollider(
    group,
    physics,
    16.3,
    1.25,
    -5.5,
    1.1,
    2.5,
    1.8,
    [vendBodyMat, vendFrontMat, vendBodyMat, vendBodyMat, vendBodyMat, vendBodyMat] as unknown as THREE.Material,
    'vending_machine'
  );

  // --- Instanced framed wooden shipping crates ---
  const crateSpecs: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [
    { x: -3.4, y: 0.7, z: -2.6, sx: 1.5, sy: 1.4, sz: 1.5 },
    { x: -3.4, y: 0.7, z: -1.0, sx: 1.4, sy: 1.4, sz: 1.4 },
    { x: 3.4, y: 0.7, z: 2.6, sx: 1.5, sy: 1.4, sz: 1.5 },
    { x: 3.4, y: 0.7, z: 1.0, sx: 1.4, sy: 1.4, sz: 1.4 },
    { x: 0, y: 0.65, z: 0, sx: 2.2, sy: 1.3, sz: 2.2 },
    { x: -16.8, y: 0.65, z: -5.6, sx: 1.9, sy: 1.3, sz: 1.9 },
    { x: -14.2, y: 1.1, z: -7.5, sx: 1.9, sy: 2.2, sz: 1.9 },
    { x: 16.8, y: 0.65, z: 5.6, sx: 1.9, sy: 1.3, sz: 1.9 },
    { x: 14.2, y: 1.1, z: 7.5, sx: 1.9, sy: 2.2, sz: 1.9 },
    { x: 20.5, y: 0.7, z: -9.5, sx: 1.5, sy: 1.4, sz: 1.5 },
    { x: 20.5, y: 0.7, z: -1.0, sx: 1.5, sy: 1.4, sz: 1.5 },
    { x: -17.5, y: 0.75, z: 8.5, sx: 1.7, sy: 1.5, sz: 1.7 },
    { x: -15.6, y: 0.65, z: 10.2, sx: 1.4, sy: 1.3, sz: 1.4 },
    { x: -14.8, y: PLATFORM_Y + 0.65, z: -15.6, sx: 1.5, sy: 1.3, sz: 1.5 },
    { x: 14.8, y: PLATFORM_Y + 0.65, z: 15.6, sx: 1.5, sy: 1.3, sz: 1.5 },
  ];

  const crateMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), crateMat, crateSpecs.length);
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

  // --- Instanced striped concrete half-barriers ---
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

  const barrierMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), barrierMat, barrierSpecs.length);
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

  // --- Instanced detailed AC outdoor units with louvered fan grill canvas ---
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

  const acBodyMat = toyMat('#e6edf3', { roughness: 0.65, metalness: 0.14 });
  const acFrontMat = new THREE.MeshStandardMaterial({ map: acGrillTex, roughness: 0.6, metalness: 0.12 });
  const acMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    [acBodyMat, acBodyMat, acBodyMat, acBodyMat, acFrontMat, acFrontMat],
    acSpecs.length
  );
  acMesh.castShadow = true;
  acMesh.receiveShadow = true;
  acSpecs.forEach((a, i) => {
    dummy.position.set(a.x, a.y, a.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(a.sx, a.sy, a.sz);
    dummy.updateMatrix();
    acMesh.setMatrixAt(i, dummy.matrix);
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
  group.add(acMesh);

  // --- Instanced traffic cones with crisp white reflective collar ---
  const conePositions: Array<[number, number, number]> = [
    [-5.5, 0, -9.8], [4.4, 0, -10.5], [4.4, 0, -15.6],
    [5.5, 0, 9.8], [-4.4, 0, 10.5], [-4.4, 0, 15.6],
    [16.0, 0, 0.8], [19.2, 0, 0.8], [-19.5, 0, -10.2],
    [19.5, 0, 10.2], [-2.5, 0, -5.8], [2.5, 0, 5.8],
  ];
  const coneMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(0.28, 0.74, 12), toyMat('#ff6d24', { roughness: 0.52 }), conePositions.length);
  coneMesh.castShadow = true;
  const coneBand = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.17, 0.15, 12), toyMat('#ffffff', { roughness: 0.4 }), conePositions.length);
  const coneBase = new THREE.InstancedMesh(new THREE.BoxGeometry(0.62, 0.08, 0.62), toyMat('#2b3440', { roughness: 0.8 }), conePositions.length);
  conePositions.forEach(([x, y, z], i) => {
    dummy.position.set(x, y + 0.4, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    coneMesh.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, y + 0.44, z);
    dummy.updateMatrix();
    coneBand.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, y + 0.04, z);
    dummy.updateMatrix();
    coneBase.setMatrixAt(i, dummy.matrix);
  });
  coneMesh.instanceMatrix.needsUpdate = true;
  coneBand.instanceMatrix.needsUpdate = true;
  coneBase.instanceMatrix.needsUpdate = true;
  group.add(coneMesh, coneBand, coneBase);

  // --- Cute potted terracotta rooftop bushes (corner charm, InstancedMesh!) ---
  const potPositions: Array<[number, number, number]> = [
    [-21.8, 0, -21.8], [21.8, 0, -21.8], [-21.8, 0, 21.8], [21.8, 0, 21.8],
    [-21.8, 0, -5], [21.8, 0, 5], [-6.2, PLATFORM_Y, -16.2], [6.2, PLATFORM_Y, 16.2],
  ];
  const pots = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.62, 0.46, 0.68, 10), toyMat('#d97a54', { roughness: 0.82 }), potPositions.length);
  pots.castShadow = true;
  const bushes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.66, 10, 8), toyMat('#59b35d', { roughness: 0.78 }), potPositions.length * 2);
  bushes.castShadow = true;
  potPositions.forEach(([x, y, z], i) => {
    dummy.position.set(x, y + 0.34, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    pots.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, y + 1.0, z);
    dummy.scale.set(1.05, 0.88, 1.05);
    dummy.updateMatrix();
    bushes.setMatrixAt(i * 2, dummy.matrix);

    dummy.position.set(x + 0.25, y + 1.4, z - 0.15);
    dummy.scale.set(0.66, 0.62, 0.66);
    dummy.updateMatrix();
    bushes.setMatrixAt(i * 2 + 1, dummy.matrix);
  });
  pots.instanceMatrix.needsUpdate = true;
  bushes.instanceMatrix.needsUpdate = true;
  group.add(pots, bushes);

  // Exterior anime rooftop landmarks (outside arena walls, zero collision interference!)
  addWaterTower(group, -28.5, -24.5);
  addPenthouseShed(group, -28.5, 6.0);

  // --- Textured sunlit pastel city skyline ---
  const skylineColors = ['#c9def2', '#d7e2f4', '#f0ddd0', '#cfe6e0', '#ddd7f0'];
  const skylineCount = 30;
  const skylineMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ map: windowTex, color: '#ffffff', roughness: 0.88 }),
    skylineCount
  );
  const color = new THREE.Color();
  for (let i = 0; i < skylineCount; i++) {
    const angle = (i / skylineCount) * Math.PI * 2;
    const dist = 46 + ((i * 19) % 26);
    const w = 8 + ((i * 7) % 10);
    const d = 8 + ((i * 11) % 10);
    const h = 24 + ((i * 13) % 36);
    dummy.position.set(Math.cos(angle) * dist, h / 2 - 28, Math.sin(angle) * dist);
    dummy.rotation.set(0, (i % 4) * 0.12, 0);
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
