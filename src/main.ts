import './style.css';
import { createPlayerBody, PhysicsBody } from './engine/Physics';
import { SceneManager } from './engine/SceneManager';
import { buildRooftopArena } from './game/ArenaBuilder';
import { ControlModeSetting, PlayerController } from './game/PlayerController';
import { TouchControlsUI } from './ui/TouchControlsUI';

type GamePhase = 'title' | 'playing' | 'paused';

declare global {
  interface Window {
    __GAME_DEBUG__?: () => {
      phase: GamePhase;
      pos: [number, number, number];
      vel: [number, number, number];
      yaw: number;
      pitch: number;
      grounded: boolean;
      onRamp: boolean;
      touchMode: boolean;
      drawCalls: number;
      triangles: number;
      pixelRatio: number;
      fps: number;
    };
  }
}

function createApp(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui-root') as HTMLDivElement;

  const sceneManager = new SceneManager(canvas);
  const arena = buildRooftopArena();
  sceneManager.scene.add(arena.group);

  const playerBody: PhysicsBody = createPlayerBody(arena.spawnPoints[0]);
  const touchUI = new TouchControlsUI(uiRoot);

  let phase: GamePhase = 'title';
  let debugVisible = false;
  let toastTimer: number | null = null;
  let fps = 60;
  let fpsFrames = 0;
  let fpsElapsed = 0;
  let orbitAngle = 0;

  // --- Lightweight Milestone 1 HUD ---
  const crosshair = document.createElement('div');
  crosshair.className = 'crosshair hidden';

  const hudTop = document.createElement('div');
  hudTop.className = 'hud-top';
  const badge = document.createElement('div');
  badge.className = 'badge-pill';
  badge.textContent = '屋頂白盒試玩｜Milestone 1';

  const hudActions = document.createElement('div');
  hudActions.className = 'hud-actions';

  const statsBtn = document.createElement('button');
  statsBtn.type = 'button';
  statsBtn.className = 'icon-btn';
  statsBtn.textContent = '效能';
  statsBtn.addEventListener('click', () => {
    debugVisible = !debugVisible;
    debugPanel.classList.toggle('hidden', !debugVisible);
  });

  const menuBtn = document.createElement('button');
  menuBtn.type = 'button';
  menuBtn.className = 'icon-btn';
  menuBtn.textContent = '選單';
  menuBtn.addEventListener('click', () => {
    if (phase === 'playing') {
      setPhase('paused');
    } else if (phase === 'paused') {
      resumeGame();
    }
  });
  hudActions.append(statsBtn, menuBtn);
  hudTop.append(badge, hudActions);

  const debugPanel = document.createElement('div');
  debugPanel.className = 'debug-panel hidden';

  const controlsHint = document.createElement('div');
  controlsHint.className = 'controls-hint hidden';
  controlsHint.textContent = 'WASD 移動 · Shift 衝刺 · Space 跳躍 · 滑鼠轉視角 · Esc 暫停';

  const toast = document.createElement('div');
  toast.className = 'toast';

  const showToast = (msg: string) => {
    toast.textContent = msg;
    toast.classList.add('visible');
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('visible'), 1600);
  };

  // --- Start / Pause Overlay ---
  const overlay = document.createElement('div');
  overlay.className = 'overlay';

  const card = document.createElement('div');
  card.className = 'panel-card';

  const titleEl = document.createElement('h1');
  titleEl.textContent = '動物×迷因大亂鬥';

  const subtitleEl = document.createElement('p');
  subtitleEl.className = 'subtitle';
  subtitleEl.textContent =
    'Milestone 1 陽光屋頂白盒：支援電腦滑鼠鍵盤與手機雙指觸控，驗證碰撞、斜坡與流暢走位。';

  const primaryBtn = document.createElement('button');
  primaryBtn.type = 'button';
  primaryBtn.className = 'primary-btn';
  primaryBtn.textContent = '進入屋頂競技場';

  const settingsGrid = document.createElement('div');
  settingsGrid.className = 'settings-grid';

  // Sensitivity slider
  const sensRow = document.createElement('label');
  sensRow.className = 'setting-row';
  const sensLabel = document.createElement('span');
  sensLabel.textContent = '視角靈敏度：1.0×';
  const sensInput = document.createElement('input');
  sensInput.type = 'range';
  sensInput.min = '0.4';
  sensInput.max = '2.4';
  sensInput.step = '0.1';
  sensInput.value = '1.0';
  sensRow.append(sensLabel, sensInput);

  // Control mode segmented toggle
  const modeRow = document.createElement('div');
  modeRow.className = 'setting-row';
  const modeLabel = document.createElement('span');
  modeLabel.textContent = '操作模式';
  const modeSeg = document.createElement('div');
  modeSeg.className = 'segmented';
  const modeOptions: Array<{ mode: ControlModeSetting; label: string }> = [
    { mode: 'auto', label: '自動偵測' },
    { mode: 'desktop', label: '電腦鍵鼠' },
    { mode: 'mobile', label: '手機觸控' },
  ];
  const modeButtons = new Map<ControlModeSetting, HTMLButtonElement>();

  modeRow.append(modeLabel, modeSeg);

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'secondary-btn';
  resetBtn.textContent = '回到出生點';

  settingsGrid.append(sensRow, modeRow, resetBtn);

  const keycaps = document.createElement('div');
  keycaps.className = 'keycap-list';
  keycaps.innerHTML =
    '<span>WASD 移動</span><span>Space 跳躍</span><span>Shift 衝刺</span><span>Esc 選單</span>';

  card.append(titleEl, subtitleEl, primaryBtn, settingsGrid, keycaps);
  overlay.appendChild(card);

  uiRoot.append(crosshair, hudTop, debugPanel, controlsHint, toast, overlay);

  // --- Player Controller ---
  const controller = new PlayerController({
    canvas,
    camera: sceneManager.camera,
    touchUI,
    onPointerLockChange: (locked) => {
      if (!locked && phase === 'playing' && !controller.isTouchMode()) {
        setPhase('paused');
      }
    },
    onFireChange: (firing) => {
      if (firing) showToast('開火鍵觸發（Milestone 2 實裝武器）');
    },
    onReload: () => showToast('換彈（Milestone 2 實裝）'),
    onWeaponCycle: (delta) => showToast(delta > 0 ? '下一把武器（Milestone 2）' : '上一把武器（Milestone 2）'),
  });

  const syncModeButtons = () => {
    modeButtons.forEach((btn, mode) => {
      btn.classList.toggle('active', controller.modeSetting === mode);
    });
    controlsHint.classList.toggle('hidden', phase !== 'playing' || controller.isTouchMode());
  };

  modeOptions.forEach(({ mode, label }) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.addEventListener('click', () => {
      controller.setModeSetting(mode);
      syncModeButtons();
    });
    modeButtons.set(mode, btn);
    modeSeg.appendChild(btn);
  });
  syncModeButtons();

  sensInput.addEventListener('input', () => {
    const val = parseFloat(sensInput.value);
    controller.sensitivity = val;
    sensLabel.textContent = `視角靈敏度：${val.toFixed(1)}×`;
  });

  const resetPlayerToSpawn = () => {
    playerBody.pos.copy(arena.spawnPoints[0]);
    playerBody.vel.set(0, 0, 0);
    playerBody.grounded = false;
    playerBody.onRamp = false;
    controller.resetOrientation(-Math.PI * 0.75, -0.05);
  };

  resetBtn.addEventListener('click', () => {
    resetPlayerToSpawn();
    showToast('已重置到屋頂出生點');
  });

  const setPhase = (next: GamePhase) => {
    phase = next;
    const isPlaying = phase === 'playing';
    controller.setActive(isPlaying);
    overlay.classList.toggle('hidden', isPlaying);
    crosshair.classList.toggle('hidden', !isPlaying);
    controlsHint.classList.toggle('hidden', !isPlaying || controller.isTouchMode());

    if (phase === 'paused') {
      titleEl.textContent = '已暫停';
      subtitleEl.textContent = '可調整視角靈敏度、切換操作模式或回到出生點。';
      primaryBtn.textContent = '繼續試玩';
      controller.exitPointerLock();
    } else if (phase === 'title') {
      titleEl.textContent = '動物×迷因大亂鬥';
      subtitleEl.textContent =
        'Milestone 1 陽光屋頂白盒：支援電腦滑鼠鍵盤與手機雙指觸控，驗證碰撞、斜坡與流暢走位。';
      primaryBtn.textContent = '進入屋頂競技場';
    }
  };

  const resumeGame = () => {
    setPhase('playing');
    if (!controller.isTouchMode()) {
      controller.requestDesktopPointerLock();
    }
  };

  primaryBtn.addEventListener('click', resumeGame);

  // Also allow Escape to close/toggle pause when pointer lock isn't active
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && phase === 'playing' && !controller.isPointerLocked()) {
      setPhase('paused');
    }
  });

  resetPlayerToSpawn();
  setPhase('title');

  // --- Read-only debug handle for automated checks ---
  window.__GAME_DEBUG__ = () => {
    const s = sceneManager.getStats();
    return {
      phase,
      pos: [
        Number(playerBody.pos.x.toFixed(2)),
        Number(playerBody.pos.y.toFixed(2)),
        Number(playerBody.pos.z.toFixed(2)),
      ],
      vel: [
        Number(playerBody.vel.x.toFixed(2)),
        Number(playerBody.vel.y.toFixed(2)),
        Number(playerBody.vel.z.toFixed(2)),
      ],
      yaw: Number(controller.yaw.toFixed(3)),
      pitch: Number(controller.pitch.toFixed(3)),
      grounded: playerBody.grounded,
      onRamp: playerBody.onRamp,
      touchMode: controller.isTouchMode(),
      drawCalls: s.drawCalls,
      triangles: s.triangles,
      pixelRatio: s.pixelRatio,
      fps: Math.round(fps),
    };
  };

  // --- Main Loop ---
  let lastTime = performance.now();
  let rafId = 0;

  const tick = (now: number) => {
    rafId = requestAnimationFrame(tick);
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    fpsFrames++;
    fpsElapsed += dt;
    if (fpsElapsed >= 0.4) {
      fps = fpsFrames / fpsElapsed;
      fpsFrames = 0;
      fpsElapsed = 0;
    }

    if (phase === 'playing') {
      const moveInput = controller.sampleMoveInput();
      arena.physics.step(playerBody, moveInput, dt, resetPlayerToSpawn);
      controller.syncCamera(playerBody, dt, moveInput.sprinting);
    } else if (phase === 'title') {
      orbitAngle += dt * 0.14;
      const rad = 26;
      sceneManager.camera.position.set(
        Math.cos(orbitAngle) * rad,
        11.5,
        Math.sin(orbitAngle) * rad
      );
      sceneManager.camera.lookAt(0, 1.5, 0);
    }

    sceneManager.render();

    if (debugVisible) {
      const s = sceneManager.getStats();
      debugPanel.innerHTML = [
        `FPS: ${Math.round(fps)} | DPR: ${s.pixelRatio.toFixed(2)}`,
        `Draw Calls: ${s.drawCalls} | Tris: ${s.triangles.toLocaleString()}`,
        `Pos: ${playerBody.pos.x.toFixed(1)}, ${playerBody.pos.y.toFixed(2)}, ${playerBody.pos.z.toFixed(1)}`,
        `Ground: ${playerBody.grounded ? (playerBody.onRamp ? 'RAMP' : 'YES') : 'AIR'} | Mode: ${controller.isTouchMode() ? 'TOUCH' : 'DESK'}`,
      ].join('<br>');
    }
  };

  rafId = requestAnimationFrame(tick);

  window.addEventListener('beforeunload', () => {
    cancelAnimationFrame(rafId);
    controller.dispose();
    touchUI.dispose();
    sceneManager.dispose();
  });
}

createApp();
