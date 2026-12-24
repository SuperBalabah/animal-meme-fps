import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PhysicsWorld, Ramp } from '../engine/Physics';
import {
  createACGrillTexture,
  createBarrierTextureSet,
  createCenterCourtEmblemTexture,
  createChevronArrowTexture,
  createCrateTextureSet,
  createDeckTileTextureSet,
  createParapetTextureSet,
  createPlatformFacadeTextureSet,
  createPosterTexture,
  createRooftopSignTexture,
  createRooftopTileTextureSet,
  createSkylineWindowTexture,
  createStripedAwningTexture,
  createVendingMachineTexture,
  createWoodPlankTextureSet,
  getContactAOTexture,
  toonMat,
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

function mergeOrThrow(geos: THREE.BufferGeometry[], name: string): THREE.BufferGeometry {
  const normalized = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(normalized, false);
  normalized.forEach((g) => g.dispose());
  if (!merged) {
    throw new Error(`Failed to merge geometries for ${name}`);
  }
  return merged;
}

function makeBoxGeo(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rotY = 0,
  uvRepeatPerMeterU = 0,
  uvRepeatPerMeterV = 0
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  if (uvRepeatPerMeterU > 0 || uvRepeatPerMeterV > 0) {
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    const faceDims: Array<[number, number]> = [
      [d, h],
      [d, h],
      [w, d],
      [w, d],
      [w, h],
      [w, h],
    ];
    for (let f = 0; f < 6; f++) {
      const [fw, fh] = faceDims[f];
      const su = uvRepeatPerMeterU > 0 ? Math.max(0.35, fw * uvRepeatPerMeterU) : 1;
      const sv = uvRepeatPerMeterV > 0 ? Math.max(0.35, fh * uvRepeatPerMeterV) : 1;
      for (let v = 0; v < 4; v++) {
        const idx = f * 4 + v;
        uv.setXY(idx, uv.getX(idx) * su, uv.getY(idx) * sv);
      }
    }
    uv.needsUpdate = true;
  }
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
    new THREE.Vector3(1, 1, 1)
  );
  geo.applyMatrix4(m);
  return geo;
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
  material: THREE.Material | THREE.Material[],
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

/** 4-strip hollow outer yellow trim surrounding a platform top (never covers deckTex!). */
function collectHollowPlatformTrim(
  out: THREE.BufferGeometry[],
  cx: number,
  topY: number,
  cz: number,
  w: number,
  d: number,
  rimThick = 0.18,
  rimHeight = 0.24
): void {
  const y = topY - 0.004 - rimHeight / 2;
  const fullW = w + rimThick * 2;
  out.push(makeBoxGeo(fullW, rimHeight, rimThick, cx, y, cz - d / 2 - rimThick / 2));
  out.push(makeBoxGeo(fullW, rimHeight, rimThick, cx, y, cz + d / 2 + rimThick / 2));
  out.push(makeBoxGeo(rimThick, rimHeight, d, cx - w / 2 - rimThick / 2, y, cz));
  out.push(makeBoxGeo(rimThick, rimHeight, d, cx + w / 2 + rimThick / 2, y, cz));
}

/** Grounding contact-AO shadow skirt wrapping the base of a rectangular platform. */
function addPlatformContactAO(group: THREE.Group, cx: number, cz: number, w: number, d: number): void {
  const tex = getContactAOTexture();
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    opacity: 0.78,
  });
  const s = 1.15;
  const sides: Array<[number, number, number, number, number]> = [
    [cx, cz + d / 2 + s / 2, w + s, s, 0],
    [cx, cz - d / 2 - s / 2, w + s, s, Math.PI],
    [cx + w / 2 + s / 2, cz, d, s, Math.PI / 2],
    [cx - w / 2 - s / 2, cz, d, s, -Math.PI / 2],
  ];
  sides.forEach(([x, z, len, depth, rot]) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(len, depth), mat);
    p.rotation.x = -Math.PI / 2;
    p.rotation.z = rot;
    p.position.set(x, 0.008, z);
    group.add(p);
  });
}

/** Corner architectural pilasters + bold poster decals turning blank platform slabs into lively facades! */
function addPlatformArchitectureDetails(
  group: THREE.Group,
  cx: number,
  cz: number,
  w: number,
  d: number,
  pillarColor: string,
  posters: Array<{ side: '+z' | '-z' | '+x' | '-x'; offset: number; variant: 'cup' | 'duck' | 'coffee' | 'capy' }>
): void {
  const pillarMat = toonMat(pillarColor);
  const geos: THREE.BufferGeometry[] = [];
  const corners = [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [-w / 2, d / 2],
    [w / 2, d / 2],
  ];
  corners.forEach(([ox, oz]) => {
    geos.push(makeBoxGeo(0.56, PLATFORM_Y - 0.04, 0.56, cx + ox, (PLATFORM_Y - 0.04) / 2, cz + oz));
  });
  const pillars = new THREE.Mesh(mergeOrThrow(geos, 'platformPillars'), pillarMat);
  pillars.castShadow = true;
  pillars.receiveShadow = true;
  group.add(pillars);

  posters.forEach(({ side, offset, variant }) => {
    const tex = createPosterTexture(variant);
    const poster = new THREE.Mesh(
      new THREE.PlaneGeometry(1.55, 1.94),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.04 })
    );
    const py = 1.62;
    if (side === '+z') {
      poster.position.set(cx + offset, py, cz + d / 2 + 0.025);
    } else if (side === '-z') {
      poster.position.set(cx + offset, py, cz - d / 2 - 0.025);
      poster.rotation.y = Math.PI;
    } else if (side === '+x') {
      poster.position.set(cx + w / 2 + 0.025, py, cz + offset);
      poster.rotation.y = Math.PI / 2;
    } else {
      poster.position.set(cx - w / 2 - 0.025, py, cz + offset);
      poster.rotation.y = -Math.PI / 2;
    }
    group.add(poster);
  });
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

  // Bright directional arrow strip lying on the ramp floor leading eyes upward!
  const arrowTex = createChevronArrowTexture('#ffd43b');
  const arrow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.7, 3.2),
    new THREE.MeshBasicMaterial({ map: arrowTex, transparent: true, depthWrite: false, opacity: 0.9 })
  );
  const entryX = ramp.dir === '+x' ? ramp.minX - 1.8 : ramp.dir === '-x' ? ramp.maxX + 1.8 : (ramp.minX + ramp.maxX) / 2;
  const entryZ = ramp.dir === '+z' ? ramp.minZ - 1.8 : ramp.dir === '-z' ? ramp.maxZ + 1.8 : (ramp.minZ + ramp.maxZ) / 2;
  arrow.rotation.x = -Math.PI / 2;
  arrow.rotation.z = ramp.dir === '+x' ? -Math.PI / 2 : ramp.dir === '-x' ? Math.PI / 2 : ramp.dir === '+z' ? Math.PI : 0;
  arrow.position.set(entryX, 0.025, entryZ);
  group.add(arrow);

  [-1, 1].forEach((side) => {
    const curb = new THREE.Mesh(
      isX
        ? new THREE.BoxGeometry(slopeLen + 0.08, 0.36, 0.2)
        : new THREE.BoxGeometry(0.2, 0.36, slopeLen + 0.08),
      curbMat
    );
    curb.position.set(
      (ramp.minX + ramp.maxX) / 2 + (isX ? 0 : side * (w / 2 - 0.08)),
      (ramp.yStart + ramp.yEnd) / 2 + 0.08,
      (ramp.minZ + ramp.maxZ) / 2 + (isX ? side * (d / 2 - 0.08) : 0)
    );
    if (ramp.dir === '+x') curb.rotation.z = angle;
    if (ramp.dir === '-x') curb.rotation.z = -angle;
    if (ramp.dir === '+z') curb.rotation.x = -angle;
    if (ramp.dir === '-z') curb.rotation.x = angle;
    curb.castShadow = true;
    group.add(curb);
  });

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

/** Collects wooden pergola geometry + adds vibrant striped cafe awning & glowing fairy bulbs! */
function addPergolaCanopy(
  group: THREE.Group,
  postOut: THREE.BufferGeometry[],
  beamOut: THREE.BufferGeometry[],
  cx: number,
  baseY: number,
  cz: number,
  w: number,
  d: number,
  stripeA: string,
  stripeB: string
): void {
  const h = 3.15;
  [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [-w / 2, d / 2],
    [w / 2, d / 2],
  ].forEach(([ox, oz]) => {
    postOut.push(makeBoxGeo(0.26, h, 0.26, cx + ox, baseY + h / 2, cz + oz));
  });

  [-d / 2, d / 2].forEach((oz) => {
    beamOut.push(makeBoxGeo(w + 0.8, 0.24, 0.22, cx, baseY + h + 0.08, cz + oz));
  });
  for (let i = -3; i <= 3; i++) {
    beamOut.push(makeBoxGeo(0.16, 0.12, d + 0.9, cx + (i * w) / 6.5, baseY + h + 0.22, cz));
  }

  // Bold striped fabric awning draped over the pergola top
  const awningTex = createStripedAwningTexture(stripeA, stripeB, 8);
  const awning = new THREE.Mesh(
    new THREE.BoxGeometry(w + 0.55, 0.1, d + 0.65),
    new THREE.MeshToonMaterial({ map: awningTex, gradientMap: toonMat('#fff').gradientMap })
  );
  awning.position.set(cx, baseY + h + 0.34, cz);
  awning.castShadow = true;
  awning.receiveShadow = true;
  group.add(awning);

  // Cute glowing festoon string-light bulbs under front/back eaves
  const bulbGeo = new THREE.SphereGeometry(0.1, 8, 6);
  const bulbMat = new THREE.MeshBasicMaterial({ color: '#fff3a8' });
  const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, 14);
  const dummy = new THREE.Object3D();
  let idx = 0;
  [-d / 2, d / 2].forEach((oz) => {
    for (let i = 0; i < 7; i++) {
      const t = i / 6 - 0.5;
      dummy.position.set(cx + t * (w - 0.2), baseY + h - 0.12 - Math.cos(t * Math.PI) * 0.18, cz + oz);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      bulbs.setMatrixAt(idx++, dummy.matrix);
    }
  });
  bulbs.instanceMatrix.needsUpdate = true;
  group.add(bulbs);
}

/** Cute striped rooftop cafe umbrella + round table on elevated decks! */
function addCafeUmbrellaSet(
  group: THREE.Group,
  x: number,
  baseY: number,
  z: number,
  colorA: string,
  colorB: string
): void {
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 2.35, 8), toonMat('#f2ece1'));
  pole.position.set(x, baseY + 1.18, z);
  pole.castShadow = true;
  group.add(pole);

  const table = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.7, 0.1, 14), toonMat('#ffe8cc'));
  table.position.set(x, baseY + 0.78, z);
  table.castShadow = true;
  table.receiveShadow = true;
  group.add(table);

  const umbTex = createStripedAwningTexture(colorA, colorB, 8);
  const canopy = new THREE.Mesh(
    new THREE.ConeGeometry(1.48, 0.62, 12, 1, false),
    new THREE.MeshToonMaterial({ map: umbTex, gradientMap: toonMat('#fff').gradientMap })
  );
  canopy.position.set(x, baseY + 2.4, z);
  canopy.castShadow = true;
  group.add(canopy);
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
  const rope = new THREE.Mesh(ropeGeo, toonMat('#28324c'));
  group.add(rope);

  const flagGeo = new THREE.ConeGeometry(0.32, 0.62, 3);
  flagGeo.rotateX(Math.PI);
  const colors = ['#ff5c4d', '#ffd43b', '#2ec4b6', '#4dabf7', '#ff922b'];
  const flags = new THREE.InstancedMesh(flagGeo, toonMat('#ffffff', { side: THREE.DoubleSide }), count);
  const dummy = new THREE.Object3D();
  const c = new THREE.Color();
  const tangent = new THREE.Vector3().subVectors(end, start).normalize();
  const yaw = Math.atan2(tangent.x, tangent.z);

  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const p = new THREE.Vector3().lerpVectors(start, end, t);
    p.y -= Math.sin(t * Math.PI) * sag + 0.3;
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

/** Iconic anime rooftop water tower landmark with ladder & bright stripes! */
function addWaterTower(group: THREE.Group, x: number, z: number): void {
  const tower = new THREE.Group();
  tower.position.set(x, 0, z);
  const legMat = toonMat('#3d5470');
  const tankMat = toonMat('#fff5e8');
  const stripeMat = toonMat('#ff6b4a');

  [
    [-1.4, -1.4],
    [1.4, -1.4],
    [-1.4, 1.4],
    [1.4, 1.4],
  ].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 5.4, 8), legMat);
    leg.position.set(lx, 2.7, lz);
    leg.castShadow = true;
    tower.add(leg);
  });
  const basePlate = new THREE.Mesh(new THREE.CylinderGeometry(2.85, 2.85, 0.38, 16), legMat);
  basePlate.position.y = 5.4;
  tower.add(basePlate);

  const tank = new THREE.Mesh(new THREE.CylinderGeometry(2.38, 2.38, 4.4, 18), tankMat);
  tank.position.y = 7.7;
  tank.castShadow = true;
  tower.add(tank);

  const band = new THREE.Mesh(new THREE.CylinderGeometry(2.43, 2.43, 0.72, 18), stripeMat);
  band.position.y = 8.4;
  tower.add(band);

  const band2 = new THREE.Mesh(new THREE.CylinderGeometry(2.43, 2.43, 0.34, 18), toonMat('#ffd43b'));
  band2.position.y = 7.6;
  tower.add(band2);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.65, 1.7, 18), toonMat('#2ec4b6'));
  roof.position.y = 10.75;
  roof.castShadow = true;
  tower.add(roof);

  group.add(tower);
}

/** Cute rooftop stairwell penthouse shed with retro `ROOFTOP ARENA` sign & striped awning! */
function addPenthouseShed(group: THREE.Group, x: number, z: number): void {
  const shed = new THREE.Group();
  shed.position.set(x, 0, z);
  const body = new THREE.Mesh(new THREE.BoxGeometry(5.6, 5.4, 6.6), toonMat('#f7ead8'));
  body.position.y = 2.7;
  body.castShadow = true;
  body.receiveShadow = true;
  shed.add(body);

  const trim = new THREE.Mesh(new THREE.BoxGeometry(5.75, 1.4, 6.75), toonMat('#ff7b54'));
  trim.position.y = 0.7;
  shed.add(trim);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(6.3, 0.45, 7.2), toonMat('#2ec4b6'));
  roof.position.y = 5.55;
  roof.castShadow = true;
  shed.add(roof);

  const door = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.6, 1.5), toonMat('#2d3d5c'));
  door.position.set(2.8, 1.3, 0);
  shed.add(door);

  const awningTex = createStripedAwningTexture('#ff6b4a', '#fff6e8', 6);
  const awning = new THREE.Mesh(
    new THREE.BoxGeometry(1.3, 0.16, 2.4),
    new THREE.MeshToonMaterial({ map: awningTex, gradientMap: toonMat('#fff').gradientMap })
  );
  awning.position.set(3.35, 3.0, 0);
  awning.rotation.z = -0.25;
  shed.add(awning);

  // Retro rooftop billboard facing inward onto the arena!
  const signTex = createRooftopSignTexture();
  const sign = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 2.35, 7.4),
    [
      new THREE.MeshStandardMaterial({ map: signTex, emissive: '#ffcf9e', emissiveMap: signTex, emissiveIntensity: 0.25 }),
      toonMat('#1e2c4c'),
      toonMat('#1e2c4c'),
      toonMat('#1e2c4c'),
      toonMat('#1e2c4c'),
      toonMat('#1e2c4c'),
    ]
  );
  sign.position.set(2.6, 7.1, 0);
  sign.castShadow = true;
  shed.add(sign);

  // Support poles for billboard
  [-2.6, 2.6].forEach((sz) => {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.8, 8), toonMat('#2d3d5c'));
    p.position.set(2.6, 5.9, sz);
    shed.add(p);
  });

  group.add(shed);
}

export function buildRooftopArena(): ArenaResult {
  const group = new THREE.Group();
  group.name = 'RooftopArena';
  const physics = new PhysicsWorld();

  // Paired PBR SurfaceTextureSets (albedo + roughnessMap + bumpMap!)
  const floorSet = createRooftopTileTextureSet(12, 12);
  const deckSet = createDeckTileTextureSet(4, 3);
  const woodSet = createWoodPlankTextureSet(2, 1);
  const crateSet = createCrateTextureSet();
  const barrierSet = createBarrierTextureSet();
  const parapetSet = createParapetTextureSet(6, 1);
  const nwFacadeSet = createPlatformFacadeTextureSet('#2ec4b6', 3);
  const seFacadeSet = createPlatformFacadeTextureSet('#ff7b54', 3);
  const acGrillTex = createACGrillTexture();
  const windowTex = createSkylineWindowTexture();
  const vendTex = createVendingMachineTexture();
  const centerEmblemTex = createCenterCourtEmblemTexture();

  const floorMat = new THREE.MeshStandardMaterial({
    map: floorSet.map,
    roughnessMap: floorSet.roughnessMap,
    bumpMap: floorSet.bumpMap,
    bumpScale: 0.032,
    color: '#fff3e2', // Warm golden sunset tint over rooftop pavers
    roughness: 1.0,
    metalness: 0.02,
    envMapIntensity: 0.55,
  });
  const platformMat = new THREE.MeshStandardMaterial({
    map: deckSet.map,
    roughnessMap: deckSet.roughnessMap,
    bumpMap: deckSet.bumpMap,
    bumpScale: 0.026,
    roughness: 1.0,
    metalness: 0.06,
    envMapIntensity: 0.78,
  });
  const nwSideMat = new THREE.MeshStandardMaterial({
    map: nwFacadeSet.map,
    roughnessMap: nwFacadeSet.roughnessMap,
    bumpMap: nwFacadeSet.bumpMap,
    bumpScale: 0.03,
    roughness: 1.0,
    metalness: 0.02,
  });
  const seSideMat = new THREE.MeshStandardMaterial({
    map: seFacadeSet.map,
    roughnessMap: seFacadeSet.roughnessMap,
    bumpMap: seFacadeSet.bumpMap,
    bumpScale: 0.03,
    roughness: 1.0,
    metalness: 0.02,
  });
  const parapetMat = new THREE.MeshStandardMaterial({
    map: parapetSet.map,
    roughnessMap: parapetSet.roughnessMap,
    bumpMap: parapetSet.bumpMap,
    bumpScale: 0.028,
    roughness: 1.0,
    metalness: 0.02,
  });
  const capMat = toonMat('#ff6b4a');
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodSet.map,
    roughnessMap: woodSet.roughnessMap,
    bumpMap: woodSet.bumpMap,
    bumpScale: 0.028,
    roughness: 1.0,
    metalness: 0.04,
  });
  const crateMat = new THREE.MeshStandardMaterial({
    map: crateSet.map,
    roughnessMap: crateSet.roughnessMap,
    bumpMap: crateSet.bumpMap,
    bumpScale: 0.036,
    roughness: 1.0,
    metalness: 0.05,
  });
  const barrierMat = new THREE.MeshStandardMaterial({
    map: barrierSet.map,
    roughnessMap: barrierSet.roughnessMap,
    bumpMap: barrierSet.bumpMap,
    bumpScale: 0.024,
    roughness: 1.0,
    metalness: 0.04,
  });
  const railMat = toonMat('#2c3c5c');
  const supportMat = toonMat('#b86f34');
  const trimDarkMat = toonMat('#6e7c94');

  // Main rooftop slab (y = 0 top surface)
  addBoxMeshAndCollider(group, physics, 0, -1, 0, ARENA_SIZE, 2, ARENA_SIZE, floorMat, 'floor', true, false);

  // Subtle lower building facade underneath rooftop
  const buildingBase = new THREE.Mesh(
    new THREE.BoxGeometry(ARENA_SIZE + 0.6, 26, ARENA_SIZE + 0.6),
    new THREE.MeshStandardMaterial({ map: windowTex, color: '#eddcca', roughness: 0.9 })
  );
  buildingBase.position.y = -15;
  group.add(buildingBase);

  // Bold Splatoon-style painted central rooftop court emblem!
  const emblem = new THREE.Mesh(
    new THREE.CircleGeometry(6.6, 48),
    new THREE.MeshStandardMaterial({
      map: centerEmblemTex,
      transparent: true,
      roughness: 0.72,
      metalness: 0.02,
      envMapIntensity: 0.4,
    })
  );
  emblem.rotation.x = -Math.PI / 2;
  emblem.position.y = 0.016;
  emblem.receiveShadow = true;
  group.add(emblem);

  // Perimeter parapet walls
  const parapetH = 1.25;
  const parapetT = 0.9;
  addBoxMeshAndCollider(group, physics, 0, parapetH / 2, -HALF + parapetT / 2, ARENA_SIZE, parapetH, parapetT, parapetMat, 'wall');
  addBoxMeshAndCollider(group, physics, 0, parapetH / 2, HALF - parapetT / 2, ARENA_SIZE, parapetH, parapetT, parapetMat, 'wall');
  addBoxMeshAndCollider(group, physics, -HALF + parapetT / 2, parapetH / 2, 0, parapetT, parapetH, ARENA_SIZE - parapetT * 2, parapetMat, 'wall');
  addBoxMeshAndCollider(group, physics, HALF - parapetT / 2, parapetH / 2, 0, parapetT, parapetH, ARENA_SIZE - parapetT * 2, parapetMat, 'wall');

  // Merged coral-orange parapet caps
  const capMesh = new THREE.Mesh(
    mergeOrThrow(
      [
        makeBoxGeo(ARENA_SIZE + 0.16, 0.2, parapetT + 0.22, 0, parapetH + 0.1, -HALF + parapetT / 2),
        makeBoxGeo(ARENA_SIZE + 0.16, 0.2, parapetT + 0.22, 0, parapetH + 0.1, HALF - parapetT / 2),
        makeBoxGeo(parapetT + 0.22, 0.2, ARENA_SIZE + 0.16, -HALF + parapetT / 2, parapetH + 0.1, 0),
        makeBoxGeo(parapetT + 0.22, 0.2, ARENA_SIZE + 0.16, HALF - parapetT / 2, parapetH + 0.1, 0),
      ],
      'parapetCaps'
    ),
    capMat
  );
  capMesh.castShadow = true;
  capMesh.receiveShadow = true;
  group.add(capMesh);

  // Invisible upper boundary walls
  const boundH = 7;
  physics.addBox({ minX: -HALF, maxX: HALF, minY: parapetH, maxY: boundH, minZ: -HALF - 0.5, maxZ: -HALF + 0.3, tag: 'bound' });
  physics.addBox({ minX: -HALF, maxX: HALF, minY: parapetH, maxY: boundH, minZ: HALF - 0.3, maxZ: HALF + 0.5, tag: 'bound' });
  physics.addBox({ minX: -HALF - 0.5, maxX: -HALF + 0.3, minY: parapetH, maxY: boundH, minZ: -HALF, maxZ: HALF, tag: 'bound' });
  physics.addBox({ minX: HALF - 0.3, maxX: HALF + 0.5, minY: parapetH, maxY: boundH, minZ: -HALF, maxZ: HALF, tag: 'bound' });

  // Perimeter safety fence posts + merged rails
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

  const railBars = new THREE.Mesh(
    mergeOrThrow(
      [
        makeBoxGeo(ARENA_SIZE - 1, 0.08, 0.08, 0, parapetH + 1.08, -HALF + 0.45),
        makeBoxGeo(ARENA_SIZE - 1, 0.08, 0.08, 0, parapetH + 1.08, HALF - 0.45),
        makeBoxGeo(0.08, 0.08, ARENA_SIZE - 1, -HALF + 0.45, parapetH + 1.08, 0),
        makeBoxGeo(0.08, 0.08, ARENA_SIZE - 1, HALF - 0.45, parapetH + 1.08, 0),
      ],
      'railBars'
    ),
    railMat
  );
  group.add(railBars);

  // Two stylized 2nd-floor rooftop platforms (cream/mint NW & cream/coral SE) with posters, pillars & Contact AO!
  const warnStripeMat = toonMat('#ffd43b');
  const trimGeos: THREE.BufferGeometry[] = [];
  const baseGeos: THREE.BufferGeometry[] = [];

  addBoxMeshAndCollider(
    group, physics, -11.5, PLATFORM_Y / 2, -13, 13, PLATFORM_Y, 9,
    [nwSideMat, nwSideMat, platformMat, nwSideMat, nwSideMat, nwSideMat],
    'platform_nw'
  );
  collectHollowPlatformTrim(trimGeos, -11.5, PLATFORM_Y, -13, 13, 9, 0.18, 0.24);
  baseGeos.push(makeBoxGeo(13.28, 0.28, 9.28, -11.5, 0.14, -13));
  addPlatformContactAO(group, -11.5, -13, 13, 9);
  addPlatformArchitectureDetails(group, -11.5, -13, 13, 9, '#1f365c', [
    { side: '+z', offset: -2.8, variant: 'cup' },
    { side: '+z', offset: 3.1, variant: 'capy' },
    { side: '+x', offset: 0.4, variant: 'duck' },
  ]);

  addRampMeshAndCollider(
    group,
    physics,
    { minX: -5, maxX: 3.5, minZ: -15.2, maxZ: -10.8, yStart: 0, yEnd: PLATFORM_Y, dir: '-x' },
    woodMat,
    supportMat,
    toonMat('#8c5124')
  );

  addBoxMeshAndCollider(
    group, physics, 11.5, PLATFORM_Y / 2, 13, 13, PLATFORM_Y, 9,
    [seSideMat, seSideMat, platformMat, seSideMat, seSideMat, seSideMat],
    'platform_se'
  );
  collectHollowPlatformTrim(trimGeos, 11.5, PLATFORM_Y, 13, 13, 9, 0.18, 0.24);
  baseGeos.push(makeBoxGeo(13.28, 0.28, 9.28, 11.5, 0.14, 13));
  addPlatformContactAO(group, 11.5, 13, 13, 9);
  addPlatformArchitectureDetails(group, 11.5, 13, 13, 9, '#25324f', [
    { side: '-z', offset: -3.0, variant: 'coffee' },
    { side: '-z', offset: 2.8, variant: 'duck' },
    { side: '-x', offset: -0.4, variant: 'cup' },
  ]);

  const trimMesh = new THREE.Mesh(mergeOrThrow(trimGeos, 'platformTrims'), warnStripeMat);
  trimMesh.castShadow = true;
  trimMesh.receiveShadow = true;
  const baseMesh = new THREE.Mesh(mergeOrThrow(baseGeos, 'platformBases'), trimDarkMat);
  baseMesh.receiveShadow = true;
  group.add(trimMesh, baseMesh);

  addRampMeshAndCollider(
    group,
    physics,
    { minX: -3.5, maxX: 5, minZ: 10.8, maxZ: 15.2, yStart: 0, yEnd: PLATFORM_Y, dir: '+x' },
    woodMat,
    supportMat,
    toonMat('#8c5124')
  );

  // Pergolas with colorful striped cafe awnings & warm glowing festoon string lights!
  const pergolaPostGeos: THREE.BufferGeometry[] = [];
  const pergolaBeamGeos: THREE.BufferGeometry[] = [];
  addPergolaCanopy(group, pergolaPostGeos, pergolaBeamGeos, -14.2, PLATFORM_Y, -13.0, 5.2, 6.2, '#2ec4b6', '#fff8ec');
  addPergolaCanopy(group, pergolaPostGeos, pergolaBeamGeos, 14.2, PLATFORM_Y, 13.0, 5.2, 6.2, '#ff6b4a', '#fff8ec');

  const pergolaPosts = new THREE.Mesh(mergeOrThrow(pergolaPostGeos, 'pergolaPosts'), toonMat('#7a4822'));
  pergolaPosts.castShadow = true;
  pergolaPosts.receiveShadow = true;
  const pergolaBeams = new THREE.Mesh(mergeOrThrow(pergolaBeamGeos, 'pergolaBeams'), toonMat('#b87136'));
  pergolaBeams.castShadow = true;
  group.add(pergolaPosts, pergolaBeams);

  // Playful striped patio cafe umbrellas on the 2nd-floor lookout decks
  addCafeUmbrellaSet(group, -13.5, PLATFORM_Y, -10.8, '#ff7b54', '#fff8eb');
  addCafeUmbrellaSet(group, 13.5, PLATFORM_Y, 10.8, '#3b9eff', '#fff8eb');

  // Festive colorful bunting flags strung overhead across the arena (anchored cleanly to posts/pergolas!)
  addBuntingString(
    group,
    new THREE.Vector3(-11.6, PLATFORM_Y + 3.15, -10.0),
    new THREE.Vector3(11.6, PLATFORM_Y + 3.15, 10.0),
    2.2,
    18
  );
  // East parapet support pole for bunting
  const poleE = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 4.5, 8), railMat);
  poleE.position.set(17.2, 2.25, -10.5);
  group.add(poleE);
  addBuntingString(
    group,
    new THREE.Vector3(-11.6, PLATFORM_Y + 3.15, -16.0),
    new THREE.Vector3(17.2, 4.3, -10.5),
    1.8,
    13
  );
  // West parapet support pole for south bunting string (anchors off spawn sightline!)
  const poleW = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 4.5, 8), railMat);
  poleW.position.set(-23.5, 2.25, 10.2);
  group.add(poleW);
  addBuntingString(
    group,
    new THREE.Vector3(-23.5, 4.3, 10.2),
    new THREE.Vector3(-11.6, PLATFORM_Y + 3.15, -10.0),
    2.0,
    14
  );

  // Side flanking alley wall with warm stucco, teal graphic band & street poster
  addBoxMeshAndCollider(group, physics, 17.5, 2.1, -5.5, 1.1, 4.2, 11, toonMat('#f2e6d5'), 'alley_wall');
  const banner = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.72, 11.16), toonMat('#2ec4b6'));
  banner.position.set(17.5, 3.55, -5.5);
  group.add(banner);
  const wallCap = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.24, 11.24), toonMat('#1f365c'));
  wallCap.position.set(17.5, 4.3, -5.5);
  group.add(wallCap);

  // Glowing cartoon Vending Machine
  const vendBodyMat = toyMat('#e74c3c', { roughness: 0.45, metalness: 0.15 });
  const vendFrontMat = new THREE.MeshStandardMaterial({
    map: vendTex,
    roughness: 0.35,
    emissive: '#fff4df',
    emissiveMap: vendTex,
    emissiveIntensity: 0.38,
  });
  addBoxMeshAndCollider(
    group, physics, 16.3, 1.25, -5.5, 1.1, 2.5, 1.8,
    [vendBodyMat, vendFrontMat, vendBodyMat, vendBodyMat, vendBodyMat, vendBodyMat],
    'vending_machine'
  );

  // --- Merged wooden shipping crates ---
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
  const crateGeos: THREE.BufferGeometry[] = [];
  crateSpecs.forEach((c) => {
    crateGeos.push(makeBoxGeo(c.sx, c.sy, c.sz, c.x, c.y, c.z, 0));
    physics.addBox({
      minX: c.x - c.sx / 2, maxX: c.x + c.sx / 2,
      minY: c.y - c.sy / 2, maxY: c.y + c.sy / 2,
      minZ: c.z - c.sz / 2, maxZ: c.z + c.sz / 2,
      tag: 'crate',
    });
  });
  const crateMesh = new THREE.Mesh(mergeOrThrow(crateGeos, 'crates'), crateMat);
  crateMesh.castShadow = true;
  crateMesh.receiveShadow = true;
  group.add(crateMesh);

  // --- Merged striped concrete half-barriers ---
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
  const barrierGeos: THREE.BufferGeometry[] = [];
  barrierSpecs.forEach((b) => {
    barrierGeos.push(makeBoxGeo(b.sx, b.sy, b.sz, b.x, b.y, b.z, 0, 1 / 2.1, 0));
    physics.addBox({
      minX: b.x - b.sx / 2, maxX: b.x + b.sx / 2,
      minY: b.y - b.sy / 2, maxY: b.y + b.sy / 2,
      minZ: b.z - b.sz / 2, maxZ: b.z + b.sz / 2,
      tag: 'barrier',
    });
  });
  const barrierMesh = new THREE.Mesh(mergeOrThrow(barrierGeos, 'barriers'), barrierMat);
  barrierMesh.castShadow = true;
  barrierMesh.receiveShadow = true;
  group.add(barrierMesh);

  // --- Properly oriented AC outdoor units (2 draw calls total!) ---
  const acSpecs: Array<{ x: number; y: number; z: number; w: number; h: number; d: number; rotY: number }> = [
    { x: -10, y: PLATFORM_Y + 0.7, z: -15.6, w: 2.0, h: 1.4, d: 1.3, rotY: 0 },
    { x: -7.5, y: PLATFORM_Y + 0.7, z: -15.6, w: 2.0, h: 1.4, d: 1.3, rotY: 0 },
    { x: 10, y: PLATFORM_Y + 0.7, z: 15.6, w: 2.0, h: 1.4, d: 1.3, rotY: Math.PI },
    { x: 7.5, y: PLATFORM_Y + 0.7, z: 15.6, w: 2.0, h: 1.4, d: 1.3, rotY: Math.PI },
    { x: 14.2, y: 0.75, z: -19.5, w: 2.2, h: 1.5, d: 1.4, rotY: 0 },
    { x: -14.2, y: 0.75, z: 19.5, w: 2.2, h: 1.5, d: 1.4, rotY: Math.PI },
    { x: -20.5, y: 0.75, z: 1.5, w: 2.2, h: 1.5, d: 1.4, rotY: Math.PI / 2 },
    { x: 20.5, y: 0.75, z: 14.5, w: 2.2, h: 1.5, d: 1.4, rotY: -Math.PI / 2 },
  ];
  const acBodyMat = toyMat('#e6edf3', { roughness: 0.62, metalness: 0.16 });
  const acFrontMat = new THREE.MeshStandardMaterial({ map: acGrillTex, roughness: 0.54, metalness: 0.16 });
  const acBodyGeos: THREE.BufferGeometry[] = [];
  const acFrontGeos: THREE.BufferGeometry[] = [];
  acSpecs.forEach((a) => {
    acBodyGeos.push(makeBoxGeo(a.w, a.h, a.d, a.x, a.y, a.z, a.rotY));
    const panel = new THREE.PlaneGeometry(a.w * 0.96, a.h * 0.94);
    const localPos = new THREE.Vector3(0, 0, a.d / 2 + 0.012);
    const quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a.rotY);
    localPos.applyQuaternion(quat).add(new THREE.Vector3(a.x, a.y, a.z));
    panel.applyMatrix4(new THREE.Matrix4().compose(localPos, quat, new THREE.Vector3(1, 1, 1)));
    acFrontGeos.push(panel);

    const rotated = Math.abs(Math.sin(a.rotY)) > 0.5;
    const bx = rotated ? a.d : a.w;
    const bz = rotated ? a.w : a.d;
    physics.addBox({
      minX: a.x - bx / 2, maxX: a.x + bx / 2,
      minY: a.y - a.h / 2, maxY: a.y + a.h / 2,
      minZ: a.z - bz / 2, maxZ: a.z + bz / 2,
      tag: 'ac_unit',
    });
  });
  const acBodyMesh = new THREE.Mesh(mergeOrThrow(acBodyGeos, 'acBodies'), acBodyMat);
  acBodyMesh.castShadow = true;
  acBodyMesh.receiveShadow = true;
  const acFrontMesh = new THREE.Mesh(mergeOrThrow(acFrontGeos, 'acFronts'), acFrontMat);
  acFrontMesh.receiveShadow = true;
  group.add(acBodyMesh, acFrontMesh);

  // --- Instanced cel-shaded traffic cones ---
  const conePositions: Array<[number, number, number]> = [
    [-5.5, 0, -9.8], [4.4, 0, -10.5], [4.4, 0, -15.6],
    [5.5, 0, 9.8], [-4.4, 0, 10.5], [-4.4, 0, 15.6],
    [16.0, 0, 0.8], [19.2, 0, 0.8], [-19.5, 0, -10.2],
    [19.5, 0, 10.2], [-2.5, 0, -5.8], [2.5, 0, 5.8],
  ];
  const coneMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(0.28, 0.74, 12), toonMat('#ff6d24'), conePositions.length);
  coneMesh.castShadow = true;
  const coneBand = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.17, 0.15, 12), toonMat('#ffffff'), conePositions.length);
  const coneBase = new THREE.InstancedMesh(new THREE.BoxGeometry(0.62, 0.08, 0.62), toonMat('#232d42'), conePositions.length);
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

  // --- Multi-layered anime citrus trees in terracotta planters! ---
  const potPositions: Array<[number, number, number]> = [
    [-21.8, 0, -21.8], [21.8, 0, -21.8], [-21.8, 0, 21.8], [21.8, 0, 21.8],
    [-21.8, 0, -5], [21.8, 0, 5], [-6.2, PLATFORM_Y, -16.2], [6.2, PLATFORM_Y, 16.2],
  ];
  const pots = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.68, 0.48, 0.72, 10), toonMat('#d96e43'), potPositions.length);
  pots.castShadow = true;
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.2, 1.35, 7), toonMat('#7a4b2a'), potPositions.length);
  trunks.castShadow = true;
  const leafDark = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.76, 1), toonMat('#2ea44f'), potPositions.length * 2);
  leafDark.castShadow = true;
  const leafBright = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.56, 1), toonMat('#69d84f'), potPositions.length);
  leafBright.castShadow = true;
  const citrusOranges = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 8, 6), toonMat('#ff9f1c'), potPositions.length * 2);

  potPositions.forEach(([x, y, z], i) => {
    dummy.position.set(x, y + 0.36, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    pots.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, y + 1.15, z);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, y + 1.85, z);
    dummy.scale.set(1.12, 0.92, 1.05);
    dummy.updateMatrix();
    leafDark.setMatrixAt(i * 2, dummy.matrix);

    dummy.position.set(x + 0.4, y + 1.55, z - 0.28);
    dummy.scale.set(0.72, 0.66, 0.72);
    dummy.updateMatrix();
    leafDark.setMatrixAt(i * 2 + 1, dummy.matrix);

    dummy.position.set(x - 0.24, y + 2.32, z + 0.16);
    dummy.scale.set(1.0, 0.85, 1.0);
    dummy.updateMatrix();
    leafBright.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x + 0.52, y + 1.82, z + 0.38);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    citrusOranges.setMatrixAt(i * 2, dummy.matrix);

    dummy.position.set(x - 0.44, y + 2.05, z - 0.25);
    dummy.updateMatrix();
    citrusOranges.setMatrixAt(i * 2 + 1, dummy.matrix);
  });
  pots.instanceMatrix.needsUpdate = true;
  trunks.instanceMatrix.needsUpdate = true;
  leafDark.instanceMatrix.needsUpdate = true;
  leafBright.instanceMatrix.needsUpdate = true;
  citrusOranges.instanceMatrix.needsUpdate = true;
  group.add(pots, trunks, leafDark, leafBright, citrusOranges);

  // Exterior anime landmarks
  addWaterTower(group, -28.5, -24.5);
  addPenthouseShed(group, -28.5, 6.0);

  // --- Vivid sunset city skyline with rooftop crowns ---
  const skylineColors = ['#ffd9c7', '#c2daf7', '#e6d4f2', '#c8ece6', '#f7dfb8'];
  const skylineCount = 30;
  const skylineMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ map: windowTex, color: '#ffffff', roughness: 0.85 }),
    skylineCount
  );
  const spireMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), toonMat('#3d5470'), 12);
  const color = new THREE.Color();
  for (let i = 0; i < skylineCount; i++) {
    const angle = (i / skylineCount) * Math.PI * 2;
    const dist = 46 + ((i * 19) % 26);
    const w = 8 + ((i * 7) % 10);
    const d = 8 + ((i * 11) % 10);
    const h = 24 + ((i * 13) % 36);
    const sx = Math.cos(angle) * dist;
    const sz = Math.sin(angle) * dist;
    dummy.position.set(sx, h / 2 - 28, sz);
    dummy.rotation.set(0, (i % 4) * 0.12, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    skylineMesh.setMatrixAt(i, dummy.matrix);
    color.set(skylineColors[i % skylineColors.length]);
    skylineMesh.setColorAt(i, color);

    if (i < 12) {
      dummy.position.set(sx, h - 28 + 3.2, sz);
      dummy.scale.set(0.32, 6.4, 0.32);
      dummy.updateMatrix();
      spireMesh.setMatrixAt(i, dummy.matrix);
    }
  }
  skylineMesh.instanceMatrix.needsUpdate = true;
  if (skylineMesh.instanceColor) skylineMesh.instanceColor.needsUpdate = true;
  spireMesh.instanceMatrix.needsUpdate = true;
  group.add(skylineMesh, spireMesh);

  // Spawn 0 opens onto a panoramic wide-open rooftop vista (center court + bunting + posters + sunset sky!)
  const spawnPoints = [
    new THREE.Vector3(-19.0, 0.05, 16.5),
    new THREE.Vector3(19.0, 0.05, -16.5),
    new THREE.Vector3(-19.5, 0.05, -18.5),
    new THREE.Vector3(19.5, 0.05, 18.5),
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
