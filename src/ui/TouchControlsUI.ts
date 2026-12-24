export interface TouchCallbacks {
  onMove: (x: number, y: number, sprinting: boolean) => void;
  onLookDelta: (dx: number, dy: number) => void;
  onJump: () => void;
  onFireChange: (firing: boolean) => void;
  onReload: () => void;
  onWeaponSwap: () => void;
}

const JOYSTICK_RADIUS = 46;

export class TouchControlsUI {
  public readonly element: HTMLDivElement;
  private readonly orientationBanner: HTMLDivElement;
  private readonly leftZone: HTMLDivElement;
  private readonly rightZone: HTMLDivElement;
  private readonly joyBase: HTMLDivElement;
  private readonly joyKnob: HTMLDivElement;
  private readonly fireBtn: HTMLButtonElement;
  private readonly jumpBtn: HTMLButtonElement;
  private readonly reloadBtn: HTMLButtonElement;
  private readonly swapBtn: HTMLButtonElement;

  private callbacks: TouchCallbacks = {
    onMove: () => {},
    onLookDelta: () => {},
    onJump: () => {},
    onFireChange: () => {},
    onReload: () => {},
    onWeaponSwap: () => {},
  };

  private visible = false;
  private bannerDismissed = false;

  // Independent pointer tracking (pointerId isolation)
  private movePointerId: number | null = null;
  private moveOriginX = 0;
  private moveOriginY = 0;

  private lookPointerId: number | null = null;
  private lookLastX = 0;
  private lookLastY = 0;

  private firePointerId: number | null = null;
  private fireLastX = 0;
  private fireLastY = 0;

  private readonly onOrientationBound: () => void;

  constructor(parent: HTMLElement) {
    this.element = document.createElement('div');
    this.element.className = 'touch-layer hidden';

    // Portrait orientation friendly hint (non-blocking)
    this.orientationBanner = document.createElement('div');
    this.orientationBanner.className = 'orientation-banner hidden';
    const bannerText = document.createElement('span');
    bannerText.textContent = '建議橫拿手機以獲得最佳射擊體驗';
    const bannerActions = document.createElement('div');
    bannerActions.style.display = 'flex';
    bannerActions.style.gap = '6px';

    if (document.fullscreenEnabled) {
      const fsBtn = document.createElement('button');
      fsBtn.type = 'button';
      fsBtn.textContent = '全螢幕';
      fsBtn.addEventListener('click', () => {
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen?.().catch(() => {});
        } else {
          document.exitFullscreen?.().catch(() => {});
        }
      });
      bannerActions.appendChild(fsBtn);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '關閉';
    closeBtn.addEventListener('click', () => {
      this.bannerDismissed = true;
      this.updateOrientationBanner();
    });
    bannerActions.appendChild(closeBtn);
    this.orientationBanner.append(bannerText, bannerActions);

    // Left 0%..45% floating joystick zone
    this.leftZone = document.createElement('div');
    this.leftZone.className = 'touch-zone-left';
    this.joyBase = document.createElement('div');
    this.joyBase.className = 'joystick-base';
    this.joyKnob = document.createElement('div');
    this.joyKnob.className = 'joystick-knob';
    this.joyBase.appendChild(this.joyKnob);

    // Right 45%..100% look zone
    this.rightZone = document.createElement('div');
    this.rightZone.className = 'touch-zone-right';

    // Thumb buttons (>=56px)
    const btnGroup = document.createElement('div');
    btnGroup.className = 'touch-buttons';

    this.fireBtn = this.makeBtn('touch-btn touch-btn-fire', '開火');
    this.jumpBtn = this.makeBtn('touch-btn touch-btn-jump', '跳');
    this.reloadBtn = this.makeBtn('touch-btn touch-btn-reload', '換彈');
    this.swapBtn = this.makeBtn('touch-btn touch-btn-swap', '切槍');

    btnGroup.append(this.fireBtn, this.jumpBtn, this.reloadBtn, this.swapBtn);
    this.element.append(this.leftZone, this.rightZone, this.joyBase, btnGroup);
    parent.append(this.element, this.orientationBanner);

    this.bindJoystick();
    this.bindLookZone();
    this.bindButtons();

    this.onOrientationBound = () => this.updateOrientationBanner();
    window.addEventListener('resize', this.onOrientationBound);
    window.addEventListener('orientationchange', this.onOrientationBound);
  }

  private makeBtn(className: string, label: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    btn.textContent = label;
    return btn;
  }

  public setCallbacks(cb: TouchCallbacks): void {
    this.callbacks = cb;
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.element.classList.toggle('hidden', !visible);
    if (!visible) {
      this.resetPointers();
    }
    this.updateOrientationBanner();
  }

  private updateOrientationBanner(): void {
    const portrait = window.innerHeight > window.innerWidth;
    const show = this.visible && portrait && !this.bannerDismissed;
    this.orientationBanner.classList.toggle('hidden', !show);
  }

  private resetPointers(): void {
    this.movePointerId = null;
    this.lookPointerId = null;
    if (this.firePointerId !== null) {
      this.firePointerId = null;
      this.fireBtn.classList.remove('pressed');
      this.callbacks.onFireChange(false);
    }
    this.joyBase.classList.remove('active');
    this.joyKnob.style.transform = 'translate(0px, 0px)';
    this.callbacks.onMove(0, 0, false);
  }

  private bindJoystick(): void {
    this.leftZone.addEventListener('pointerdown', (e) => {
      if (this.movePointerId !== null) return;
      e.preventDefault();
      this.movePointerId = e.pointerId;
      this.leftZone.setPointerCapture?.(e.pointerId);
      this.moveOriginX = e.clientX;
      this.moveOriginY = e.clientY;
      this.joyBase.style.left = `${e.clientX}px`;
      this.joyBase.style.top = `${e.clientY}px`;
      this.joyKnob.style.transform = 'translate(0px, 0px)';
      this.joyBase.classList.add('active');
    });

    this.leftZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.movePointerId) return;
      e.preventDefault();
      const rawDx = e.clientX - this.moveOriginX;
      const rawDy = e.clientY - this.moveOriginY;
      const dist = Math.hypot(rawDx, rawDy);
      const clamped = Math.min(dist, JOYSTICK_RADIUS);
      const angle = Math.atan2(rawDy, rawDx);
      const kx = Math.cos(angle) * clamped;
      const ky = Math.sin(angle) * clamped;
      this.joyKnob.style.transform = `translate(${kx}px, ${ky}px)`;

      const nx = clamped / JOYSTICK_RADIUS;
      const outX = dist > 2 ? Math.cos(angle) * nx : 0;
      const outY = dist > 2 ? Math.sin(angle) * nx : 0;
      this.callbacks.onMove(outX, outY, nx >= 0.88);
    });

    const endMove = (e: PointerEvent) => {
      if (e.pointerId !== this.movePointerId) return;
      this.movePointerId = null;
      this.joyBase.classList.remove('active');
      this.joyKnob.style.transform = 'translate(0px, 0px)';
      this.callbacks.onMove(0, 0, false);
    };

    this.leftZone.addEventListener('pointerup', endMove);
    this.leftZone.addEventListener('pointercancel', endMove);
  }

  private bindLookZone(): void {
    this.rightZone.addEventListener('pointerdown', (e) => {
      if (this.lookPointerId !== null) return;
      e.preventDefault();
      this.lookPointerId = e.pointerId;
      this.rightZone.setPointerCapture?.(e.pointerId);
      this.lookLastX = e.clientX;
      this.lookLastY = e.clientY;
    });

    this.rightZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookPointerId) return;
      e.preventDefault();
      const dx = e.clientX - this.lookLastX;
      const dy = e.clientY - this.lookLastY;
      this.lookLastX = e.clientX;
      this.lookLastY = e.clientY;
      this.callbacks.onLookDelta(dx, dy);
    });

    const endLook = (e: PointerEvent) => {
      if (e.pointerId !== this.lookPointerId) return;
      this.lookPointerId = null;
    };

    this.rightZone.addEventListener('pointerup', endLook);
    this.rightZone.addEventListener('pointercancel', endLook);
  }

  private bindButtons(): void {
    // Fire button supports Aim-while-Firing!
    this.fireBtn.addEventListener('pointerdown', (e) => {
      if (this.firePointerId !== null) return;
      e.preventDefault();
      e.stopPropagation();
      this.firePointerId = e.pointerId;
      this.fireBtn.setPointerCapture?.(e.pointerId);
      this.fireLastX = e.clientX;
      this.fireLastY = e.clientY;
      this.fireBtn.classList.add('pressed');
      this.callbacks.onFireChange(true);
    });

    this.fireBtn.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.firePointerId) return;
      e.preventDefault();
      e.stopPropagation();
      const dx = e.clientX - this.fireLastX;
      const dy = e.clientY - this.fireLastY;
      this.fireLastX = e.clientX;
      this.fireLastY = e.clientY;
      this.callbacks.onLookDelta(dx, dy);
    });

    const endFire = (e: PointerEvent) => {
      if (e.pointerId !== this.firePointerId) return;
      this.firePointerId = null;
      this.fireBtn.classList.remove('pressed');
      this.callbacks.onFireChange(false);
    };
    this.fireBtn.addEventListener('pointerup', endFire);
    this.fireBtn.addEventListener('pointercancel', endFire);

    this.jumpBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.jumpBtn.classList.add('pressed');
      this.callbacks.onJump();
    });
    const endJump = () => this.jumpBtn.classList.remove('pressed');
    this.jumpBtn.addEventListener('pointerup', endJump);
    this.jumpBtn.addEventListener('pointercancel', endJump);

    this.reloadBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.reloadBtn.classList.add('pressed');
      this.callbacks.onReload();
    });
    const endReload = () => this.reloadBtn.classList.remove('pressed');
    this.reloadBtn.addEventListener('pointerup', endReload);
    this.reloadBtn.addEventListener('pointercancel', endReload);

    this.swapBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.swapBtn.classList.add('pressed');
      this.callbacks.onWeaponSwap();
    });
    const endSwap = () => this.swapBtn.classList.remove('pressed');
    this.swapBtn.addEventListener('pointerup', endSwap);
    this.swapBtn.addEventListener('pointercancel', endSwap);
  }

  public dispose(): void {
    window.removeEventListener('resize', this.onOrientationBound);
    window.removeEventListener('orientationchange', this.onOrientationBound);
    this.element.remove();
    this.orientationBanner.remove();
  }
}
