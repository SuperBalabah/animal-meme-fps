import * as THREE from 'three';

export interface AABB {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  tag?: string;
}

/**
 * Walkable inclined ramp climbing from yStart to yEnd along `dir`.
 * - '+x': climbs as x increases from minX -> maxX
 * - '-x': climbs as x decreases from maxX -> minX
 * - '+z': climbs as z increases from minZ -> maxZ
 * - '-z': climbs as z decreases from maxZ -> minZ
 */
export interface Ramp {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  yStart: number;
  yEnd: number;
  dir: '+x' | '-x' | '+z' | '-z';
}

export interface PlayerMoveInput {
  wishX: number; // world-space desired horizontal unit-ish vector X
  wishZ: number; // world-space desired horizontal unit-ish vector Z
  jumpPressed: boolean;
  sprinting: boolean;
  speedMultiplier?: number;
}

export interface PhysicsBody {
  pos: THREE.Vector3; // feet center position
  vel: THREE.Vector3;
  radius: number;
  height: number;
  eyeHeight: number;
  grounded: boolean;
  onRamp: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
}

export const PHYSICS_CONSTANTS = {
  FIXED_DT: 1 / 60,
  MAX_FRAME_DT: 0.05,
  GRAVITY: 26,
  JUMP_SPEED: 10.6,
  WALK_SPEED: 7.4,
  SPRINT_SPEED: 10.8,
  GROUND_ACCEL: 58,
  AIR_ACCEL: 18,
  GROUND_FRICTION: 12,
  AIR_DRAG: 0.8,
  PLAYER_RADIUS: 0.4,
  PLAYER_HEIGHT: 1.7,
  EYE_HEIGHT: 1.48,
  STEP_HEIGHT: 0.34,
  COYOTE_TIME: 0.1,
  JUMP_BUFFER_TIME: 0.11,
  OUT_OF_BOUNDS_Y: -12,
} as const;

export function createPlayerBody(spawn: THREE.Vector3): PhysicsBody {
  return {
    pos: spawn.clone(),
    vel: new THREE.Vector3(),
    radius: PHYSICS_CONSTANTS.PLAYER_RADIUS,
    height: PHYSICS_CONSTANTS.PLAYER_HEIGHT,
    eyeHeight: PHYSICS_CONSTANTS.EYE_HEIGHT,
    grounded: false,
    onRamp: false,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
  };
}

export function getRampHeightAt(ramp: Ramp, x: number, z: number): number {
  let t = 0;
  switch (ramp.dir) {
    case '+x':
      t = (x - ramp.minX) / (ramp.maxX - ramp.minX);
      break;
    case '-x':
      t = (ramp.maxX - x) / (ramp.maxX - ramp.minX);
      break;
    case '+z':
      t = (z - ramp.minZ) / (ramp.maxZ - ramp.minZ);
      break;
    case '-z':
      t = (ramp.maxZ - z) / (ramp.maxZ - ramp.minZ);
      break;
  }
  const clamped = Math.max(0, Math.min(1, t));
  return ramp.yStart + (ramp.yEnd - ramp.yStart) * clamped;
}

export class PhysicsWorld {
  public readonly boxes: AABB[] = [];
  public readonly ramps: Ramp[] = [];
  private accumulator = 0;

  public addBox(box: AABB): void {
    this.boxes.push(box);
  }

  public addRamp(ramp: Ramp): void {
    this.ramps.push(ramp);
  }

  public applyKnockback(body: PhysicsBody, impulse: THREE.Vector3): void {
    body.vel.add(impulse);
    if (impulse.y > 0.5) {
      body.grounded = false;
      body.onRamp = false;
      body.coyoteTimer = 0;
    }
  }

  /**
   * Advances physics using a fixed 60Hz timestep.
   * Returns how many sub-steps were executed.
   */
  public step(
    body: PhysicsBody,
    input: PlayerMoveInput,
    frameDt: number,
    onOutOfBounds?: () => void
  ): number {
    const dt = Math.min(Math.max(frameDt, 0), PHYSICS_CONSTANTS.MAX_FRAME_DT);
    this.accumulator += dt;

    let steps = 0;
    let jumpQueued = input.jumpPressed;
    const fixedDt = PHYSICS_CONSTANTS.FIXED_DT;

    while (this.accumulator >= fixedDt) {
      this.fixedUpdate(body, input, jumpQueued, fixedDt, onOutOfBounds);
      jumpQueued = false;
      this.accumulator -= fixedDt;
      steps++;
    }
    return steps;
  }

  private fixedUpdate(
    body: PhysicsBody,
    input: PlayerMoveInput,
    jumpPressed: boolean,
    dt: number,
    onOutOfBounds?: () => void
  ): void {
    const C = PHYSICS_CONSTANTS;
    const speedMult = input.speedMultiplier ?? 1;
    const maxSpeed = (input.sprinting ? C.SPRINT_SPEED : C.WALK_SPEED) * speedMult;

    if (jumpPressed) {
      body.jumpBufferTimer = C.JUMP_BUFFER_TIME;
    } else if (body.jumpBufferTimer > 0) {
      body.jumpBufferTimer = Math.max(0, body.jumpBufferTimer - dt);
    }

    if (body.grounded) {
      body.coyoteTimer = C.COYOTE_TIME;
    } else if (body.coyoteTimer > 0) {
      body.coyoteTimer = Math.max(0, body.coyoteTimer - dt);
    }

    // Horizontal acceleration & friction
    const wishLen = Math.hypot(input.wishX, input.wishZ);
    const nx = wishLen > 1e-4 ? input.wishX / Math.max(1, wishLen) : 0;
    const nz = wishLen > 1e-4 ? input.wishZ / Math.max(1, wishLen) : 0;

    if (body.grounded) {
      if (wishLen > 1e-4) {
        const targetVx = nx * maxSpeed;
        const targetVz = nz * maxSpeed;
        const blend = Math.min(1, (C.GROUND_ACCEL / Math.max(maxSpeed, 1)) * dt);
        body.vel.x += (targetVx - body.vel.x) * blend;
        body.vel.z += (targetVz - body.vel.z) * blend;
      } else {
        const drop = Math.max(0, 1 - C.GROUND_FRICTION * dt);
        body.vel.x *= drop;
        body.vel.z *= drop;
        if (Math.hypot(body.vel.x, body.vel.z) < 0.05) {
          body.vel.x = 0;
          body.vel.z = 0;
        }
      }
    } else {
      if (wishLen > 1e-4) {
        const addVx = nx * C.AIR_ACCEL * dt;
        const addVz = nz * C.AIR_ACCEL * dt;
        const nextX = body.vel.x + addVx;
        const nextZ = body.vel.z + addVz;
        const curH = Math.hypot(body.vel.x, body.vel.z);
        const nextH = Math.hypot(nextX, nextZ);
        // Preserve knockback speed if already above maxSpeed
        if (nextH <= Math.max(maxSpeed, curH) + 0.01) {
          body.vel.x = nextX;
          body.vel.z = nextZ;
        } else if (curH > 1e-4) {
          const scale = curH / nextH;
          body.vel.x = nextX * scale;
          body.vel.z = nextZ * scale;
        }
      } else {
        const drag = Math.max(0, 1 - C.AIR_DRAG * dt);
        body.vel.x *= drag;
        body.vel.z *= drag;
      }
    }

    // Jump check (with coyote time + jump buffer)
    if (body.jumpBufferTimer > 0 && body.coyoteTimer > 0) {
      body.vel.y = C.JUMP_SPEED;
      body.grounded = false;
      body.onRamp = false;
      body.coyoteTimer = 0;
      body.jumpBufferTimer = 0;
    }

    // Gravity
    body.vel.y -= C.GRAVITY * dt;

    const wasGrounded = body.grounded;
    const prevY = body.pos.y;

    // Move horizontally (separate X / Z for crisp wall sliding)
    body.pos.x += body.vel.x * dt;
    this.resolveHorizontal(body, 'x');

    body.pos.z += body.vel.z * dt;
    this.resolveHorizontal(body, 'z');

    // Move vertically
    body.pos.y += body.vel.y * dt;
    this.resolveVertical(body, prevY, wasGrounded);

    if (body.pos.y < C.OUT_OF_BOUNDS_Y) {
      onOutOfBounds?.();
    }
  }

  private resolveHorizontal(body: PhysicsBody, axis: 'x' | 'z'): void {
    const r = body.radius;
    const bodyMinY = body.pos.y + 0.02;
    const bodyMaxY = body.pos.y + body.height;

    for (let i = 0; i < this.boxes.length; i++) {
      const box = this.boxes[i];
      if (bodyMaxY <= box.minY || bodyMinY >= box.maxY) continue;

      if (
        body.pos.x + r <= box.minX ||
        body.pos.x - r >= box.maxX ||
        body.pos.z + r <= box.minZ ||
        body.pos.z - r >= box.maxZ
      ) {
        continue;
      }

      // Allow smooth step-up onto very low ledges (ramp seams, curbs)
      const stepDelta = box.maxY - body.pos.y;
      if (stepDelta > 0 && stepDelta <= PHYSICS_CONSTANTS.STEP_HEIGHT && body.vel.y <= 0.5) {
        body.pos.y = box.maxY;
        continue;
      }

      if (axis === 'x') {
        const pushLeft = body.pos.x + r - box.minX;
        const pushRight = box.maxX - (body.pos.x - r);
        if (pushLeft < pushRight) {
          body.pos.x = box.minX - r;
        } else {
          body.pos.x = box.maxX + r;
        }
        body.vel.x = 0;
      } else {
        const pushBack = body.pos.z + r - box.minZ;
        const pushFront = box.maxZ - (body.pos.z - r);
        if (pushBack < pushFront) {
          body.pos.z = box.minZ - r;
        } else {
          body.pos.z = box.maxZ + r;
        }
        body.vel.z = 0;
      }
    }

    // Prevent clipping horizontally under the tall side of ramps
    for (let i = 0; i < this.ramps.length; i++) {
      const ramp = this.ramps[i];
      const insideXZ =
        body.pos.x + r > ramp.minX &&
        body.pos.x - r < ramp.maxX &&
        body.pos.z + r > ramp.minZ &&
        body.pos.z - r < ramp.maxZ;
      if (!insideXZ) continue;

      const surfaceY = getRampHeightAt(
        ramp,
        Math.max(ramp.minX, Math.min(ramp.maxX, body.pos.x)),
        Math.max(ramp.minZ, Math.min(ramp.maxZ, body.pos.z))
      );

      // Only block when well below the sloped deck (cannot step/climb onto it from under)
      if (body.pos.y < surfaceY - 0.58) {
        if (axis === 'x') {
          const pushLeft = body.pos.x + r - ramp.minX;
          const pushRight = ramp.maxX - (body.pos.x - r);
          body.pos.x = pushLeft < pushRight ? ramp.minX - r : ramp.maxX + r;
          body.vel.x = 0;
        } else {
          const pushBack = body.pos.z + r - ramp.minZ;
          const pushFront = ramp.maxZ - (body.pos.z - r);
          body.pos.z = pushBack < pushFront ? ramp.minZ - r : ramp.maxZ + r;
          body.vel.z = 0;
        }
      }
    }
  }

  private resolveVertical(body: PhysicsBody, prevY: number, wasGrounded: boolean): void {
    const r = body.radius * 0.92;
    let landed = false;
    let landedOnRamp = false;
    let bestFloorY = -Infinity;

    // 1. Check AABBs (floor, platforms, crates, roofs)
    for (let i = 0; i < this.boxes.length; i++) {
      const box = this.boxes[i];
      if (
        body.pos.x + r <= box.minX ||
        body.pos.x - r >= box.maxX ||
        body.pos.z + r <= box.minZ ||
        body.pos.z - r >= box.maxZ
      ) {
        continue;
      }

      // Ceiling hit
      if (body.vel.y > 0 && prevY + body.height <= box.minY + 0.12 && body.pos.y + body.height >= box.minY) {
        body.pos.y = box.minY - body.height;
        body.vel.y = 0;
        continue;
      }

      // Floor / landing hit
      if (
        body.vel.y <= 0 &&
        prevY >= box.maxY - PHYSICS_CONSTANTS.STEP_HEIGHT &&
        body.pos.y <= box.maxY
      ) {
        if (box.maxY > bestFloorY) {
          bestFloorY = box.maxY;
          landed = true;
          landedOnRamp = false;
        }
      }
    }

    // 2. Check walkable ramps (smooth stick while descending or ascending, including flat->ramp transition)
    const snapDownAllowance = wasGrounded ? 0.55 : 0.08;
    for (let i = 0; i < this.ramps.length; i++) {
      const ramp = this.ramps[i];
      const pad = body.radius * 0.45;
      if (
        body.pos.x < ramp.minX - pad ||
        body.pos.x > ramp.maxX + pad ||
        body.pos.z < ramp.minZ - pad ||
        body.pos.z > ramp.maxZ + pad
      ) {
        continue;
      }

      const rampY = getRampHeightAt(ramp, body.pos.x, body.pos.z);
      const closeToSurface =
        body.vel.y <= 1.2 &&
        prevY >= rampY - 0.6 &&
        body.pos.y <= rampY + snapDownAllowance;

      if (closeToSurface && rampY >= bestFloorY - 0.05) {
        bestFloorY = rampY;
        landed = true;
        landedOnRamp = true;
      }
    }

    if (landed) {
      body.pos.y = bestFloorY;
      body.vel.y = 0;
      body.grounded = true;
      body.onRamp = landedOnRamp;
    } else {
      body.grounded = false;
      body.onRamp = false;
    }
  }
}
