import * as THREE from 'three';
import { CharacterId } from '../data/characters';
import { StatusEffectType, WEAPONS, WeaponConfig } from '../data/weapons';
import { AudioSynth } from '../engine/AudioSynth';
import { AABB, getRampHeightAt, Ramp } from '../engine/Physics';
import {
  addToonOutline,
  disposeOwnedMaterialTextures,
  getCoffeeSleeveTexture,
  toonMat,
  toyMat,
} from '../engine/StylizedMaterials';
import { buildFirstPersonHands } from './CharacterFactory';
import type { TeamId } from './TeamConfig';

export interface CombatTarget {
  id: string;
  name: string;
  team?: TeamId;
  pos: THREE.Vector3; // feet position
  radius: number;
  height: number;
  alive: boolean;
}

export interface HitEvent {
  attackerId: string;
  attackerName: string;
  targetId: string;
  damage: number;
  knockback: THREE.Vector3;
  statusEffect: StatusEffectType;
  statusDurationMs: number;
  weapon: WeaponConfig;
}

interface RayHit {
  t: number;
  normal: THREE.Vector3;
}

interface ActiveProjectile {
  mesh: THREE.Object3D;
  vel: THREE.Vector3;
  gravityScale: number;
  life: number;
  attackerId: string;
  attackerName: string;
  attackerTeam: TeamId;
  weapon: WeaponConfig;
}

interface CoffeePuddle {
  mesh: THREE.Mesh;
  steamMesh: THREE.Mesh;
  pos: THREE.Vector3;
  normal: THREE.Vector3;
  radius: number;
  life: number;
  attackerId: string;
  attackerName: string;
  attackerTeam: TeamId;
  weapon: WeaponConfig;
  tickTimer: number;
}

interface TransientFx {
  mesh: THREE.Object3D;
  vel?: THREE.Vector3;
  angVel?: THREE.Vector3;
  life: number;
  maxLife: number;
  delay?: number;
  grow?: number;
  feather?: boolean;
  drag?: number;
  flutterPhase?: number;
  baseOpacity?: number;
}

const WEAPON_MOUNT_POS = new THREE.Vector3(0.28, -0.22, -0.34);
const UP = new THREE.Vector3(0, 1, 0);

let sharedFeatherGeo: THREE.BufferGeometry | null = null;

/** Flat double-sided curved diamond feather blade for rubber duck explosions! */
function getFeatherGeometry(): THREE.BufferGeometry {
  if (sharedFeatherGeo) return sharedFeatherGeo;
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.22);
  shape.quadraticCurveTo(0.11, -0.05, 0.08, 0.14);
  shape.quadraticCurveTo(0.02, 0.24, 0, 0.26);
  shape.quadraticCurveTo(-0.02, 0.24, -0.08, 0.14);
  shape.quadraticCurveTo(-0.11, -0.05, 0, -0.22);

  const geo = new THREE.ShapeGeometry(shape, 5);
  // Subtle organic arch so feathers catch light at any tumble angle
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    pos.setZ(i, (px * px) * 2.2 - (py * py) * 0.45);
  }
  geo.computeVertexNormals();
  geo.userData.shared = true;
  sharedFeatherGeo = geo;
  return geo;
}

export function buildWeaponViewModel(weaponId: string): THREE.Group {
  const g = new THREE.Group();
  g.name = `Weapon_${weaponId}`;

  if (weaponId === 'duck_bazooka') {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.086, 0.098, 0.8, 16), toonMat('#507840'));
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, 0, -0.14);
    addToonOutline(tube, 0.008);
    g.add(tube);

    const rearBell = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.128, 0.14, 16), toonMat('#38572d'));
    rearBell.rotation.x = Math.PI / 2;
    rearBell.position.set(0, 0, 0.24);
    addToonOutline(rearBell, 0.008);
    g.add(rearBell);

    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.102, 0.102, 0.09, 16), toonMat('#ffd43b'));
    band.rotation.x = Math.PI / 2;
    band.position.set(0, 0, -0.45);
    addToonOutline(band, 0.007);
    g.add(band);

    const duckHead = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 10), toonMat('#ffe033'));
    duckHead.position.set(-0.02, 0.068, -0.53);
    addToonOutline(duckHead, 0.007);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.09, 10), toonMat('#ff7b1c'));
    beak.rotation.x = -Math.PI / 2;
    beak.position.set(-0.02, 0.056, -0.635);
    addToonOutline(beak, 0.006);
    const eyeMat = toonMat('#1e222b');
    [-0.06, 0.02].forEach((ex) => {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.015, 8, 8), eyeMat);
      e.position.set(ex, 0.102, -0.595);
      g.add(e);
    });
    // Cute duck crest tuft peeking right above the launcher rim in FPS view!
    const tuft = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 6), toonMat('#ffea70'));
    tuft.position.set(-0.02, 0.155, -0.53);
    g.add(duckHead, beak, tuft);
  } else if (weaponId === 'stapler_smg') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.052, 0.5), toyMat('#dce2ea', { roughness: 0.24, metalness: 0.88, bump: false }));
    base.position.set(0, -0.042, -0.18);
    addToonOutline(base, 0.007);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.025, 0.4), toyMat('#9aa6b5', { roughness: 0.26, metalness: 0.88, bump: false }));
    rail.position.set(0, -0.008, -0.18);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.088, 0.47), toonMat('#2b8aff'));
    top.position.set(0, 0.032, -0.16);
    top.rotation.x = -0.04;
    addToonOutline(top, 0.007);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.132, 0.02, 0.12), toonMat('#ffd43b'));
    stripe.position.set(0, 0.055, -0.32);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.16, 0.1), toonMat('#252d40'));
    grip.position.set(0, -0.12, -0.02);
    grip.rotation.x = 0.2;
    addToonOutline(grip, 0.007);
    g.add(base, rail, top, stripe, grip);
  } else if (weaponId === 'megaphone_shotgun') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.135, 0.28), toonMat('#fff8f0'));
    body.position.set(0, -0.02, -0.08);
    addToonOutline(body, 0.007);
    const cone = new THREE.Mesh(
      new THREE.CylinderGeometry(0.175, 0.062, 0.44, 20, 1, true),
      toonMat('#ff565c', { side: THREE.DoubleSide })
    );
    cone.rotation.x = Math.PI / 2;
    cone.position.set(0, 0, -0.39);
    const coneStripe = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.018, 8, 20), toonMat('#ffffff'));
    coneStripe.position.set(0, 0, -0.38);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.022, 8, 20), toonMat('#fff5f5'));
    rim.position.set(0, 0, -0.61);
    addToonOutline(rim, 0.007);
    const centerCap = new THREE.Mesh(new THREE.SphereGeometry(0.054, 10, 8), toonMat('#253147'));
    centerCap.position.set(0, 0, -0.32);
    g.add(body, cone, coneStripe, rim, centerCap);
  } else if (weaponId === 'plunger_sniper') {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.095, 0.56), toonMat('#85542e'));
    stock.position.set(0, -0.03, -0.12);
    addToonOutline(stock, 0.007);
    const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.09, 0.07), toyMat('#f2c04b', { roughness: 0.26, metalness: 0.88, bump: false }));
    clamp.position.set(0, -0.01, -0.36);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.56, 12), toonMat('#e6be8a'));
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.01, -0.45);
    addToonOutline(barrel, 0.006);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.24, 14), toonMat('#242c3c'));
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.09, -0.18);
    addToonOutline(scope, 0.006);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.034, 12), new THREE.MeshBasicMaterial({ color: '#74c0fc' }));
    lens.position.set(0, 0.09, -0.305);
    lens.rotation.y = Math.PI;
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.118, 0.14, 16), toonMat('#eb3333'));
    cup.rotation.x = Math.PI / 2;
    cup.position.set(0, 0.01, -0.75);
    addToonOutline(cup, 0.007);
    const cupLip = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.016, 8, 16), toonMat('#c92a2a'));
    cupLip.position.set(0, 0.01, -0.82);
    g.add(stock, clamp, barrel, scope, lens, cup, cupLip);
  } else {
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.094, 0.38, 18), toonMat('#fff7ee'));
    drum.rotation.x = Math.PI / 2;
    drum.position.set(0, 0, -0.2);
    addToonOutline(drum, 0.008);
    const sleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.116, 0.105, 0.15, 18),
      new THREE.MeshStandardMaterial({ map: getCoffeeSleeveTexture(), roughness: 0.78 })
    );
    sleeve.rotation.x = Math.PI / 2;
    sleeve.position.set(0, 0, -0.2);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.126, 0.126, 0.045, 18), toonMat('#382822'));
    lid.rotation.x = Math.PI / 2;
    lid.position.set(0, 0, -0.4);
    addToonOutline(lid, 0.007);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.22, 14), toyMat('#f2bd59', { roughness: 0.26, metalness: 0.88, bump: false }));
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, 0, -0.5);
    addToonOutline(tube, 0.006);
    g.add(drum, sleeve, lid, tube);
  }

  return g;
}

/** Upgraded cel-shaded rubber duck projectile with normal-extruded outline. */
function buildRubberDuckProjectile(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), toonMat('#ffe033'));
  body.scale.set(0.95, 0.82, 1.2);
  addToonOutline(body, 0.012);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), toonMat('#ffe033'));
  head.position.set(0, 0.18, -0.14);
  addToonOutline(head, 0.011);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 10), toonMat('#ff7b1c'));
  beak.rotation.x = -Math.PI / 2;
  beak.position.set(0, 0.16, -0.3);
  addToonOutline(beak, 0.009);
  const eyeMat = toonMat('#1e222b');
  [-0.065, 0.065].forEach((ex) => {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), eyeMat);
    e.position.set(ex, 0.22, -0.26);
    g.add(e);
  });
  g.add(body, head, beak);
  return g;
}

/** Upgraded toilet plunger projectile with toyMat wood + rubber cup + cel outline. */
function buildPlungerProjectile(): THREE.Group {
  const g = new THREE.Group();
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.65, 10), toyMat('#d4a373', { roughness: 0.68 }));
  stick.rotation.x = Math.PI / 2;
  stick.position.set(0, 0, 0.22);
  addToonOutline(stick, 0.008);
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.14, 0.18, 14), toyMat('#e03131', { roughness: 0.34, bump: false }));
  cup.rotation.x = Math.PI / 2;
  cup.position.set(0, 0, -0.14);
  addToonOutline(cup, 0.011);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.138, 0.016, 8, 14), toyMat('#c92a2a', { roughness: 0.34, bump: false }));
  lip.position.set(0, 0, -0.23);
  g.add(stick, cup, lip);
  return g;
}

/** Upgraded coffee grenade cup projectile with shared `996` sleeve texture & cel outline. */
function buildCoffeeProjectile(): THREE.Group {
  const g = new THREE.Group();
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.1, 0.28, 14), toyMat('#faf3ea', { roughness: 0.7 }));
  addToonOutline(cup, 0.011);
  const sleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.134, 0.116, 0.11, 14),
    new THREE.MeshStandardMaterial({ map: getCoffeeSleeveTexture(), roughness: 0.78 })
  );
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.148, 0.045, 14), toyMat('#2d221e', { roughness: 0.42 }));
  lid.position.y = 0.16;
  addToonOutline(lid, 0.01);
  g.add(cup, sleeve, lid);
  return g;
}

/** Ray-AABB intersection returning exact hit distance `t` AND struck face normal. */
function rayIntersectAABB(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  box: AABB,
  maxDist: number
): RayHit | null {
  let tmin = 0;
  let tmax = maxDist;
  let hitAxis = -1;
  let hitSign = 1;

  const checkAxis = (axis: number, o: number, d: number, minB: number, maxB: number): boolean => {
    if (Math.abs(d) < 1e-6) return o >= minB && o <= maxB;
    const inv = 1 / d;
    let t1 = (minB - o) * inv;
    let t2 = (maxB - o) * inv;
    let sign = -1;
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      sign = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      hitAxis = axis;
      hitSign = sign;
    }
    tmax = Math.min(tmax, t2);
    return tmin <= tmax;
  };

  if (!checkAxis(0, origin.x, dir.x, box.minX, box.maxX)) return null;
  if (!checkAxis(1, origin.y, dir.y, box.minY, box.maxY)) return null;
  if (!checkAxis(2, origin.z, dir.z, box.minZ, box.maxZ)) return null;

  if (tmin < 0 || tmin > maxDist) return null;
  const normal = new THREE.Vector3(
    hitAxis === 0 ? hitSign : 0,
    hitAxis === 1 ? hitSign : 0,
    hitAxis === 2 ? hitSign : 0
  );
  if (hitAxis === -1) normal.set(0, 1, 0);
  return { t: tmin, normal };
}

/** Exact ray-plane intersection bounded by a walkable Ramp, returning the sloped surface normal. */
function rayIntersectRamp(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  ramp: Ramp,
  maxDist: number
): RayHit | null {
  const run = ramp.dir === '+x' || ramp.dir === '-x' ? ramp.maxX - ramp.minX : ramp.maxZ - ramp.minZ;
  const rise = ramp.yEnd - ramp.yStart;
  const n = new THREE.Vector3(0, run, 0);
  if (ramp.dir === '+x') n.x = -rise;
  else if (ramp.dir === '-x') n.x = rise;
  else if (ramp.dir === '+z') n.z = -rise;
  else n.z = rise;
  n.normalize();

  const denom = n.dot(dir);
  if (Math.abs(denom) < 1e-5) return null;

  const p0 = new THREE.Vector3(
    (ramp.minX + ramp.maxX) / 2,
    getRampHeightAt(ramp, (ramp.minX + ramp.maxX) / 2, (ramp.minZ + ramp.maxZ) / 2),
    (ramp.minZ + ramp.maxZ) / 2
  );
  const t = p0.sub(origin).dot(n) / denom;
  if (t < 0 || t > maxDist) return null;

  const hx = origin.x + dir.x * t;
  const hz = origin.z + dir.z * t;
  if (hx < ramp.minX || hx > ramp.maxX || hz < ramp.minZ || hz > ramp.maxZ) return null;
  if (denom > 0) n.negate();
  return { t, normal: n };
}

export class WeaponSystem {
  public currentWeaponIdx = 0;
  public readonly ammo: number[] = WEAPONS.map((w) => w.magSize);
  public isReloading = false;
  public reloadProgress = 0;
  public recoilPitchKick = 0;
  public screenShake = 0;
  public onLocalFire?: (weaponIdx: number, origin: THREE.Vector3, dir: THREE.Vector3) => void;

  private readonly scene: THREE.Scene;
  private readonly vmScene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly boxes: AABB[];
  private readonly ramps: Ramp[];
  private readonly audio: AudioSynth;
  private readonly onHit: (hit: HitEvent) => void;

  private readonly vmRoot = new THREE.Group();
  private handsGroup: THREE.Group | null = null;
  private weaponMesh: THREE.Group | null = null;
  private readonly muzzleFlash: THREE.Mesh;

  private cooldownTimer = 0;
  private reloadTimer = 0;
  private recoilOffset = 0;
  private muzzleTimer = 0;
  private swayTime = 0;

  private readonly projectiles: ActiveProjectile[] = [];
  private readonly puddles: CoffeePuddle[] = [];
  private readonly effects: TransientFx[] = [];
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    vmScene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    boxes: AABB[],
    ramps: Ramp[],
    audio: AudioSynth,
    initialCharId: CharacterId,
    onHit: (hit: HitEvent) => void
  ) {
    this.scene = scene;
    this.vmScene = vmScene;
    this.camera = camera;
    this.boxes = boxes;
    this.ramps = ramps;
    this.audio = audio;
    this.onHit = onHit;

    // Lives inside dedicated vmScene -> zero weapon/hand clipping into walls!
    this.vmRoot.name = 'ViewModelRig';
    this.vmScene.add(this.vmRoot);

    this.muzzleFlash = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11, 0),
      new THREE.MeshBasicMaterial({ color: '#fff3a1', transparent: true, opacity: 0.92 })
    );
    this.muzzleFlash.visible = false;
    this.vmRoot.add(this.muzzleFlash);

    this.setCharacterHands(initialCharId);
    this.selectWeapon(0, true);
  }

  public getCurrentWeapon(): WeaponConfig {
    return WEAPONS[this.currentWeaponIdx];
  }

  public getCurrentAmmo(): number {
    return this.ammo[this.currentWeaponIdx];
  }

  public refillAllAmmo(): void {
    WEAPONS.forEach((w, i) => {
      this.ammo[i] = w.magSize;
    });
    this.isReloading = false;
    this.reloadTimer = 0;
    this.reloadProgress = 0;
  }

  public setCharacterHands(charId: CharacterId): void {
    if (this.handsGroup) {
      this.vmRoot.remove(this.handsGroup);
      this.disposeSubtree(this.handsGroup);
    }
    const rig = buildFirstPersonHands(charId);
    this.handsGroup = rig.root;
    this.vmRoot.add(this.handsGroup);
  }

  public selectWeapon(index: number, silent = false): void {
    const clamped = ((index % WEAPONS.length) + WEAPONS.length) % WEAPONS.length;
    if (clamped === this.currentWeaponIdx && this.weaponMesh) return;
    this.currentWeaponIdx = clamped;
    this.isReloading = false;
    this.reloadTimer = 0;
    this.reloadProgress = 0;

    if (this.weaponMesh) {
      this.vmRoot.remove(this.weaponMesh);
      this.disposeSubtree(this.weaponMesh);
    }
    const w = WEAPONS[clamped];
    this.weaponMesh = buildWeaponViewModel(w.id);
    this.weaponMesh.position.copy(WEAPON_MOUNT_POS);
    this.vmRoot.add(this.weaponMesh);

    // Precisely align muzzle flash to this weapon's real barrel tip!
    const [mx, my, mz] = w.muzzleLocalOffset;
    this.muzzleFlash.position.set(
      WEAPON_MOUNT_POS.x + mx,
      WEAPON_MOUNT_POS.y + my,
      WEAPON_MOUNT_POS.z + mz
    );

    if (!silent) {
      this.audio.playSwap();
    }
  }

  public cycleWeapon(delta: number): void {
    this.selectWeapon(this.currentWeaponIdx + delta);
  }

  public startReload(): boolean {
    const w = this.getCurrentWeapon();
    if (this.isReloading || this.ammo[this.currentWeaponIdx] >= w.magSize) return false;
    this.isReloading = true;
    this.reloadTimer = w.reloadMs / 1000;
    this.reloadProgress = 0;
    this.audio.playReload();
    return true;
  }

  public setViewModelVisible(visible: boolean): void {
    this.vmRoot.visible = visible;
  }

  /** Computes the current weapon muzzle in main world space for crisp tracer & projectile spawns. */
  private getPlayerWorldMuzzle(origin: THREE.Vector3, forward: THREE.Vector3, weapon: WeaponConfig): THREE.Vector3 {
    this.tmpRight.crossVectors(forward, UP).normalize();
    this.tmpUp.crossVectors(this.tmpRight, forward).normalize();
    const [mx, my, mz] = weapon.muzzleLocalOffset;
    const ox = WEAPON_MOUNT_POS.x + mx;
    const oy = WEAPON_MOUNT_POS.y + my;
    const oz = -(WEAPON_MOUNT_POS.z + mz); // forward distance in front of camera
    return origin
      .clone()
      .addScaledVector(this.tmpRight, ox * 0.85)
      .addScaledVector(this.tmpUp, oy * 0.85)
      .addScaledVector(forward, Math.max(0.55, oz * 0.82));
  }

  public tryPlayerFire(
    attackerId: string,
    attackerName: string,
    targets: CombatTarget[],
    touchAimAssist: boolean,
    attackerTeam: TeamId = 'none'
  ): boolean {
    if (this.isReloading || this.cooldownTimer > 0) return false;
    const w = this.getCurrentWeapon();
    if (this.ammo[this.currentWeaponIdx] <= 0) {
      this.startReload();
      return false;
    }

    this.ammo[this.currentWeaponIdx] -= 1;
    this.cooldownTimer = w.fireRateMs / 1000;
    this.recoilOffset = Math.min(0.14, this.recoilOffset + 0.08);
    this.recoilPitchKick = w.selfRecoilKick;
    this.muzzleTimer = 0.06;
    this.muzzleFlash.visible = true;
    this.muzzleFlash.rotation.z = Math.random() * Math.PI;
    this.muzzleFlash.scale.setScalar(w.id === 'megaphone_shotgun' ? 1.35 : w.id === 'duck_bazooka' ? 1.2 : 0.9);

    if (w.id === 'megaphone_shotgun') {
      this.screenShake = Math.max(this.screenShake, 0.02);
    } else if (w.id === 'duck_bazooka') {
      this.screenShake = Math.max(this.screenShake, 0.015);
    }

    const origin = new THREE.Vector3();
    const forward = new THREE.Vector3();
    this.camera.getWorldPosition(origin);
    this.camera.getWorldDirection(forward);
    const muzzleWorld = this.getPlayerWorldMuzzle(origin, forward, w);
    this.onLocalFire?.(this.currentWeaponIdx, origin, forward);

    this.fireFromRay(
      attackerId,
      attackerName,
      origin,
      forward,
      w,
      targets,
      touchAimAssist ? 1.25 : 1.0,
      1.0,
      muzzleWorld,
      attackerTeam
    );

    if (this.ammo[this.currentWeaponIdx] <= 0) {
      this.startReload();
    }
    return true;
  }

  public fireFromRay(
    attackerId: string,
    attackerName: string,
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    weapon: WeaponConfig,
    targets: CombatTarget[],
    hitboxScale = 1.0,
    sfxDistanceScale = 1.0,
    tracerStartOverride?: THREE.Vector3,
    attackerTeam: TeamId = 'none'
  ): void {
    this.audio.playWeaponFire(weapon.sfxType, sfxDistanceScale);

    if (weapon.fireMode === 'hitscan') {
      const pellets = weapon.pellets ?? 1;
      for (let p = 0; p < pellets; p++) {
        const rayDir = dir.clone();
        if (weapon.spreadRad > 0) {
          rayDir.x += (Math.random() - 0.5) * weapon.spreadRad * 2;
          rayDir.y += (Math.random() - 0.5) * weapon.spreadRad * 2;
          rayDir.z += (Math.random() - 0.5) * weapon.spreadRad * 2;
          rayDir.normalize();
        }
        this.resolveHitscanRay(
          attackerId,
          attackerName,
          origin,
          rayDir,
          weapon,
          targets,
          hitboxScale,
          tracerStartOverride,
          attackerTeam
        );
      }
      if (weapon.id === 'megaphone_shotgun') {
        const waveStart = tracerStartOverride ?? origin.clone().addScaledVector(dir, 0.75);
        this.spawnMegaphoneWave(waveStart, dir);
      }
    } else {
      const spawnPos = tracerStartOverride
        ? tracerStartOverride.clone()
        : origin.clone().addScaledVector(dir, 0.75);
      const speed = weapon.projectileSpeed ?? 24;
      const projDir = dir.clone();
      if (weapon.spreadRad > 0) {
        projDir.x += (Math.random() - 0.5) * weapon.spreadRad;
        projDir.y += (Math.random() - 0.5) * weapon.spreadRad;
        projDir.z += (Math.random() - 0.5) * weapon.spreadRad;
        projDir.normalize();
      }
      const mesh =
        weapon.id === 'duck_bazooka'
          ? buildRubberDuckProjectile()
          : weapon.id === 'plunger_sniper'
          ? buildPlungerProjectile()
          : buildCoffeeProjectile();
      mesh.position.copy(spawnPos);
      mesh.lookAt(spawnPos.clone().add(projDir));
      this.scene.add(mesh);

      this.projectiles.push({
        mesh,
        vel: projDir.multiplyScalar(speed),
        gravityScale: weapon.gravityScale ?? 0.25,
        life: 3.5,
        attackerId,
        attackerName,
        attackerTeam,
        weapon,
      });
    }
  }

  private findClosestWorldHit(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): RayHit | null {
    let best: RayHit | null = null;
    for (let i = 0; i < this.boxes.length; i++) {
      const hit = rayIntersectAABB(origin, dir, this.boxes[i], best ? best.t : maxDist);
      if (hit) best = hit;
    }
    for (let i = 0; i < this.ramps.length; i++) {
      const hit = rayIntersectRamp(origin, dir, this.ramps[i], best ? best.t : maxDist);
      if (hit) best = hit;
    }
    return best;
  }

  private isSameTeam(attackerTeam: TeamId, targetTeam?: TeamId): boolean {
    return attackerTeam !== 'none' && targetTeam === attackerTeam;
  }

  private resolveHitscanRay(
    attackerId: string,
    attackerName: string,
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    weapon: WeaponConfig,
    targets: CombatTarget[],
    hitboxScale: number,
    tracerStartOverride?: THREE.Vector3,
    attackerTeam: TeamId = 'none'
  ): void {
    const maxDist = weapon.id === 'megaphone_shotgun' ? 20 : 65;
    const worldHit = this.findClosestWorldHit(origin, dir, maxDist);
    const bestWorldT = worldHit ? worldHit.t : maxDist;

    let hitTarget: CombatTarget | null = null;
    let bestTargetT = bestWorldT;
    for (const target of targets) {
      if (!target.alive || target.id === attackerId) continue;
      if (this.isSameTeam(attackerTeam, target.team)) continue;
      const hr = target.radius * hitboxScale;
      const box: AABB = {
        minX: target.pos.x - hr,
        maxX: target.pos.x + hr,
        minY: target.pos.y,
        maxY: target.pos.y + target.height,
        minZ: target.pos.z - hr,
        maxZ: target.pos.z + hr,
      };
      const hit = rayIntersectAABB(origin, dir, box, bestTargetT);
      if (hit && hit.t < bestTargetT) {
        bestTargetT = hit.t;
        hitTarget = target;
      }
    }

    const endPos = origin.clone().addScaledVector(dir, bestTargetT);
    const startPos = tracerStartOverride
      ? tracerStartOverride.clone()
      : origin.clone().addScaledVector(dir, 0.55);
    this.spawnTracer(startPos, endPos, weapon.accentColor);

    if (hitTarget) {
      const kb = dir.clone();
      kb.y = Math.max(0.28, kb.y + 0.3);
      kb.normalize().multiplyScalar(weapon.knockback);
      this.onHit({
        attackerId,
        attackerName,
        targetId: hitTarget.id,
        damage: weapon.damage,
        knockback: kb,
        statusEffect: weapon.statusEffect,
        statusDurationMs: weapon.statusDurationMs ?? 0,
        weapon,
      });
    }
  }

  private spawnTracer(from: THREE.Vector3, to: THREE.Vector3, color: string): void {
    const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
    const matLine = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.82 });
    const line = new THREE.Line(geo, matLine);
    this.scene.add(line);
    this.effects.push({ mesh: line, life: 0.08, maxLife: 0.08, baseOpacity: 0.82 });
  }

  /** Dual concentric megaphone shockwave rings (second ring slightly delayed!). */
  private spawnMegaphoneWave(origin: THREE.Vector3, dir: THREE.Vector3): void {
    const spawnRing = (color: string, radius: number, tube: number, speed: number, grow: number, life: number, delay: number) => {
      const ringGeo = new THREE.TorusGeometry(radius, tube, 8, 22);
      const ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.copy(origin).addScaledVector(dir, 0.55);
      ring.lookAt(ring.position.clone().add(dir));
      ring.visible = delay <= 0;
      this.scene.add(ring);
      this.effects.push({
        mesh: ring,
        vel: dir.clone().multiplyScalar(speed),
        life,
        maxLife: life,
        delay,
        grow,
        baseOpacity: 0.85,
      });
    };

    spawnRing('#ff6b6b', 0.32, 0.065, 19, 7.2, 0.26, 0);
    spawnRing('#fff3bf', 0.24, 0.042, 16.5, 9.6, 0.32, 0.065);
  }

  private spawnFeatherBurst(pos: THREE.Vector3, count: number): void {
    const featherGeo = getFeatherGeometry();
    const palette = ['#fffdf5', '#fff8d6', '#ffe066'];

    for (let i = 0; i < count; i++) {
      const color = palette[i % 3 === 0 ? 2 : i % 2];
      const m = new THREE.MeshBasicMaterial({
        color,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.96,
      });
      const feather = new THREE.Mesh(featherGeo, m);
      feather.position.copy(pos);
      const scale = 0.75 + Math.random() * 0.85;
      feather.scale.set(scale, scale, scale);
      feather.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);

      const speed = 4.5 + Math.random() * 6.5;
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        0.55 + Math.random() * 1.45,
        (Math.random() - 0.5) * 2
      )
        .normalize()
        .multiplyScalar(speed);
      const angVel = new THREE.Vector3(
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9
      );
      this.scene.add(feather);
      this.effects.push({
        mesh: feather,
        vel,
        angVel,
        life: 0.95 + Math.random() * 0.45,
        maxLife: 1.4,
        feather: true,
        drag: 2.2,
        flutterPhase: Math.random() * Math.PI * 2,
        baseOpacity: 0.96,
      });
    }
  }

  private spawnBurst(pos: THREE.Vector3, color: string, count: number, speed = 7.5): void {
    const geo = new THREE.SphereGeometry(0.085, 6, 6);
    for (let i = 0; i < count; i++) {
      const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 });
      const p = new THREE.Mesh(geo, m);
      p.position.copy(pos);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        0.5 + Math.random() * 1.4,
        (Math.random() - 0.5) * 2
      )
        .normalize()
        .multiplyScalar(speed * (0.5 + Math.random() * 0.7));
      this.scene.add(p);
      this.effects.push({ mesh: p, vel, life: 0.52, maxLife: 0.52, baseOpacity: 0.95 });
    }
  }

  private detonateAoE(
    pos: THREE.Vector3,
    hitNormal: THREE.Vector3,
    proj: ActiveProjectile,
    targets: CombatTarget[]
  ): void {
    const radius = proj.weapon.aoeRadius ?? 4.5;
    const normal = hitNormal.lengthSq() > 0.01 ? hitNormal.clone().normalize() : UP.clone();

    if (proj.weapon.id === 'duck_bazooka') {
      this.audio.playDuckExplode(0.85);
      // Expanding yellow cartoon shock dome + crisp ring + fluttering feathers!
      const boom = new THREE.Mesh(
        new THREE.SphereGeometry(0.6, 12, 10),
        new THREE.MeshBasicMaterial({ color: '#ffe033', transparent: true, opacity: 0.76 })
      );
      boom.position.copy(pos);
      this.scene.add(boom);
      this.effects.push({ mesh: boom, life: 0.28, maxLife: 0.28, grow: radius * 3.8, baseOpacity: 0.76 });

      const shockRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.45, 0.06, 6, 20),
        new THREE.MeshBasicMaterial({ color: '#fff3bf', transparent: true, opacity: 0.85 })
      );
      shockRing.position.copy(pos).addScaledVector(normal, 0.08);
      shockRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
      this.scene.add(shockRing);
      this.effects.push({ mesh: shockRing, life: 0.34, maxLife: 0.34, grow: radius * 1.9, baseOpacity: 0.85 });

      this.spawnFeatherBurst(pos, 18);
      this.spawnBurst(pos, '#ff922b', 6, 6.2);

      // Subtle camera shake if close to player
      const camPos = new THREE.Vector3();
      this.camera.getWorldPosition(camPos);
      const d = camPos.distanceTo(pos);
      if (d < 14) {
        this.screenShake = Math.max(this.screenShake, 0.028 * (1 - d / 14));
      }
    } else if (proj.weapon.id === 'coffee_launcher') {
      this.audio.playCoffeeSplash(0.9);
      this.spawnBurst(pos, '#6b3e1f', 10, 5.5);

      // Align puddle strictly to the struck surface normal (floor, ramp slope, or vertical wall!)
      const puddleMesh = new THREE.Mesh(
        new THREE.CircleGeometry(radius * 0.76, 20),
        new THREE.MeshBasicMaterial({ color: '#3b2416', transparent: true, opacity: 0.8, side: THREE.DoubleSide })
      );
      const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
      puddleMesh.quaternion.copy(quat);
      puddleMesh.position.copy(pos).addScaledVector(normal, 0.032);

      const steamMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.28, radius * 0.44, 0.95, 10, 1, true),
        new THREE.MeshBasicMaterial({
          color: '#f3e7dc',
          transparent: true,
          opacity: 0.24,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      steamMesh.quaternion.setFromUnitVectors(UP, normal);
      steamMesh.position.copy(pos).addScaledVector(normal, 0.52);

      this.scene.add(puddleMesh, steamMesh);
      this.puddles.push({
        mesh: puddleMesh,
        steamMesh,
        pos: pos.clone(),
        normal,
        radius: radius * 0.76,
        life: 5.0,
        attackerId: proj.attackerId,
        attackerName: proj.attackerName,
        attackerTeam: proj.attackerTeam,
        weapon: proj.weapon,
        tickTimer: 0.2,
      });
    }

    for (const target of targets) {
      if (!target.alive) continue;
      if (target.id === proj.attackerId && proj.weapon.id === 'duck_bazooka') {
        const dist = target.pos.distanceTo(pos);
        if (dist < radius) {
          const kbDir = target.pos.clone().sub(pos);
          kbDir.y = 0.85;
          kbDir.normalize();
          this.onHit({
            attackerId: proj.attackerId,
            attackerName: proj.attackerName,
            targetId: target.id,
            damage: 0,
            knockback: kbDir.multiplyScalar(proj.weapon.knockback * 0.42),
            statusEffect: 'none',
            statusDurationMs: 0,
            weapon: proj.weapon,
          });
        }
        continue;
      }
      if (target.id === proj.attackerId) continue;
      if (this.isSameTeam(proj.attackerTeam, target.team)) continue;

      const center = this.tmpVec.set(target.pos.x, target.pos.y + target.height * 0.5, target.pos.z);
      const dist = center.distanceTo(pos);
      if (dist > radius) continue;
      const falloff = Math.max(0.35, 1 - dist / (radius * 1.15));
      const kbDir = center.clone().sub(pos);
      kbDir.y = Math.max(0.55, kbDir.y + 0.45);
      kbDir.normalize();

      this.onHit({
        attackerId: proj.attackerId,
        attackerName: proj.attackerName,
        targetId: target.id,
        damage: Math.round(proj.weapon.damage * falloff),
        knockback: kbDir.multiplyScalar(proj.weapon.knockback * falloff),
        statusEffect: proj.weapon.statusEffect,
        statusDurationMs: proj.weapon.statusDurationMs ?? 0,
        weapon: proj.weapon,
      });
    }
  }

  public update(
    dt: number,
    playerMovingSpeed: number,
    targets: CombatTarget[],
    touchAimAssist: boolean
  ): void {
    this.swayTime += dt;

    if (this.cooldownTimer > 0) this.cooldownTimer = Math.max(0, this.cooldownTimer - dt);
    if (this.screenShake > 0) this.screenShake = Math.max(0, this.screenShake - dt * 0.14);

    if (this.isReloading) {
      const w = this.getCurrentWeapon();
      this.reloadTimer -= dt;
      this.reloadProgress = Math.max(0, Math.min(1, 1 - this.reloadTimer / (w.reloadMs / 1000)));
      if (this.reloadTimer <= 0) {
        this.ammo[this.currentWeaponIdx] = w.magSize;
        this.isReloading = false;
        this.reloadProgress = 0;
      }
    }

    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      if (this.muzzleTimer <= 0) this.muzzleFlash.visible = false;
    }

    // Viewmodel sway, recoil recovery & reload dip
    this.recoilOffset = Math.max(0, this.recoilOffset - dt * 0.48);
    this.recoilPitchKick = Math.max(0, this.recoilPitchKick - dt * 0.35);
    const swayAmp = Math.min(1, playerMovingSpeed / 8) * 0.014;
    const reloadDip = this.isReloading ? Math.sin(this.reloadProgress * Math.PI) * 0.24 : 0;
    this.vmRoot.position.set(
      Math.cos(this.swayTime * 4.5) * swayAmp,
      Math.sin(this.swayTime * 9) * swayAmp - reloadDip,
      this.recoilOffset
    );
    this.vmRoot.rotation.x = this.isReloading ? -0.45 * Math.sin(this.reloadProgress * Math.PI) : this.recoilOffset * 1.4;

    // Update projectiles with exact AABB + ramp face normal detection
    const hitboxMult = touchAimAssist ? 1.25 : 1.0;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.vel.y -= 20 * p.gravityScale * dt;

      const prevPos = p.mesh.position.clone();
      const stepDist = p.vel.length() * dt;
      this.tmpDir.copy(p.vel).normalize();

      const worldHit = this.findClosestWorldHit(prevPos, this.tmpDir, stepDist);
      let hitWall = worldHit !== null;
      let hitPos = worldHit
        ? prevPos.clone().addScaledVector(this.tmpDir, worldHit.t)
        : prevPos.clone().addScaledVector(this.tmpDir, stepDist);
      let hitNormal = worldHit ? worldHit.normal.clone() : UP.clone();

      let hitTarget: CombatTarget | null = null;
      const targetMaxT = worldHit ? worldHit.t : stepDist;
      for (const target of targets) {
        if (!target.alive || target.id === p.attackerId) continue;
        if (this.isSameTeam(p.attackerTeam, target.team)) continue;
        const r = target.radius * hitboxMult + 0.16;
        const box: AABB = {
          minX: target.pos.x - r,
          maxX: target.pos.x + r,
          minY: target.pos.y,
          maxY: target.pos.y + target.height,
          minZ: target.pos.z - r,
          maxZ: target.pos.z + r,
        };
        const hit = rayIntersectAABB(prevPos, this.tmpDir, box, targetMaxT);
        if (hit) {
          hitTarget = target;
          hitWall = false;
          hitPos = prevPos.clone().addScaledVector(this.tmpDir, hit.t);
          hitNormal = UP.clone();
          break;
        }
      }

      if (hitTarget || hitWall || p.life <= 0) {
        if (p.weapon.fireMode === 'aoe') {
          this.detonateAoE(hitPos, hitNormal, p, targets);
        } else if (hitTarget) {
          if (p.weapon.id === 'plunger_sniper') {
            this.audio.playPlungerPop(0.95);
          }
          this.spawnBurst(hitPos, p.weapon.accentColor, 6, 4.5);
          const kb = this.tmpDir.clone();
          kb.y = Math.max(0.25, kb.y + 0.25);
          kb.normalize().multiplyScalar(p.weapon.knockback);
          this.onHit({
            attackerId: p.attackerId,
            attackerName: p.attackerName,
            targetId: hitTarget.id,
            damage: p.weapon.damage,
            knockback: kb,
            statusEffect: p.weapon.statusEffect,
            statusDurationMs: p.weapon.statusDurationMs ?? 0,
            weapon: p.weapon,
          });
        }
        this.scene.remove(p.mesh);
        this.disposeSubtree(p.mesh);
        this.projectiles.splice(i, 1);
        continue;
      }

      p.mesh.position.copy(hitPos);
      if (p.weapon.id === 'coffee_launcher') {
        p.mesh.rotation.x += dt * 7;
        p.mesh.rotation.z += dt * 4;
      } else {
        p.mesh.lookAt(hitPos.clone().add(p.vel));
      }
    }

    // Update coffee puddles
    for (let i = this.puddles.length - 1; i >= 0; i--) {
      const pud = this.puddles[i];
      pud.life -= dt;
      pud.tickTimer -= dt;
      const pulse = Math.sin(this.swayTime * 4 + i) * 0.08;
      pud.steamMesh.position.copy(pud.pos).addScaledVector(pud.normal, 0.52 + pulse);
      if (pud.life < 1.0) {
        (pud.mesh.material as THREE.MeshBasicMaterial).opacity = 0.8 * pud.life;
        (pud.steamMesh.material as THREE.MeshBasicMaterial).opacity = 0.24 * pud.life;
      }

      if (pud.tickTimer <= 0) {
        pud.tickTimer = 0.65;
        for (const t of targets) {
          if (!t.alive) continue;
          if (t.id !== pud.attackerId && this.isSameTeam(pud.attackerTeam, t.team)) continue;
          const dx = t.pos.x - pud.pos.x;
          const dz = t.pos.z - pud.pos.z;
          const dy = Math.abs(t.pos.y - pud.pos.y);
          if (dx * dx + dz * dz <= pud.radius * pud.radius && dy < 1.5) {
            this.onHit({
              attackerId: pud.attackerId,
              attackerName: pud.attackerName,
              targetId: t.id,
              damage: t.id === pud.attackerId ? 0 : 4,
              knockback: new THREE.Vector3(),
              statusEffect: 'coffee_jitter',
              statusDurationMs: 3000,
              weapon: pud.weapon,
            });
          }
        }
      }

      if (pud.life <= 0) {
        this.scene.remove(pud.mesh, pud.steamMesh);
        pud.mesh.geometry.dispose();
        (pud.mesh.material as THREE.Material).dispose();
        pud.steamMesh.geometry.dispose();
        (pud.steamMesh.material as THREE.Material).dispose();
        this.puddles.splice(i, 1);
      }
    }

    // Update transient FX (including delayed megaphone ring & fluttering feathers!)
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      if (fx.delay && fx.delay > 0) {
        fx.delay -= dt;
        if (fx.delay <= 0) fx.mesh.visible = true;
        continue;
      }
      fx.life -= dt;
      if (fx.vel) {
        if (fx.feather) {
          const dragMul = Math.max(0, 1 - (fx.drag ?? 2.2) * dt);
          fx.vel.x *= dragMul;
          fx.vel.z *= dragMul;
          fx.vel.y = Math.max(-2.1, fx.vel.y - 4.2 * dt); // gentle floaty descent!
          const flutter = Math.sin(this.swayTime * 6.5 + (fx.flutterPhase ?? 0)) * 0.9;
          fx.mesh.position.x += (fx.vel.x + flutter) * dt;
          fx.mesh.position.y += fx.vel.y * dt;
          fx.mesh.position.z += fx.vel.z * dt;
        } else {
          fx.mesh.position.addScaledVector(fx.vel, dt);
          if (!fx.grow) fx.vel.y -= 18 * dt;
        }
      }
      if (fx.angVel) {
        fx.mesh.rotation.x += fx.angVel.x * dt;
        fx.mesh.rotation.y += fx.angVel.y * dt;
        fx.mesh.rotation.z += fx.angVel.z * dt;
      }
      if (fx.grow) {
        const s = 1 + (1 - fx.life / fx.maxLife) * fx.grow;
        fx.mesh.scale.setScalar(s);
      }
      const mesh = fx.mesh as THREE.Mesh | THREE.Line;
      if (mesh.material && 'opacity' in mesh.material) {
        const alpha = Math.max(0, fx.life / fx.maxLife) * (fx.baseOpacity ?? 1);
        (mesh.material as THREE.Material & { opacity: number }).opacity = alpha;
      }
      if (fx.life <= 0) {
        this.scene.remove(fx.mesh);
        this.disposeSubtree(fx.mesh);
        this.effects.splice(i, 1);
      }
    }
  }

  public isAimingNearTarget(targets: CombatTarget[], playerId: string): boolean {
    const origin = new THREE.Vector3();
    const dir = new THREE.Vector3();
    this.camera.getWorldPosition(origin);
    this.camera.getWorldDirection(dir);
    for (const target of targets) {
      if (!target.alive || target.id === playerId) continue;
      const toTarget = this.tmpVec.set(
        target.pos.x - origin.x,
        target.pos.y + target.height * 0.55 - origin.y,
        target.pos.z - origin.z
      );
      const dist = toTarget.length();
      if (dist > 36 || dist < 1) continue;
      const dot = toTarget.divideScalar(dist).dot(dir);
      if (dot > 0.985) return true;
    }
    return false;
  }

  private disposeSubtree(obj: THREE.Object3D): void {
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    obj.traverse((child) => {
      if (child.userData.isOutline) return;
      const m = child as THREE.Mesh;
      if (m.geometry && !m.geometry.userData?.shared) geos.add(m.geometry);
      if (m.material) {
        if (Array.isArray(m.material)) m.material.forEach((x) => mats.add(x));
        else mats.add(m.material);
      }
    });
    mats.forEach((m) => {
      disposeOwnedMaterialTextures(m);
      if (!m.userData?.shared) m.dispose();
    });
    geos.forEach((g) => g.dispose());
  }

  public dispose(): void {
    this.vmScene.remove(this.vmRoot);
    this.disposeSubtree(this.vmRoot);
    this.projectiles.forEach((p) => {
      this.scene.remove(p.mesh);
      this.disposeSubtree(p.mesh);
    });
    this.puddles.forEach((pud) => {
      this.scene.remove(pud.mesh, pud.steamMesh);
      this.disposeSubtree(pud.mesh);
      this.disposeSubtree(pud.steamMesh);
    });
    this.effects.forEach((fx) => {
      this.scene.remove(fx.mesh);
      this.disposeSubtree(fx.mesh);
    });
    if (sharedFeatherGeo) {
      sharedFeatherGeo.dispose();
      sharedFeatherGeo = null;
    }
  }
}
