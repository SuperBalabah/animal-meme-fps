import * as THREE from 'three';
import { PhysicsBody, PlayerMoveInput } from '../engine/Physics';
import { TouchControlsUI } from '../ui/TouchControlsUI';

export type ControlModeSetting = 'auto' | 'desktop' | 'mobile';

export interface PlayerControllerOptions {
  canvas: HTMLCanvasElement;
  camera: THREE.PerspectiveCamera;
  touchUI: TouchControlsUI;
  onPointerLockChange?: (locked: boolean) => void;
  onFireChange?: (firing: boolean) => void;
  onReload?: () => void;
  onWeaponSelect?: (index: number) => void;
  onWeaponCycle?: (delta: number) => void;
}

const MAX_PITCH = THREE.MathUtils.degToRad(84);

export class PlayerController {
  public yaw = -Math.PI * 0.75; // face toward arena center from spawn 0
  public pitch = -0.05;
  public sensitivity = 1.0;
  public lookSpeedScale = 1.0;
  public modeSetting: ControlModeSetting = 'auto';
  public active = false;

  private readonly canvas: HTMLCanvasElement;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly touchUI: TouchControlsUI;
  private readonly opts: PlayerControllerOptions;

  private readonly keys = new Set<string>();
  private jumpQueued = false;
  private bobTimer = 0;
  private currentFov = 75;
  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchSprinting = false;
  private desktopFiring = false;
  private isLocked = false;
  private readonly detectedTouch: boolean;

  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onMouseMoveBound: (e: MouseEvent) => void;
  private readonly onMouseDownBound: (e: MouseEvent) => void;
  private readonly onMouseUpBound: (e: MouseEvent) => void;
  private readonly onWheelBound: (e: WheelEvent) => void;
  private readonly onPointerLockChangeBound: () => void;
  private readonly onBlurBound: () => void;

  constructor(opts: PlayerControllerOptions) {
    this.opts = opts;
    this.canvas = opts.canvas;
    this.camera = opts.camera;
    this.touchUI = opts.touchUI;

    this.detectedTouch =
      window.matchMedia('(pointer: coarse)').matches ||
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0;

    this.touchUI.setCallbacks({
      onMove: (x, y, sprinting) => {
        this.touchMoveX = x;
        this.touchMoveY = y;
        this.touchSprinting = sprinting;
      },
      onLookDelta: (dx, dy) => {
        if (!this.active) return;
        const scale = 0.0042 * this.sensitivity * this.lookSpeedScale;
        this.yaw -= dx * scale;
        this.pitch = THREE.MathUtils.clamp(this.pitch - dy * scale, -MAX_PITCH, MAX_PITCH);
      },
      onJump: () => {
        if (this.active) this.jumpQueued = true;
      },
      onFireChange: (firing) => {
        this.opts.onFireChange?.(firing);
      },
      onReload: () => {
        this.opts.onReload?.();
      },
      onWeaponSwap: () => {
        this.opts.onWeaponCycle?.(1);
      },
    });

    this.onKeyDownBound = (e) => this.handleKeyDown(e);
    this.onKeyUpBound = (e) => this.handleKeyUp(e);
    this.onMouseMoveBound = (e) => this.handleMouseMove(e);
    this.onMouseDownBound = (e) => this.handleMouseDown(e);
    this.onMouseUpBound = (e) => this.handleMouseUp(e);
    this.onWheelBound = (e) => this.handleWheel(e);
    this.onPointerLockChangeBound = () => this.handlePointerLockChange();
    this.onBlurBound = () => this.clearInputs();

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('mousemove', this.onMouseMoveBound);
    window.addEventListener('mousedown', this.onMouseDownBound);
    window.addEventListener('mouseup', this.onMouseUpBound);
    window.addEventListener('wheel', this.onWheelBound, { passive: true });
    window.addEventListener('blur', this.onBlurBound);
    document.addEventListener('pointerlockchange', this.onPointerLockChangeBound);

    this.syncTouchVisibility();
  }

  public isTouchMode(): boolean {
    if (this.modeSetting === 'mobile') return true;
    if (this.modeSetting === 'desktop') return false;
    return this.detectedTouch;
  }

  public setModeSetting(mode: ControlModeSetting): void {
    this.modeSetting = mode;
    if (this.isTouchMode() && document.pointerLockElement === this.canvas) {
      document.exitPointerLock?.();
    }
    this.syncTouchVisibility();
  }

  public setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.clearInputs();
    }
    this.syncTouchVisibility();
  }

  public requestDesktopPointerLock(): void {
    if (this.isTouchMode()) return;
    try {
      const maybePromise = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    } catch {
      // Headless or restricted environments may reject pointer lock silently.
    }
  }

  public exitPointerLock(): void {
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }

  public isPointerLocked(): boolean {
    return this.isLocked;
  }

  public resetOrientation(yaw: number, pitch = -0.04): void {
    this.yaw = yaw;
    this.pitch = THREE.MathUtils.clamp(pitch, -MAX_PITCH, MAX_PITCH);
  }

  private syncTouchVisibility(): void {
    this.touchUI.setVisible(this.active && this.isTouchMode());
  }

  private clearInputs(): void {
    this.keys.clear();
    this.jumpQueued = false;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchSprinting = false;
    if (this.desktopFiring) {
      this.desktopFiring = false;
      this.opts.onFireChange?.(false);
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      if (this.active) e.preventDefault();
    }
    if (!this.active) return;

    this.keys.add(e.code);

    if (e.code === 'Space' && !e.repeat) {
      this.jumpQueued = true;
    } else if (e.code === 'KeyR' && !e.repeat) {
      this.opts.onReload?.();
    } else if (e.code.startsWith('Digit') && !e.repeat) {
      const idx = parseInt(e.code.slice(5), 10) - 1;
      if (idx >= 0 && idx <= 4) this.opts.onWeaponSelect?.(idx);
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private handleMouseMove(e: MouseEvent): void {
    if (!this.active || !this.isLocked || this.isTouchMode()) return;
    const scale = 0.0022 * this.sensitivity;
    this.yaw -= e.movementX * scale;
    this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * scale, -MAX_PITCH, MAX_PITCH);
  }

  private handleMouseDown(e: MouseEvent): void {
    if (!this.active || this.isTouchMode()) return;
    if (e.target !== this.canvas) return;
    if (!this.isLocked) {
      this.requestDesktopPointerLock();
      return;
    }
    if (e.button === 0) {
      this.desktopFiring = true;
      this.opts.onFireChange?.(true);
    }
  }

  private handleMouseUp(e: MouseEvent): void {
    if (e.button === 0 && this.desktopFiring) {
      this.desktopFiring = false;
      this.opts.onFireChange?.(false);
    }
  }

  private handleWheel(e: WheelEvent): void {
    if (!this.active || this.isTouchMode()) return;
    if (Math.abs(e.deltaY) < 4) return;
    this.opts.onWeaponCycle?.(e.deltaY > 0 ? 1 : -1);
  }

  private handlePointerLockChange(): void {
    this.isLocked = document.pointerLockElement === this.canvas;
    if (!this.isLocked) {
      this.clearInputs();
    }
    this.opts.onPointerLockChange?.(this.isLocked);
  }

  public sampleMoveInput(): PlayerMoveInput {
    let localX = 0;
    let localZ = 0;

    if (this.active) {
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) localX -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) localX += 1;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) localZ -= 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) localZ += 1;

      if (Math.abs(this.touchMoveX) > 0.01 || Math.abs(this.touchMoveY) > 0.01) {
        localX += this.touchMoveX;
        localZ += this.touchMoveY;
      }
    }

    const sprinting =
      this.active &&
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprinting);

    // Convert camera-relative input (forward = -sin(yaw), -cos(yaw)) to world wish vector
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const wishX = localX * cosY + localZ * sinY;
    const wishZ = -localX * sinY + localZ * cosY;

    const jumpPressed = this.jumpQueued;
    this.jumpQueued = false;

    return {
      wishX,
      wishZ,
      jumpPressed,
      sprinting,
    };
  }

  public syncCamera(body: PhysicsBody, dt: number, sprinting: boolean): void {
    const hSpeed = Math.hypot(body.vel.x, body.vel.z);
    let bobY = 0;
    let bobX = 0;

    if (body.grounded && hSpeed > 1.2) {
      const freq = sprinting ? 12.5 : 9.2;
      const amp = Math.min(1, hSpeed / 8) * (sprinting ? 0.065 : 0.045);
      this.bobTimer += dt * freq;
      bobY = Math.sin(this.bobTimer) * amp;
      bobX = Math.cos(this.bobTimer * 0.5) * amp * 0.45;
    } else {
      this.bobTimer = 0;
    }

    const targetFov = body.grounded && sprinting && hSpeed > 5 ? 81 : 75;
    this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 10);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);

    this.camera.position.set(
      body.pos.x + bobX * cosY,
      body.pos.y + body.eyeHeight + bobY,
      body.pos.z - bobX * sinY
    );
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('mousemove', this.onMouseMoveBound);
    window.removeEventListener('mousedown', this.onMouseDownBound);
    window.removeEventListener('mouseup', this.onMouseUpBound);
    window.removeEventListener('wheel', this.onWheelBound);
    window.removeEventListener('blur', this.onBlurBound);
    document.removeEventListener('pointerlockchange', this.onPointerLockChangeBound);
  }
}
