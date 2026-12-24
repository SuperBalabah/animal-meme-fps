import * as THREE from 'three';
import { type CharacterId, getCharacterById } from '../data/characters';
import { WEAPONS } from '../data/weapons';
import { type AssetManager, type LoadedCharacterGLB } from '../engine/AssetManager';
import type { AnimCode, HelloPacket, StatePacket } from '../net/NetworkManager';
import { buildCharacterRig, type CharacterRig } from './CharacterFactory';
import { getTeamColor, getTeamLabel, type TeamId } from './TeamConfig';
import { buildWeaponViewModel, type CombatTarget } from './WeaponFactory';

export interface RemotePlayerEntity {
  id: string;
  team: TeamId;
  name: string;
  charId: CharacterId;
  weaponIdx: number;
  rig: CharacterRig;
  gun: THREE.Group;
  glbVisual: LoadedCharacterGLB | null;
  renderPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  renderYaw: number;
  targetYaw: number;
  targetPitch: number;
  animCode: AnimCode;
  hp: number;
  maxHp: number;
  alive: boolean;
  flashTimer: number;
  phaseSeed: number;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return a + diff * t;
}

/**
 * Manages remote WebRTC peer avatars with ~85-100ms entity interpolation,
 * character/weapon hot-swapping, and GLB bone attachment.
 */
export class RemotePlayerManager {
  public readonly peers = new Map<string, RemotePlayerEntity>();
  private readonly scene: THREE.Scene;
  private readonly assets: AssetManager | null;

  constructor(scene: THREE.Scene, assets?: AssetManager) {
    this.scene = scene;
    this.assets = assets ?? null;
  }

  public upsertHello(peerId: string, hello: HelloPacket, team: TeamId = 'none'): RemotePlayerEntity {
    const existing = this.peers.get(peerId);
    if (existing) {
      if (existing.charId !== hello.c || existing.name !== hello.n || existing.team !== team) {
        const savedPos = existing.renderPos.clone();
        const savedTarget = existing.targetPos.clone();
        const savedYaw = existing.renderYaw;
        const savedHp = existing.hp;
        const savedAlive = existing.alive;
        this.remove(peerId);
        const rebuilt = this.createEntity(peerId, hello, team);
        rebuilt.renderPos.copy(savedPos);
        rebuilt.targetPos.copy(savedTarget);
        rebuilt.renderYaw = savedYaw;
        rebuilt.targetYaw = savedYaw;
        rebuilt.hp = savedHp;
        rebuilt.alive = savedAlive;
        rebuilt.rig.root.visible = savedAlive;
        rebuilt.rig.root.position.copy(savedPos);
        rebuilt.rig.updateHealthBar(savedHp, 100);
        return rebuilt;
      }
      this.setWeapon(existing, hello.w);
      return existing;
    }
    return this.createEntity(peerId, hello, team);
  }

  public setTeam(peerId: string, team: TeamId): void {
    const existing = this.peers.get(peerId);
    if (!existing || existing.team === team) return;
    this.upsertHello(peerId, { n: existing.name, c: existing.charId, w: existing.weaponIdx, hp: 0, rdy: false }, team);
  }

  private createEntity(peerId: string, hello: HelloPacket, team: TeamId): RemotePlayerEntity {
    const cfg = getCharacterById(hello.c);
    const label = team !== 'none' ? `[${getTeamLabel(team)[0]}] ${hello.n || cfg.name}` : hello.n || cfg.name;
    const rig = buildCharacterRig(hello.c, label, true, getTeamColor(team));
    const weaponIdx = Math.max(0, Math.min(WEAPONS.length - 1, hello.w || 0));
    const gun = this.buildMountedGun(weaponIdx);
    rig.rightArm.add(gun);
    rig.root.position.set(0, -100, 0); // Hidden until first state packet arrives
    this.scene.add(rig.root);

    const entity: RemotePlayerEntity = {
      id: peerId,
      team,
      name: hello.n || cfg.name,
      charId: hello.c,
      weaponIdx,
      rig,
      gun,
      glbVisual: null,
      renderPos: new THREE.Vector3(0, -100, 0),
      targetPos: new THREE.Vector3(0, -100, 0),
      renderYaw: 0,
      targetYaw: 0,
      targetPitch: 0,
      animCode: 0,
      hp: 100,
      maxHp: 100,
      alive: true,
      flashTimer: 0,
      phaseSeed: Math.random() * Math.PI * 2,
    };
    this.peers.set(peerId, entity);

    if (this.assets) {
      this.assets
        .tryInstantiateCharacter(hello.c, 1.7, cfg.rotationOffsetY ?? 0)
        .then((glb) => {
          if (!glb || this.peers.get(peerId) !== entity) {
            glb?.dispose();
            return;
          }
          entity.glbVisual = glb;
          entity.rig.bodyPivot.visible = false;
          entity.rig.root.add(glb.root);
          entity.gun.parent?.remove(entity.gun);
          if (glb.hasBoneAnchor) {
            glb.root.updateMatrixWorld(true);
            const ws = new THREE.Vector3();
            glb.rightHandAnchor.getWorldScale(ws);
            const inv = ws.y > 0.001 ? 0.85 / ws.y : 0.85;
            entity.gun.scale.setScalar(inv);
            entity.gun.position.set(0, 0, 0);
            entity.gun.rotation.set(0, Math.PI, 0);
          } else {
            entity.gun.scale.setScalar(0.85);
            entity.gun.position.set(0, 0, 0);
            entity.gun.rotation.set(0, Math.PI, 0);
          }
          glb.rightHandAnchor.add(entity.gun);
        });
    }

    return entity;
  }

  private buildMountedGun(weaponIdx: number): THREE.Group {
    const gun = buildWeaponViewModel(WEAPONS[weaponIdx].id);
    gun.scale.setScalar(0.85);
    gun.position.set(0.02, -0.34, 0.06);
    gun.rotation.x = -Math.PI / 2;
    return gun;
  }

  private setWeapon(entity: RemotePlayerEntity, weaponIdx: number): void {
    const clamped = Math.max(0, Math.min(WEAPONS.length - 1, weaponIdx));
    if (clamped === entity.weaponIdx) return;
    entity.weaponIdx = clamped;
    const parent = entity.gun.parent;
    const prevPos = entity.gun.position.clone();
    const prevRot = entity.gun.rotation.clone();
    const prevScale = entity.gun.scale.clone();
    parent?.remove(entity.gun);
    entity.gun.traverse((obj) => {
      if (obj.userData.isOutline) return;
      const m = obj as THREE.Mesh;
      m.geometry?.dispose();
      if (m.material instanceof THREE.Material && !m.material.userData?.shared) {
        m.material.dispose();
      }
    });
    const nextGun = buildWeaponViewModel(WEAPONS[clamped].id);
    nextGun.position.copy(prevPos);
    nextGun.rotation.copy(prevRot);
    nextGun.scale.copy(prevScale);
    entity.gun = nextGun;
    parent?.add(nextGun);
  }

  public applyState(peerId: string, state: StatePacket): void {
    const entity = this.peers.get(peerId);
    if (!entity) return;

    const firstSnap = entity.renderPos.y < -50;
    entity.targetPos.set(state.p[0], state.p[1], state.p[2]);
    // Local camera yaw=0 faces -Z, while character rig local +Z is forward -> add PI
    entity.targetYaw = state.r[0] + Math.PI;
    entity.targetPitch = state.r[1];
    entity.animCode = state.a;
    entity.hp = state.hp;
    entity.alive = state.al;

    if (firstSnap) {
      entity.renderPos.copy(entity.targetPos);
      entity.renderYaw = entity.targetYaw;
    }

    this.setWeapon(entity, state.w);
    entity.rig.updateHealthBar(entity.hp, entity.maxHp);
    entity.rig.root.visible = entity.alive;
  }

  public triggerHitFlash(peerId: string): void {
    const entity = this.peers.get(peerId);
    if (!entity) return;
    entity.flashTimer = 0.14;
    entity.rig.setFlash(true);
    entity.glbVisual?.setFlash(true);
  }

  public getTargets(): CombatTarget[] {
    const list: CombatTarget[] = [];
    for (const p of this.peers.values()) {
      list.push({
        id: p.id,
        name: p.name,
        team: p.team,
        pos: p.renderPos,
        radius: 0.48,
        height: 1.72,
        alive: p.alive,
      });
    }
    return list;
  }

  public update(dt: number): void {
    const smooth = Math.min(1, dt * 13); // ~85-100ms interpolation smoothing
    for (const p of this.peers.values()) {
      if (p.flashTimer > 0) {
        p.flashTimer -= dt;
        if (p.flashTimer <= 0) {
          p.rig.setFlash(false);
          p.glbVisual?.setFlash(false);
        }
      }
      if (!p.alive) continue;
      p.renderPos.lerp(p.targetPos, smooth);
      p.renderYaw = lerpAngle(p.renderYaw, p.targetYaw, smooth);
      p.rig.root.position.copy(p.renderPos);
      p.rig.root.rotation.y = p.renderYaw;

      if (p.glbVisual) {
        p.glbVisual.playClip(p.animCode === 2 ? 'jump' : p.animCode === 1 ? 'run' : 'idle');
        p.glbVisual.update(dt);
      } else {
        const fakeSpeed = p.animCode === 1 ? 7.5 : p.animCode === 2 ? 3.5 : 0;
        p.rig.animate(dt, fakeSpeed, p.phaseSeed);
      }
    }
  }

  public remove(peerId: string): void {
    const entity = this.peers.get(peerId);
    if (!entity) return;
    if (entity.gun.parent && entity.gun.parent !== entity.rig.rightArm) {
      entity.gun.parent.remove(entity.gun);
      entity.rig.rightArm.add(entity.gun);
    }
    entity.glbVisual?.dispose();
    this.scene.remove(entity.rig.root);
    entity.rig.dispose();
    this.peers.delete(peerId);
  }

  public clear(): void {
    for (const id of Array.from(this.peers.keys())) {
      this.remove(id);
    }
  }

  public dispose(): void {
    this.clear();
  }
}
