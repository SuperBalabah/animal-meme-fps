import * as THREE from 'three';
import { CharacterId } from '../data/characters';
import { StatusEffectType, WEAPONS, WeaponConfig } from '../data/weapons';
import { AudioSynth } from '../engine/AudioSynth';
import { AABB } from '../engine/Physics';
import { buildFirstPersonHands } from './CharacterFactory';
import { addToonOutline, createCoffeeSleeveTexture, toyMat } from '../engine/StylizedMaterials';

export interface CombatTarget {
  id: string;
  name: string;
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

interface ActiveProjectile {
  mesh: THREE.Object3D;
  vel: THREE.Vector3;
  gravityScale: number;
  life: number;
  attackerId: string;
  attackerName: string;
  weapon: WeaponConfig;
}

interface CoffeePuddle {
  mesh: THREE.Mesh;
  steamMesh: THREE.Mesh;
  pos: THREE.Vector3;
  radius: number;
  life: number;
  attackerId: string;
  attackerName: string;
  weapon: WeaponConfig;
  tickTimer: number;
}

interface TransientFx {
  mesh: THREE.Object3D;
  vel?: THREE.Vector3;
  life: number;
  maxLife: number;
  grow?: number;
}

function mat(color: string, roughness = 0.72, metalness = 0.08): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

export function buildWeaponViewModel(weaponId: string): THREE.Group {
  const g = new THREE.Group();
  g.name = `Weapon_${weaponId}`;

  if (weaponId === 'duck_bazooka') {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.086, 0.098, 0.8, 16), toyMat('#4f6444', { roughness: 0.58 }));
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, 0, -0.14);
    addToonOutline(tube, 1.055);
    g.add(tube);

    const rearBell = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.128, 0.14, 16), toyMat('#3a4a32', { roughness: 0.6 }));
    rearBell.rotation.x = Math.PI / 2;
    rearBell.position.set(0, 0, 0.24);
    addToonOutline(rearBell, 1.055);
    g.add(rearBell);

    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.102, 0.102, 0.09, 16), toyMat('#ffd43b', { roughness: 0.42 }));
    band.rotation.x = Math.PI / 2;
    band.position.set(0, 0, -0.45);
    addToonOutline(band, 1.05);
    g.add(band);

    // Glossy adorable rubber duck peeking out of muzzle with eyes!
    const duckHead = new THREE.Mesh(new THREE.SphereGeometry(0.08, 14, 10), toyMat('#ffe033', { roughness: 0.34, bump: false }));
    duckHead.position.set(0, 0.015, -0.56);
    addToonOutline(duckHead, 1.06);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.082, 10), toyMat('#ff7b1c', { roughness: 0.38, bump: false }));
    beak.rotation.x = -Math.PI / 2;
    beak.position.set(0, 0.004, -0.66);
    addToonOutline(beak, 1.07);
    const eyeMat = toyMat('#1e222b', { roughness: 0.2, bump: false });
    [-0.038, 0.038].forEach((ex) => {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 8), eyeMat);
      e.position.set(ex, 0.048, -0.625);
      g.add(e);
    });
    g.add(duckHead, beak);
  } else if (weaponId === 'stapler_smg') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.052, 0.5), toyMat('#d8dee6', { roughness: 0.26, metalness: 0.85, bump: false }));
    base.position.set(0, -0.042, -0.18);
    addToonOutline(base, 1.055);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.025, 0.4), toyMat('#94a3b8', { roughness: 0.28, metalness: 0.85, bump: false }));
    rail.position.set(0, -0.008, -0.18);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.088, 0.47), toyMat('#2b7de9', { roughness: 0.36, metalness: 0.14 }));
    top.position.set(0, 0.032, -0.16);
    top.rotation.x = -0.04;
    addToonOutline(top, 1.055);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.018, 0.11), toyMat('#ffd43b', { roughness: 0.45 }));
    stripe.position.set(0, 0.055, -0.32);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.16, 0.1), toyMat('#282e3a', { roughness: 0.72 }));
    grip.position.set(0, -0.12, -0.02);
    grip.rotation.x = 0.2;
    addToonOutline(grip, 1.06);
    g.add(base, rail, top, stripe, grip);
  } else if (weaponId === 'megaphone_shotgun') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.135, 0.28), toyMat('#f6f8fa', { roughness: 0.45 }));
    body.position.set(0, -0.02, -0.08);
    addToonOutline(body, 1.06);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.062, 0.44, 20, 1, true), toyMat('#ff5a5f', { roughness: 0.42 }));
    cone.material.side = THREE.DoubleSide;
    cone.rotation.x = Math.PI / 2;
    cone.position.set(0, 0, -0.39);
    const coneStripe = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.016, 8, 20), toyMat('#ffffff', { roughness: 0.45 }));
    coneStripe.position.set(0, 0, -0.38);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.02, 8, 20), toyMat('#fff5f5', { roughness: 0.42 }));
    rim.position.set(0, 0, -0.61);
    addToonOutline(rim, 1.06);
    const centerCap = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), toyMat('#2d3748', { roughness: 0.4, metalness: 0.3 }));
    centerCap.position.set(0, 0, -0.32);
    g.add(body, cone, coneStripe, rim, centerCap);
  } else if (weaponId === 'plunger_sniper') {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.095, 0.56), toyMat('#7d5432', { roughness: 0.62 }));
    stock.position.set(0, -0.03, -0.12);
    addToonOutline(stock, 1.06);
    const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.09, 0.07), toyMat('#e6b84c', { roughness: 0.28, metalness: 0.85, bump: false }));
    clamp.position.set(0, -0.01, -0.36);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.56, 12), toyMat('#dfb884', { roughness: 0.58 }));
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.01, -0.45);
    addToonOutline(barrel, 1.08);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.24, 14), toyMat('#242a34', { roughness: 0.3, metalness: 0.7, bump: false }));
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.09, -0.18);
    addToonOutline(scope, 1.06);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.034, 12), new THREE.MeshBasicMaterial({ color: '#74c0fc' }));
    lens.position.set(0, 0.09, -0.305);
    lens.rotation.y = Math.PI;
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.118, 0.14, 16), toyMat('#e03131', { roughness: 0.36, bump: false }));
    cup.rotation.x = Math.PI / 2;
    cup.position.set(0, 0.01, -0.75);
    addToonOutline(cup, 1.06);
    const cupLip = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.015, 8, 16), toyMat('#c92a2a', { roughness: 0.35, bump: false }));
    cupLip.position.set(0, 0.01, -0.82);
    g.add(stock, clamp, barrel, scope, lens, cup, cupLip);
  } else {
    // coffee_launcher: oversized takeaway cup launcher with crisp `996` sleeve texture!
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.094, 0.38, 18), toyMat('#faf3ea', { roughness: 0.72 }));
    drum.rotation.x = Math.PI / 2;
    drum.position.set(0, 0, -0.2);
    addToonOutline(drum, 1.05);
    const sleeveTex = createCoffeeSleeveTexture();
    const sleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.116, 0.105, 0.15, 18),
      new THREE.MeshStandardMaterial({ map: sleeveTex, roughness: 0.8 })
    );
    sleeve.rotation.x = Math.PI / 2;
    sleeve.position.set(0, 0, -0.2);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.126, 0.126, 0.045, 18), toyMat('#352824', { roughness: 0.42 }));
    lid.rotation.x = Math.PI / 2;
    lid.position.set(0, 0, -0.4);
    addToonOutline(lid, 1.05);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.22, 14), toyMat('#d4a359', { roughness: 0.32, metalness: 0.82, bump: false }));
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, 0, -0.5);
    addToonOutline(tube, 1.06);
    g.add(drum, sleeve, lid, tube);
  }

  return g;
}

function buildRubberDuckProjectile(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), mat('#ffe033', 0.45));
  body.scale.set(0.95, 0.82, 1.2);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), mat('#ffe033', 0.45));
  head.position.set(0, 0.18, -0.14);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 8), mat('#ff7b1c', 0.45));
  beak.rotation.x = -Math.PI / 2;
  beak.position.set(0, 0.16, -0.3);
  g.add(body, head, beak);
  return g;
}

function buildPlungerProjectile(): THREE.Group {
  const g = new THREE.Group();
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.65, 8), mat('#d4a373', 0.78));
  stick.rotation.x = Math.PI / 2;
  stick.position.set(0, 0, 0.22);
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.14, 0.18, 12), mat('#d62828', 0.45));
  cup.rotation.x = Math.PI / 2;
  cup.position.set(0, 0, -0.14);
  g.add(stick, cup);
  return g;
}

function buildCoffeeProjectile(): THREE.Group {
  const g = new THREE.Group();
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.1, 0.28, 12), mat('#f4ede4', 0.8));
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.132, 0.115, 0.11, 12), mat('#8d5524', 0.85));
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.148, 0.045, 12), mat('#2d221e', 0.5));
  lid.position.y = 0.16;
  g.add(cup, sleeve, lid);
  return g;
}

function rayIntersectAABB(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  box: AABB,
  maxDist: number
): number | null {
  let tmin = 0;
  let tmax = maxDist;

  const checkAxis = (o: number, d: number, minB: number, maxB: number): boolean => {
    if (Math.abs(d) < 1e-6) return o >= minB && o <= maxB;
    const inv = 1 / d;
    let t1 = (minB - o) * inv;
    let t2 = (maxB - o) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    return tmin <= tmax;
  };

  if (!checkAxis(origin.x, dir.x, box.minX, box.maxX)) return null;
  if (!checkAxis(origin.y, dir.y, box.minY, box.maxY)) return null;
  if (!checkAxis(origin.z, dir.z, box.minZ, box.maxZ)) return null;
  return tmin >= 0 && tmin <= maxDist ? tmin : null;
}

export class WeaponSystem {
  public currentWeaponIdx = 0;
  public readonly ammo: number[] = WEAPONS.map((w) => w.magSize);
  public isReloading = false;
  public reloadProgress = 0;
  public recoilPitchKick = 0;

  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly boxes: AABB[];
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

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    boxes: AABB[],
    audio: AudioSynth,
    initialCharId: CharacterId,
    onHit: (hit: HitEvent) => void
  ) {
    this.scene = scene;
    this.camera = camera;
    this.boxes = boxes;
    this.audio = audio;
    this.onHit = onHit;

    this.vmRoot.name = 'ViewModelRig';
    this.camera.add(this.vmRoot);
    if (!this.camera.parent) {
      this.scene.add(this.camera);
    }

    this.muzzleFlash = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11, 0),
      new THREE.MeshBasicMaterial({ color: '#fff3a1', transparent: true, opacity: 0.9 })
    );
    this.muzzleFlash.position.set(0.28, -0.2, -1.02);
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
    this.weaponMesh.position.set(0.28, -0.22, -0.34);
    this.vmRoot.add(this.weaponMesh);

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

  public tryPlayerFire(
    attackerId: string,
    attackerName: string,
    targets: CombatTarget[],
    touchAimAssist: boolean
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

    const origin = new THREE.Vector3();
    const forward = new THREE.Vector3();
    this.camera.getWorldPosition(origin);
    this.camera.getWorldDirection(forward);

    this.fireFromRay(attackerId, attackerName, origin, forward, w, targets, touchAimAssist ? 1.25 : 1.0, 1.0);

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
    sfxDistanceScale = 1.0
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
        this.resolveHitscanRay(attackerId, attackerName, origin, rayDir, weapon, targets, hitboxScale);
      }
      if (weapon.id === 'megaphone_shotgun') {
        this.spawnMegaphoneWave(origin, dir);
      }
    } else {
      const spawnPos = origin.clone().addScaledVector(dir, 0.75);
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
        weapon,
      });
    }
  }

  private resolveHitscanRay(
    attackerId: string,
    attackerName: string,
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    weapon: WeaponConfig,
    targets: CombatTarget[],
    hitboxScale: number
  ): void {
    const maxDist = weapon.id === 'megaphone_shotgun' ? 20 : 65;
    let bestWorldT = maxDist;
    for (let i = 0; i < this.boxes.length; i++) {
      const t = rayIntersectAABB(origin, dir, this.boxes[i], bestWorldT);
      if (t !== null && t < bestWorldT) bestWorldT = t;
    }

    let hitTarget: CombatTarget | null = null;
    let bestTargetT = bestWorldT;
    for (const target of targets) {
      if (!target.alive || target.id === attackerId) continue;
      const hr = target.radius * hitboxScale;
      const box: AABB = {
        minX: target.pos.x - hr,
        maxX: target.pos.x + hr,
        minY: target.pos.y,
        maxY: target.pos.y + target.height,
        minZ: target.pos.z - hr,
        maxZ: target.pos.z + hr,
      };
      const t = rayIntersectAABB(origin, dir, box, bestTargetT);
      if (t !== null && t < bestTargetT) {
        bestTargetT = t;
        hitTarget = target;
      }
    }

    const endPos = origin.clone().addScaledVector(dir, bestTargetT);
    const startPos = origin.clone().addScaledVector(dir, 0.55);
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
    const matLine = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.78 });
    const line = new THREE.Line(geo, matLine);
    this.scene.add(line);
    this.effects.push({ mesh: line, life: 0.08, maxLife: 0.08 });
  }

  private spawnMegaphoneWave(origin: THREE.Vector3, dir: THREE.Vector3): void {
    const ringGeo = new THREE.TorusGeometry(0.45, 0.075, 6, 18);
    const ringMat = new THREE.MeshBasicMaterial({ color: '#ff8a8a', transparent: true, opacity: 0.85 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.copy(origin).addScaledVector(dir, 1.4);
    ring.lookAt(ring.position.clone().add(dir));
    this.scene.add(ring);
    this.effects.push({
      mesh: ring,
      vel: dir.clone().multiplyScalar(18),
      life: 0.28,
      maxLife: 0.28,
      grow: 7.5,
    });
  }

  private spawnBurst(pos: THREE.Vector3, color: string, count: number, speed = 7.5): void {
    const geo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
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
      this.effects.push({ mesh: p, vel, life: 0.52, maxLife: 0.52 });
    }
  }

  private detonateAoE(pos: THREE.Vector3, proj: ActiveProjectile, targets: CombatTarget[]): void {
    const radius = proj.weapon.aoeRadius ?? 4.5;
    if (proj.weapon.id === 'duck_bazooka') {
      this.audio.playDuckExplode(0.85);
      // Expanding yellow cartoon shock dome + feather burst
      const boom = new THREE.Mesh(
        new THREE.SphereGeometry(0.6, 12, 10),
        new THREE.MeshBasicMaterial({ color: '#ffe033', transparent: true, opacity: 0.78 })
      );
      boom.position.copy(pos);
      this.scene.add(boom);
      this.effects.push({ mesh: boom, life: 0.28, maxLife: 0.28, grow: radius * 3.8 });
      this.spawnBurst(pos, '#fff7cc', 12, 8.5);
      this.spawnBurst(pos, '#ff922b', 5, 6.0);
    } else if (proj.weapon.id === 'coffee_launcher') {
      this.audio.playCoffeeSplash(0.9);
      this.spawnBurst(pos, '#6b3e1f', 9, 5.5);
      // Spawn steaming coffee puddle lasting 5s!
      const puddleMesh = new THREE.Mesh(
        new THREE.CircleGeometry(radius * 0.78, 18),
        new THREE.MeshBasicMaterial({ color: '#3b2416', transparent: true, opacity: 0.78 })
      );
      puddleMesh.rotation.x = -Math.PI / 2;
      puddleMesh.position.set(pos.x, Math.max(0.03, pos.y + 0.04), pos.z);
      const steamMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.3, radius * 0.48, 1.1, 10, 1, true),
        new THREE.MeshBasicMaterial({
          color: '#f3e7dc',
          transparent: true,
          opacity: 0.24,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      steamMesh.position.set(pos.x, Math.max(0.55, pos.y + 0.55), pos.z);
      this.scene.add(puddleMesh, steamMesh);
      this.puddles.push({
        mesh: puddleMesh,
        steamMesh,
        pos: pos.clone(),
        radius: radius * 0.78,
        life: 5.0,
        attackerId: proj.attackerId,
        attackerName: proj.attackerName,
        weapon: proj.weapon,
        tickTimer: 0.2,
      });
    }

    // Apply splash damage & knockback
    for (const target of targets) {
      if (!target.alive) continue;
      if (target.id === proj.attackerId && proj.weapon.id === 'duck_bazooka') {
        // Playful reduced self-knockback for rocket jumps, zero self-damage!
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

    // Update projectiles
    const hitboxMult = touchAimAssist ? 1.25 : 1.0;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.vel.y -= 20 * p.gravityScale * dt;

      const prevPos = p.mesh.position.clone();
      const stepDist = p.vel.length() * dt;
      this.tmpDir.copy(p.vel).normalize();

      let hitWall = false;
      let hitPos = prevPos.clone().addScaledVector(this.tmpDir, stepDist);
      for (let b = 0; b < this.boxes.length; b++) {
        const t = rayIntersectAABB(prevPos, this.tmpDir, this.boxes[b], stepDist);
        if (t !== null) {
          hitWall = true;
          hitPos = prevPos.clone().addScaledVector(this.tmpDir, t);
          break;
        }
      }

      let hitTarget: CombatTarget | null = null;
      if (!hitWall) {
        for (const target of targets) {
          if (!target.alive || target.id === p.attackerId) continue;
          const r = target.radius * hitboxMult + 0.16;
          const box: AABB = {
            minX: target.pos.x - r,
            maxX: target.pos.x + r,
            minY: target.pos.y,
            maxY: target.pos.y + target.height,
            minZ: target.pos.z - r,
            maxZ: target.pos.z + r,
          };
          const t = rayIntersectAABB(prevPos, this.tmpDir, box, stepDist);
          if (t !== null) {
            hitTarget = target;
            hitPos = prevPos.clone().addScaledVector(this.tmpDir, t);
            break;
          }
        }
      }

      if (hitTarget || hitWall || p.life <= 0) {
        if (p.weapon.fireMode === 'aoe') {
          this.detonateAoE(hitPos, p, targets);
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

    // Update coffee puddles (5s hazard applying coffee_jitter!)
    for (let i = this.puddles.length - 1; i >= 0; i--) {
      const pud = this.puddles[i];
      pud.life -= dt;
      pud.tickTimer -= dt;
      pud.steamMesh.rotation.y += dt * 1.1;
      pud.steamMesh.position.y = Math.max(0.55, pud.pos.y + 0.55) + Math.sin(this.swayTime * 4 + i) * 0.08;
      if (pud.life < 1.0) {
        (pud.mesh.material as THREE.MeshBasicMaterial).opacity = 0.78 * pud.life;
        (pud.steamMesh.material as THREE.MeshBasicMaterial).opacity = 0.24 * pud.life;
      }

      if (pud.tickTimer <= 0) {
        pud.tickTimer = 0.65;
        for (const t of targets) {
          if (!t.alive) continue;
          const dx = t.pos.x - pud.pos.x;
          const dz = t.pos.z - pud.pos.z;
          const dy = Math.abs(t.pos.y - pud.pos.y);
          if (dx * dx + dz * dz <= pud.radius * pud.radius && dy < 1.4) {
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

    // Update transient FX
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.life -= dt;
      if (fx.vel) {
        fx.mesh.position.addScaledVector(fx.vel, dt);
        if (!fx.grow) fx.vel.y -= 18 * dt;
      }
      if (fx.grow) {
        const s = 1 + (1 - fx.life / fx.maxLife) * fx.grow;
        fx.mesh.scale.setScalar(s);
      }
      const mesh = fx.mesh as THREE.Mesh | THREE.Line;
      if (mesh.material && 'opacity' in mesh.material) {
        (mesh.material as THREE.Material & { opacity: number }).opacity = Math.max(0, fx.life / fx.maxLife);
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
      if (m.geometry) geos.add(m.geometry);
      if (m.material) {
        if (Array.isArray(m.material)) m.material.forEach((x) => mats.add(x));
        else mats.add(m.material);
      }
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
  }

  public dispose(): void {
    this.camera.remove(this.vmRoot);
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
  }
}
