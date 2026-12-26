import * as THREE from 'three';
import { getCharacterById, type CharacterId } from '../data/characters';
import { StatusEffectType, WEAPONS } from '../data/weapons';
import { AssetManager, LoadedCharacterGLB } from '../engine/AssetManager';
import { createPlayerBody, PhysicsBody, PhysicsWorld } from '../engine/Physics';
import type { BotSync } from '../net/NetworkManager';
import { buildCharacterRig, CharacterRig } from './CharacterFactory';
import { getTeamColor, getTeamLabel, type GameMode, type LobbySlot, type TeamId } from './TeamConfig';
import { buildWeaponViewModel, CombatTarget, WeaponSystem } from './WeaponFactory';

export interface BotEntity {
  id: string;
  slotIndex: number;
  team: TeamId;
  name: string;
  charId: CharacterId;
  weaponIdx: number;
  body: PhysicsBody;
  rig: CharacterRig;
  gun: THREE.Group;
  glbVisual: LoadedCharacterGLB | null;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  flashTimer: number;
  slowTimer: number;
  jitterTimer: number;
  waypoint: THREE.Vector3;
  waypointTimer: number;
  fireCooldown: number;
  strafeSign: number;
  strafeTimer: number;
  stuckTimer: number;
  lastPos: THREE.Vector3;
  phaseSeed: number;
  lastAttackerId: string;
  lastAttackerName: string;
  yaw: number;
  netTargetPos?: THREE.Vector3;
  netTargetYaw?: number;
  netHasSnap?: boolean;
}

function lerpAngle(a: number, b: number, t: number): number {
  const diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return a + diff * t;
}

const WAYPOINTS = [
  new THREE.Vector3(0, 0, -5),
  new THREE.Vector3(0, 0, 5),
  new THREE.Vector3(-8, 0, 0),
  new THREE.Vector3(8, 0, 0),
  new THREE.Vector3(-12, 0, -6),
  new THREE.Vector3(12, 0, 6),
  new THREE.Vector3(14, 0, -10),
  new THREE.Vector3(-14, 0, 10),
  new THREE.Vector3(-11.5, 3.2, -13),
  new THREE.Vector3(11.5, 3.2, 13),
];

export class BotManager {
  public readonly bots: BotEntity[] = [];
  private readonly scene: THREE.Scene;
  private readonly physics: PhysicsWorld;
  private readonly pickFarthestSpawn: (enemies: THREE.Vector3[]) => THREE.Vector3;
  private readonly assets: AssetManager | null;

  constructor(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    pickFarthestSpawn: (enemies: THREE.Vector3[]) => THREE.Vector3,
    assets?: AssetManager
  ) {
    this.scene = scene;
    this.physics = physics;
    this.pickFarthestSpawn = pickFarthestSpawn;
    this.assets = assets ?? null;
  }

  /** Spawns AI bots exactly matching every `kind === 'ai'` slot in the 6-slot lobby! */
  public spawnFromSlots(
    slots: LobbySlot[],
    gameMode: GameMode,
    spawnPoints: THREE.Vector3[]
  ): void {
    this.clear();
    const redSpawns = [spawnPoints[0], spawnPoints[2], spawnPoints[4]].filter(Boolean);
    const blueSpawns = [spawnPoints[1], spawnPoints[3], spawnPoints[5]].filter(Boolean);

    let aiCounter = 0;
    for (const slot of slots) {
      if (slot.kind !== 'ai') continue;
      const char = getCharacterById(slot.charId);
      const team: TeamId = gameMode === 'team' ? slot.team : 'none';
      const localIdx = slot.index % 3;
      const spawn = (
        team === 'red'
          ? redSpawns[localIdx % redSpawns.length]
          : team === 'blue'
          ? blueSpawns[localIdx % blueSpawns.length]
          : spawnPoints[slot.index % spawnPoints.length]
      ).clone();

      const body = createPlayerBody(spawn);
      const label = gameMode === 'team' ? `[${getTeamLabel(team)[0]}] ${char.name}` : char.name;
      const rig = buildCharacterRig(char.id, label, true, getTeamColor(team));
      rig.root.position.copy(spawn);

      const weaponIdx = aiCounter % WEAPONS.length;
      const gun = buildWeaponViewModel(WEAPONS[weaponIdx].id);
      gun.scale.setScalar(0.85);
      gun.position.set(0.02, -0.34, 0.06);
      gun.rotation.x = -Math.PI / 2;
      rig.rightArm.add(gun);

      this.scene.add(rig.root);
      const botEntity: BotEntity = {
        id: `bot_${slot.index}`,
        slotIndex: slot.index,
        team,
        name: label,
        charId: char.id,
        weaponIdx,
        body,
        rig,
        gun,
        glbVisual: null,
        hp: 100,
        maxHp: 100,
        alive: true,
        respawnTimer: 0,
        flashTimer: 0,
        slowTimer: 0,
        jitterTimer: 0,
        waypoint: WAYPOINTS[(slot.index + aiCounter) % WAYPOINTS.length].clone(),
        waypointTimer: 2 + Math.random() * 3,
        fireCooldown: 1.4 + Math.random() * 1.8,
        strafeSign: Math.random() > 0.5 ? 1 : -1,
        strafeTimer: 1.5 + Math.random() * 2,
        stuckTimer: 0,
        lastPos: spawn.clone(),
        phaseSeed: aiCounter * 1.7,
        lastAttackerId: '',
        lastAttackerName: '',
        yaw: 0,
      };
      aiCounter += 1;
      this.bots.push(botEntity);

      if (this.assets) {
        this.assets
          .tryInstantiateCharacter(char.id, 1.7, char.rotationOffsetY ?? 0)
          .then((glb) => {
            if (!glb || !this.bots.includes(botEntity)) {
              glb?.dispose();
              return;
            }
            botEntity.glbVisual = glb;
            botEntity.rig.bodyPivot.visible = false;
            botEntity.rig.root.add(glb.root);
            botEntity.gun.parent?.remove(botEntity.gun);
            if (glb.hasBoneAnchor) {
              glb.root.updateMatrixWorld(true);
              const worldScale = new THREE.Vector3();
              glb.rightHandAnchor.getWorldScale(worldScale);
              const inv = worldScale.y > 0.001 ? 0.85 / worldScale.y : 0.85;
              botEntity.gun.scale.setScalar(inv);
            } else {
              botEntity.gun.scale.setScalar(0.85);
            }
            botEntity.gun.position.set(0, 0, 0);
            botEntity.gun.rotation.set(0, Math.PI, 0);
            glb.rightHandAnchor.add(botEntity.gun);
          });
      }
    }
  }

  public getTargets(): CombatTarget[] {
    return this.bots.map((b) => ({
      id: b.id,
      name: b.name,
      team: b.team,
      pos: b.body.pos,
      radius: 0.48,
      height: 1.72,
      alive: b.alive,
    }));
  }

  public applyHit(
    targetId: string,
    damage: number,
    knockback: THREE.Vector3,
    effect: StatusEffectType,
    durationMs: number,
    attackerId: string,
    attackerName: string
  ): { killed: boolean; bot?: BotEntity } {
    const bot = this.bots.find((b) => b.id === targetId);
    if (!bot || !bot.alive) return { killed: false };

    if (knockback.lengthSq() > 0.01) {
      this.physics.applyKnockback(bot.body, knockback);
    }
    if (effect === 'slow_staple') bot.slowTimer = Math.max(bot.slowTimer, durationMs / 1000);
    if (effect === 'coffee_jitter') bot.jitterTimer = Math.max(bot.jitterTimer, durationMs / 1000);

    if (damage <= 0) return { killed: false, bot };

    bot.hp = Math.max(0, bot.hp - damage);
    bot.flashTimer = 0.14;
    bot.lastAttackerId = attackerId;
    bot.lastAttackerName = attackerName;
    bot.rig.updateHealthBar(bot.hp, bot.maxHp);
    bot.rig.setFlash(true);
    bot.glbVisual?.setFlash(true);

    if (bot.hp <= 0) {
      bot.alive = false;
      bot.respawnTimer = 3.0;
      bot.rig.root.visible = false;
      return { killed: true, bot };
    }
    return { killed: false, bot };
  }

  public update(
    dt: number,
    allCombatTargets: CombatTarget[],
    weaponSystem: WeaponSystem,
    onBotFallDeath: (bot: BotEntity) => void
  ): void {
    const activePositions: THREE.Vector3[] = allCombatTargets
      .filter((t) => t.alive)
      .map((t) => t.pos.clone());

    for (const bot of this.bots) {
      if (!bot.alive) {
        bot.respawnTimer -= dt;
        if (bot.respawnTimer <= 0) {
          const sp = this.pickFarthestSpawn(activePositions);
          bot.body.pos.copy(sp);
          bot.body.vel.set(0, 0, 0);
          bot.body.grounded = false;
          bot.hp = bot.maxHp;
          bot.alive = true;
          bot.slowTimer = 0;
          bot.jitterTimer = 0;
          bot.flashTimer = 0;
          bot.rig.setFlash(false);
          bot.glbVisual?.setFlash(false);
          bot.rig.updateHealthBar(bot.hp, bot.maxHp);
          bot.rig.root.visible = true;
          bot.rig.root.position.copy(sp);
          bot.fireCooldown = 1.4 + Math.random() * 1.2;
        }
        continue;
      }

      if (bot.flashTimer > 0) {
        bot.flashTimer -= dt;
        if (bot.flashTimer <= 0) {
          bot.rig.setFlash(false);
          bot.glbVisual?.setFlash(false);
        }
      }
      if (bot.slowTimer > 0) bot.slowTimer = Math.max(0, bot.slowTimer - dt);
      if (bot.jitterTimer > 0) bot.jitterTimer = Math.max(0, bot.jitterTimer - dt);

      bot.strafeTimer -= dt;
      if (bot.strafeTimer <= 0) {
        bot.strafeTimer = 1.4 + Math.random() * 2.2;
        bot.strafeSign *= -1;
      }

      bot.waypointTimer -= dt;
      const distToWp = Math.hypot(bot.waypoint.x - bot.body.pos.x, bot.waypoint.z - bot.body.pos.z);
      if (bot.waypointTimer <= 0 || distToWp < 2.2) {
        bot.waypoint.copy(WAYPOINTS[Math.floor(Math.random() * WAYPOINTS.length)]);
        bot.waypointTimer = 3.5 + Math.random() * 3.5;
      }

      // Focus nearest living ENEMY (ignores teammates in team mode!)
      let focus: CombatTarget | null = null;
      let focusDist = Infinity;
      for (const candidate of allCombatTargets) {
        if (!candidate.alive || candidate.id === bot.id) continue;
        if (bot.team !== 'none' && candidate.team === bot.team) continue;
        const d = candidate.pos.distanceTo(bot.body.pos);
        if (d < focusDist) {
          focusDist = d;
          focus = candidate;
        }
      }

      const desiredSpeedMult =
        (bot.slowTimer > 0 ? 0.65 : 1.0) * (bot.jitterTimer > 0 ? 1.25 : 1.0) * 0.72;

      let wishX = 0;
      let wishZ = 0;
      if (focus && focusDist < 22) {
        const dx = focus.pos.x - bot.body.pos.x;
        const dz = focus.pos.z - bot.body.pos.z;
        const len = Math.max(0.01, Math.hypot(dx, dz));
        const fx = dx / len;
        const fz = dz / len;
        // Strafe around target, keep comfortable mid-range
        const approach = focusDist > 11 ? 0.65 : focusDist < 5.5 ? -0.45 : 0;
        wishX = fx * approach - fz * bot.strafeSign * 0.85;
        wishZ = fz * approach + fx * bot.strafeSign * 0.85;
        bot.yaw = Math.atan2(dx, dz);
      } else {
        const dx = bot.waypoint.x - bot.body.pos.x;
        const dz = bot.waypoint.z - bot.body.pos.z;
        const len = Math.max(0.01, Math.hypot(dx, dz));
        wishX = dx / len;
        wishZ = dz / len;
        bot.yaw = Math.atan2(dx, dz);
      }

      // Jump if stuck against a crate or wall
      const moved = bot.body.pos.distanceTo(bot.lastPos);
      bot.lastPos.copy(bot.body.pos);
      if (moved < dt * 0.6) {
        bot.stuckTimer += dt;
      } else {
        bot.stuckTimer = 0;
      }
      const jumpPressed = bot.stuckTimer > 0.55 || (Math.random() < 0.004 && bot.body.grounded);
      if (bot.stuckTimer > 0.55) {
        bot.stuckTimer = 0;
        bot.strafeSign *= -1;
      }

      let fellOff = false;
      this.physics.step(
        bot.body,
        { wishX, wishZ, jumpPressed, sprinting: false, speedMultiplier: desiredSpeedMult },
        dt,
        () => {
          fellOff = true;
        }
      );

      if (fellOff) {
        bot.alive = false;
        bot.respawnTimer = 3.0;
        bot.rig.root.visible = false;
        onBotFallDeath(bot);
        continue;
      }

      // Visual placement & animation
      bot.rig.root.position.copy(bot.body.pos);
      // Character models face +Z in local space
      bot.rig.root.rotation.y = bot.yaw;
      const hSpeed = Math.hypot(bot.body.vel.x, bot.body.vel.z);
      if (bot.glbVisual) {
        bot.glbVisual.playClip(!bot.body.grounded ? 'jump' : hSpeed > 0.8 ? 'run' : 'idle');
        bot.glbVisual.update(dt);
      } else {
        bot.rig.animate(dt, hSpeed, bot.phaseSeed);
      }

      // Periodic AI firing when within line-of-sight range
      if (focus && focusDist < 26) {
        bot.fireCooldown -= dt;
        if (bot.fireCooldown <= 0) {
          const weapon = WEAPONS[bot.weaponIdx];
          bot.fireCooldown = Math.max(1.15, weapon.fireRateMs / 1000 + 1.15 + Math.random() * 1.1);
          const origin = new THREE.Vector3(
            bot.body.pos.x,
            bot.body.pos.y + 1.25,
            bot.body.pos.z
          );
          const aim = new THREE.Vector3(
            focus.pos.x + (Math.random() - 0.5) * 1.6,
            focus.pos.y + 1.0 + (Math.random() - 0.5) * 0.7,
            focus.pos.z + (Math.random() - 0.5) * 1.6
          );
          const dir = aim.sub(origin).normalize();
          const distScale = Math.max(0.18, 1 - focusDist / 38);
          weaponSystem.fireFromRay(
            bot.id,
            bot.name,
            origin,
            dir,
            weapon,
            allCombatTargets,
            1.0,
            distScale * 0.65,
            undefined,
            bot.team
          );
        }
      }
    }
  }

  public exportBotStates(): BotSync[] {
    return this.bots.map((b) => ({
      id: b.id,
      c: b.charId,
      n: b.name,
      tm: b.team,
      w: b.weaponIdx,
      p: [Number(b.body.pos.x.toFixed(2)), Number(b.body.pos.y.toFixed(2)), Number(b.body.pos.z.toFixed(2))],
      y: Number(b.yaw.toFixed(2)),
      hp: Math.round(b.hp),
      al: b.alive,
    }));
  }

  /** Stores Host's latest bot snapshots without snapping so rendering can interpolate at 60Hz+. */
  public syncNetworkTargets(list: BotSync[]): void {
    const keepIds = new Set(list.map((b) => b.id));
    for (let i = this.bots.length - 1; i >= 0; i--) {
      const bot = this.bots[i];
      if (!keepIds.has(bot.id)) {
        if (bot.gun.parent && bot.gun.parent !== bot.rig.rightArm) {
          bot.gun.parent.remove(bot.gun);
          bot.rig.rightArm.add(bot.gun);
        }
        bot.glbVisual?.dispose();
        this.scene.remove(bot.rig.root);
        bot.rig.dispose();
        this.bots.splice(i, 1);
      }
    }

    for (const s of list) {
      let bot = this.bots.find((b) => b.id === s.id);
      const isNew = !bot;
      if (!bot) {
        const spawn = new THREE.Vector3(s.p[0], s.p[1], s.p[2]);
        const body = createPlayerBody(spawn);
        const rig = buildCharacterRig(s.c, s.n, true, getTeamColor(s.tm ?? 'none'));
        const weaponIdx = Math.max(0, Math.min(WEAPONS.length - 1, s.w));
        const gun = buildWeaponViewModel(WEAPONS[weaponIdx].id);
        gun.scale.setScalar(0.85);
        gun.position.set(0.02, -0.34, 0.06);
        gun.rotation.x = -Math.PI / 2;
        rig.rightArm.add(gun);
        rig.root.position.copy(spawn);
        this.scene.add(rig.root);
        const slotIdx = parseInt(s.id.replace('bot_', ''), 10);
        bot = {
          id: s.id,
          slotIndex: Number.isNaN(slotIdx) ? 0 : slotIdx,
          team: s.tm ?? 'none',
          name: s.n,
          charId: s.c,
          weaponIdx,
          body,
          rig,
          gun,
          glbVisual: null,
          hp: s.hp,
          maxHp: 100,
          alive: s.al,
          respawnTimer: 0,
          flashTimer: 0,
          slowTimer: 0,
          jitterTimer: 0,
          waypoint: spawn.clone(),
          waypointTimer: 2,
          fireCooldown: 2,
          strafeSign: 1,
          strafeTimer: 2,
          stuckTimer: 0,
          lastPos: spawn.clone(),
          phaseSeed: Math.random() * Math.PI * 2,
          lastAttackerId: '',
          lastAttackerName: '',
          yaw: s.y,
          netTargetPos: spawn.clone(),
          netTargetYaw: s.y,
          netHasSnap: true,
        };
        this.bots.push(bot);
      }

      if (!bot.netTargetPos) bot.netTargetPos = bot.body.pos.clone();
      const prevAlive = bot.alive;
      bot.netTargetPos.set(s.p[0], s.p[1], s.p[2]);
      bot.netTargetYaw = s.y;
      bot.hp = s.hp;
      bot.alive = s.al;
      bot.rig.root.visible = bot.alive;
      bot.rig.updateHealthBar(bot.hp, bot.maxHp);

      // Snap immediately on spawn, respawn, or large teleport (>12m) so bots never glide across walls.
      const distSq = bot.body.pos.distanceToSquared(bot.netTargetPos);
      if (isNew || !bot.netHasSnap || (!prevAlive && bot.alive) || distSq > 144) {
        bot.body.pos.copy(bot.netTargetPos);
        bot.yaw = s.y;
        bot.rig.root.position.copy(bot.body.pos);
        bot.rig.root.rotation.y = bot.yaw;
        bot.netHasSnap = true;
      }
    }
  }

  /** Smoothly interpolates mirrored network bots every animation frame (frame-rate independent). */
  public updateNetworkInterpolation(dt: number): void {
    const safeDt = Math.max(dt, 0.001);
    const alpha = 1 - Math.exp(-12 * safeDt);
    for (const bot of this.bots) {
      if (bot.flashTimer > 0) {
        bot.flashTimer -= safeDt;
        if (bot.flashTimer <= 0) {
          bot.rig.setFlash(false);
          bot.glbVisual?.setFlash(false);
        }
      }
      if (!bot.alive) continue;
      if (bot.netTargetPos) {
        const prevX = bot.body.pos.x;
        const prevZ = bot.body.pos.z;
        bot.body.pos.lerp(bot.netTargetPos, alpha);
        if (bot.netTargetYaw !== undefined) {
          bot.yaw = lerpAngle(bot.yaw, bot.netTargetYaw, alpha);
        }
        bot.rig.root.position.copy(bot.body.pos);
        bot.rig.root.rotation.y = bot.yaw;
        const moveSpd = Math.hypot(bot.body.pos.x - prevX, bot.body.pos.z - prevZ) / safeDt;
        if (bot.glbVisual) {
          bot.glbVisual.playClip(moveSpd > 0.8 ? 'run' : 'idle');
          bot.glbVisual.update(safeDt);
        } else {
          bot.rig.animate(safeDt, moveSpd, bot.phaseSeed);
        }
      }
    }
  }

  /** Backwards-compatible wrapper that updates targets and runs one interpolation step. */
  public applyNetworkBots(list: BotSync[], dt: number): void {
    this.syncNetworkTargets(list);
    this.updateNetworkInterpolation(dt);
  }

  public clear(): void {
    for (const bot of this.bots) {
      // Return reparented gun back inside rig before disposing if GLB had taken ownership
      if (bot.gun.parent && bot.gun.parent !== bot.rig.rightArm) {
        bot.gun.parent.remove(bot.gun);
        bot.rig.rightArm.add(bot.gun);
      }
      bot.glbVisual?.dispose();
      this.scene.remove(bot.rig.root);
      bot.rig.dispose();
    }
    this.bots.length = 0;
  }

  public dispose(): void {
    this.clear();
  }
}
