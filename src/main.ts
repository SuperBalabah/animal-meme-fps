import './style.css';
import { CHARACTERS, CharacterId, getCharacterById } from './data/characters';
import { formatKillFeed } from './data/weapons';
import { AssetManager } from './engine/AssetManager';
import { AudioSynth } from './engine/AudioSynth';
import { createPlayerBody, PhysicsBody } from './engine/Physics';
import { SceneManager } from './engine/SceneManager';
import { disposeSharedStylizedResources } from './engine/StylizedMaterials';
import { buildRooftopArena } from './game/ArenaBuilder';
import { BotManager } from './game/BotManager';
import { ControlModeSetting, PlayerController } from './game/PlayerController';
import { CombatTarget, HitEvent, WeaponSystem } from './game/WeaponFactory';
import { HudUI } from './ui/HudUI';
import { TouchControlsUI } from './ui/TouchControlsUI';

type GamePhase = 'title' | 'playing' | 'paused';

declare global {
  interface Window {
    __GAME_DEBUG__?: () => {
      phase: GamePhase;
      pos: [number, number, number];
      vel: [number, number, number];
      hp: number;
      kills: number;
      deaths: number;
      charId: CharacterId;
      weaponId: string;
      botCount: number;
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

const PLAYER_ID = 'local_player';

function createApp(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui-root') as HTMLDivElement;

  const sceneManager = new SceneManager(canvas);
  const arena = buildRooftopArena();
  sceneManager.scene.add(arena.group);

  const audio = new AudioSynth();
  const assets = new AssetManager();
  const playerBody: PhysicsBody = createPlayerBody(arena.spawnPoints[0]);
  const touchUI = new TouchControlsUI(uiRoot);
  const bots = new BotManager(sceneManager.scene, arena.physics, arena.pickFarthestSpawn, assets);

  let phase: GamePhase = 'title';
  let selectedCharId: CharacterId = 'sheep';
  let botCount = 4;
  let playerHp = 100;
  const playerMaxHp = 100;
  let kills = 0;
  let deaths = 0;
  let respawnTimer = 0;
  let isFiring = false;
  let slowTimer = 0;
  let plungerTimer = 0;
  let jitterTimer = 0;
  let coffeeRoll = 0;
  let debugVisible = false;
  let toastTimer: number | null = null;
  let fps = 60;
  let fpsFrames = 0;
  let fpsElapsed = 0;
  let orbitAngle = 0;
  let matchStarted = false;

  // --- Top HUD & Debug Panel ---
  const hudTop = document.createElement('div');
  hudTop.className = 'hud-top';
  const badge = document.createElement('div');
  badge.className = 'badge-pill';
  badge.textContent = '屋頂大亂鬥｜夕陽祭典版';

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
    if (phase === 'playing') setPhase('paused');
    else if (phase === 'paused') resumeGame();
  });
  hudActions.append(statsBtn, menuBtn);
  hudTop.append(badge, hudActions);

  const debugPanel = document.createElement('div');
  debugPanel.className = 'debug-panel hidden';

  const controlsHint = document.createElement('div');
  controlsHint.className = 'controls-hint hidden';
  controlsHint.textContent = 'WASD 移動 · 左鍵開火 · R 換彈 · 1-5/滾輪 切槍 · Esc 暫停';

  const toast = document.createElement('div');
  toast.className = 'toast';
  const showToast = (msg: string) => {
    toast.textContent = msg;
    toast.classList.add('visible');
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('visible'), 1600);
  };

  // --- Combat & Weapon System ---
  const hud = new HudUI(uiRoot, (idx) => {
    audio.unlock();
    weaponSystem.selectWeapon(idx);
  });

  const handleHit = (hit: HitEvent) => {
    if (hit.targetId === PLAYER_ID) {
      if (respawnTimer > 0) return;
      if (hit.knockback.lengthSq() > 0.01) {
        arena.physics.applyKnockback(playerBody, hit.knockback);
      }
      if (hit.statusEffect === 'slow_staple') {
        slowTimer = Math.max(slowTimer, hit.statusDurationMs / 1000);
      } else if (hit.statusEffect === 'plunger_blind') {
        plungerTimer = Math.max(plungerTimer, hit.statusDurationMs / 1000);
        audio.playPlungerPop(0.95);
      } else if (hit.statusEffect === 'coffee_jitter') {
        jitterTimer = Math.max(jitterTimer, hit.statusDurationMs / 1000);
      }
      if (hit.damage <= 0) return;

      playerHp = Math.max(0, playerHp - hit.damage);
      hud.triggerDamageFlash();
      audio.playHurt();

      if (playerHp <= 0) {
        deaths += 1;
        respawnTimer = 3.0;
        isFiring = false;
        slowTimer = 0;
        plungerTimer = 0;
        jitterTimer = 0;
        hud.pushKillFeed(formatKillFeed(hit.attackerName, getCharacterById(selectedCharId).name, hit.weapon));
      }
      return;
    }

    // Target is a bot
    const res = bots.applyHit(
      hit.targetId,
      hit.damage,
      hit.knockback,
      hit.statusEffect,
      hit.statusDurationMs,
      hit.attackerId,
      hit.attackerName
    );
    if (hit.attackerId === PLAYER_ID && hit.damage > 0 && res.bot) {
      hud.triggerHitMarker(res.killed);
      if (res.killed) {
        kills += 1;
        audio.playKillChime();
        hud.pushKillFeed(formatKillFeed('你', res.bot.name, hit.weapon));
      } else {
        audio.playHitMarker();
      }
    }
  };

  const weaponSystem = new WeaponSystem(
    sceneManager.scene,
    sceneManager.vmScene,
    sceneManager.camera,
    arena.physics.boxes,
    arena.physics.ramps,
    audio,
    selectedCharId,
    handleHit
  );
  weaponSystem.setViewModelVisible(false);

  // --- Start / Pause Overlay ---
  const overlay = document.createElement('div');
  overlay.className = 'overlay';

  const card = document.createElement('div');
  card.className = 'panel-card';

  const titleEl = document.createElement('h1');
  titleEl.textContent = '動物×迷因大亂鬥';

  const subtitleEl = document.createElement('p');
  subtitleEl.className = 'subtitle';
  subtitleEl.textContent = '選擇角色與 AI 人數，開槍體驗 5 把黑色幽默武器！';

  const primaryBtn = document.createElement('button');
  primaryBtn.type = 'button';
  primaryBtn.className = 'primary-btn';
  primaryBtn.textContent = '開始屋頂大亂鬥';

  const settingsGrid = document.createElement('div');
  settingsGrid.className = 'settings-grid';

  // Character Picker
  const charRow = document.createElement('div');
  charRow.className = 'setting-row';
  const charLabel = document.createElement('span');
  charLabel.textContent = `選擇角色：${getCharacterById(selectedCharId).name}`;
  const charGrid = document.createElement('div');
  charGrid.className = 'char-grid';
  const charButtons = new Map<CharacterId, HTMLButtonElement>();

  CHARACTERS.forEach((c) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'char-btn';
    btn.innerHTML = `<span class="char-emoji">${c.badgeEmoji}</span><span>${c.name}</span>`;
    btn.addEventListener('click', () => {
      audio.unlock();
      selectedCharId = c.id;
      weaponSystem.setCharacterHands(c.id);
      if (c.id === 'sheep') audio.playSheepBleat();
      else audio.playSwap();
      syncCharButtons();
      if (matchStarted) {
        bots.spawnBots(botCount, selectedCharId, arena.spawnPoints);
      }
    });
    charButtons.set(c.id, btn);
    charGrid.appendChild(btn);
  });
  const syncCharButtons = () => {
    const cfg = getCharacterById(selectedCharId);
    charLabel.textContent = `選擇角色：${cfg.name}（${cfg.tagline}）`;
    charButtons.forEach((btn, id) => btn.classList.toggle('active', id === selectedCharId));
  };
  syncCharButtons();
  charRow.append(charLabel, charGrid);

  // Bot count selector
  const botRow = document.createElement('div');
  botRow.className = 'setting-row';
  const botLabel = document.createElement('span');
  botLabel.textContent = 'AI 機器人數量';
  const botSeg = document.createElement('div');
  botSeg.className = 'segmented';
  botSeg.style.gridTemplateColumns = 'repeat(4, 1fr)';
  const botButtons = new Map<number, HTMLButtonElement>();
  [0, 3, 4, 5].forEach((n) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = n === 0 ? '靶場' : `${n} 隻`;
    btn.addEventListener('click', () => {
      botCount = n;
      botButtons.forEach((b, k) => b.classList.toggle('active', k === n));
      if (matchStarted) {
        bots.spawnBots(botCount, selectedCharId, arena.spawnPoints);
      }
    });
    botButtons.set(n, btn);
    botSeg.appendChild(btn);
  });
  botButtons.get(botCount)?.classList.add('active');
  botRow.append(botLabel, botSeg);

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

  // Volume slider
  const volRow = document.createElement('label');
  volRow.className = 'setting-row';
  const volLabel = document.createElement('span');
  volLabel.textContent = '音效音量：70%';
  const volInput = document.createElement('input');
  volInput.type = 'range';
  volInput.min = '0';
  volInput.max = '1';
  volInput.step = '0.05';
  volInput.value = '0.7';
  volRow.append(volLabel, volInput);

  // Control mode toggle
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

  settingsGrid.append(charRow, botRow, sensRow, volRow, modeRow, resetBtn);

  const keycaps = document.createElement('div');
  keycaps.className = 'keycap-list';
  keycaps.innerHTML =
    '<span>左鍵 開火</span><span>1-5 切槍</span><span>R 換彈</span><span>WASD 移動</span><span>Space 跳躍</span>';

  card.append(titleEl, subtitleEl, primaryBtn, settingsGrid, keycaps);
  overlay.appendChild(card);

  uiRoot.append(hudTop, debugPanel, controlsHint, toast, overlay);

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
      audio.unlock();
      isFiring = firing;
    },
    onReload: () => {
      audio.unlock();
      weaponSystem.startReload();
    },
    onWeaponSelect: (idx) => {
      audio.unlock();
      weaponSystem.selectWeapon(idx);
    },
    onWeaponCycle: (delta) => {
      audio.unlock();
      weaponSystem.cycleWeapon(delta);
    },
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

  volInput.addEventListener('input', () => {
    const val = parseFloat(volInput.value);
    audio.setVolume(val);
    volLabel.textContent = `音效音量：${Math.round(val * 100)}%`;
  });

  const respawnPlayerAt = (spawnPos = arena.spawnPoints[0], yaw = Math.atan2(-spawnPos.x, -spawnPos.z) + Math.PI) => {
    playerBody.pos.copy(spawnPos);
    playerBody.vel.set(0, 0, 0);
    playerBody.grounded = false;
    playerBody.onRamp = false;
    playerHp = playerMaxHp;
    slowTimer = 0;
    plungerTimer = 0;
    jitterTimer = 0;
    coffeeRoll = 0;
    weaponSystem.refillAllAmmo();
    controller.resetOrientation(yaw, -0.04);
    sceneManager.camera.rotation.z = 0;
  };

  resetBtn.addEventListener('click', () => {
    respawnPlayerAt();
    showToast('已重置到屋頂出生點');
  });

  const setPhase = (next: GamePhase) => {
    phase = next;
    const isPlaying = phase === 'playing';
    controller.setActive(isPlaying);
    weaponSystem.setViewModelVisible(isPlaying && respawnTimer <= 0);
    overlay.classList.toggle('hidden', isPlaying);
    controlsHint.classList.toggle('hidden', !isPlaying || controller.isTouchMode());

    if (phase === 'paused') {
      isFiring = false;
      coffeeRoll = 0;
      sceneManager.camera.rotation.z = 0;
      titleEl.textContent = '暫停／切換角色';
      subtitleEl.textContent = '隨時可以換角、調整 AI 人數、靈敏度與音量。';
      primaryBtn.textContent = '繼續大亂鬥';
      controller.exitPointerLock();
    } else if (phase === 'title') {
      titleEl.textContent = '動物×迷因大亂鬥';
      subtitleEl.textContent = '選擇角色與 AI 人數，開槍體驗 5 把黑色幽默武器！';
      primaryBtn.textContent = '開始屋頂大亂鬥';
    }
  };

  const resumeGame = () => {
    audio.unlock();
    if (!matchStarted) {
      matchStarted = true;
      bots.spawnBots(botCount, selectedCharId, arena.spawnPoints);
      respawnPlayerAt(arena.spawnPoints[0]);
    }
    setPhase('playing');
    if (!controller.isTouchMode()) {
      controller.requestDesktopPointerLock();
    }
  };

  primaryBtn.addEventListener('click', resumeGame);

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && phase === 'playing' && !controller.isPointerLocked()) {
      setPhase('paused');
    }
  });

  respawnPlayerAt();
  setPhase('title');

  // --- Read-only debug handle ---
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
      hp: playerHp,
      kills,
      deaths,
      charId: selectedCharId,
      weaponId: weaponSystem.getCurrentWeapon().id,
      botCount: bots.bots.length,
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
      if (slowTimer > 0) slowTimer = Math.max(0, slowTimer - dt);
      if (plungerTimer > 0) plungerTimer = Math.max(0, plungerTimer - dt);
      if (jitterTimer > 0) jitterTimer = Math.max(0, jitterTimer - dt);

      const playerTarget: CombatTarget = {
        id: PLAYER_ID,
        name: getCharacterById(selectedCharId).name,
        pos: playerBody.pos,
        radius: 0.42,
        height: 1.7,
        alive: respawnTimer <= 0,
      };
      const allTargets: CombatTarget[] = [playerTarget, ...bots.getTargets()];

      if (respawnTimer > 0) {
        respawnTimer -= dt;
        weaponSystem.setViewModelVisible(false);
        if (respawnTimer <= 0) {
          respawnTimer = 0;
          const enemyPositions = bots.bots.filter((b) => b.alive).map((b) => b.body.pos.clone());
          const sp = arena.pickFarthestSpawn(enemyPositions);
          const toCenterYaw = Math.atan2(-sp.x, -sp.z) + Math.PI;
          respawnPlayerAt(sp, toCenterYaw);
          weaponSystem.setViewModelVisible(true);
        }
      } else {
        const moveInput = controller.sampleMoveInput();
        const speedMult = (slowTimer > 0 ? 0.65 : 1.0) * (jitterTimer > 0 ? 1.25 : 1.0);
        moveInput.speedMultiplier = speedMult;

        arena.physics.step(playerBody, moveInput, dt, () => {
          deaths += 1;
          respawnTimer = 3.0;
          isFiring = false;
          hud.pushKillFeed(`${getCharacterById(selectedCharId).name} 不小心飛出屋頂了`);
        });

        // Mobile aim-assist gentle slowdown when crosshair is near enemy
        if (controller.isTouchMode()) {
          controller.lookSpeedScale = weaponSystem.isAimingNearTarget(allTargets, PLAYER_ID) ? 0.68 : 1.0;
        } else {
          controller.lookSpeedScale = 1.0;
        }

        if (isFiring) {
          weaponSystem.tryPlayerFire(
            PLAYER_ID,
            '你',
            allTargets,
            controller.isTouchMode()
          );
        }

        controller.syncCamera(playerBody, dt, moveInput.sprinting);

        // Apply recoil kick + smooth coffee jitter roll (always decays cleanly back to 0!) + megaphone/duck shake
        if (weaponSystem.recoilPitchKick > 0.001) {
          sceneManager.camera.rotation.x += weaponSystem.recoilPitchKick * 0.55;
        }
        if (jitterTimer > 0) {
          coffeeRoll = Math.sin(now * 0.055) * 0.025;
          sceneManager.camera.rotation.x += Math.cos(now * 0.072) * 0.008;
        } else if (Math.abs(coffeeRoll) > 0.0005) {
          coffeeRoll *= Math.exp(-dt * 12);
        } else {
          coffeeRoll = 0;
        }
        const shakeAmt = weaponSystem.screenShake;
        const shakeZ = shakeAmt > 0.0005 ? (Math.random() - 0.5) * shakeAmt * 0.9 : 0;
        if (shakeAmt > 0.0005) {
          sceneManager.camera.rotation.x += (Math.random() - 0.5) * shakeAmt;
          sceneManager.camera.rotation.y += (Math.random() - 0.5) * shakeAmt * 0.6;
        }
        sceneManager.camera.rotation.z = coffeeRoll + shakeZ;
      }

      const pSpeed = Math.hypot(playerBody.vel.x, playerBody.vel.z);
      weaponSystem.update(dt, pSpeed, allTargets, controller.isTouchMode());
      bots.update(dt, playerTarget, weaponSystem, (bot) => {
        if (bot.lastAttackerId === PLAYER_ID) {
          kills += 1;
          audio.playKillChime();
          hud.pushKillFeed(`你 把 ${bot.name} 轟下屋頂了！`);
        } else {
          hud.pushKillFeed(`${bot.name} 飛出屋頂墜樓了`);
        }
      });

      hud.update(dt, {
        hp: playerHp,
        maxHp: playerMaxHp,
        kills,
        deaths,
        weaponIdx: weaponSystem.currentWeaponIdx,
        ammo: weaponSystem.getCurrentAmmo(),
        isReloading: weaponSystem.isReloading,
        reloadProgress: weaponSystem.reloadProgress,
        respawnSec: respawnTimer,
        slowActive: slowTimer > 0,
        jitterActive: jitterTimer > 0,
        plungerActive: plungerTimer > 0,
        character: getCharacterById(selectedCharId),
        touchMode: controller.isTouchMode(),
        visible: true,
      });
    } else if (phase === 'title') {
      orbitAngle += dt * 0.14;
      const rad = 26;
      sceneManager.camera.position.set(
        Math.cos(orbitAngle) * rad,
        11.5,
        Math.sin(orbitAngle) * rad
      );
      sceneManager.camera.lookAt(0, 1.5, 0);
      hud.update(dt, {
        hp: playerHp,
        maxHp: playerMaxHp,
        kills,
        deaths,
        weaponIdx: weaponSystem.currentWeaponIdx,
        ammo: weaponSystem.getCurrentAmmo(),
        isReloading: false,
        reloadProgress: 0,
        respawnSec: 0,
        slowActive: false,
        jitterActive: false,
        plungerActive: false,
        character: getCharacterById(selectedCharId),
        touchMode: controller.isTouchMode(),
        visible: false,
      });
    } else {
      hud.update(dt, {
        hp: playerHp,
        maxHp: playerMaxHp,
        kills,
        deaths,
        weaponIdx: weaponSystem.currentWeaponIdx,
        ammo: weaponSystem.getCurrentAmmo(),
        isReloading: weaponSystem.isReloading,
        reloadProgress: weaponSystem.reloadProgress,
        respawnSec: 0,
        slowActive: slowTimer > 0,
        jitterActive: jitterTimer > 0,
        plungerActive: plungerTimer > 0,
        character: getCharacterById(selectedCharId),
        touchMode: controller.isTouchMode(),
        visible: false,
      });
    }

    sceneManager.render();

    if (debugVisible) {
      const s = sceneManager.getStats();
      debugPanel.innerHTML = [
        `FPS: ${Math.round(fps)} | DPR: ${s.pixelRatio.toFixed(2)}`,
        `Draw Calls: ${s.drawCalls} | Tris: ${s.triangles.toLocaleString()}`,
        `Pos: ${playerBody.pos.x.toFixed(1)}, ${playerBody.pos.y.toFixed(2)}, ${playerBody.pos.z.toFixed(1)}`,
        `Bots: ${bots.bots.filter((b) => b.alive).length}/${bots.bots.length} | Wep: ${weaponSystem.getCurrentWeapon().shortName}`,
      ].join('<br>');
    }
  };

  rafId = requestAnimationFrame(tick);

  window.addEventListener('beforeunload', () => {
    cancelAnimationFrame(rafId);
    bots.dispose();
    weaponSystem.dispose();
    hud.dispose();
    audio.dispose();
    assets.dispose();
    controller.dispose();
    touchUI.dispose();
    sceneManager.dispose();
    disposeSharedStylizedResources();
  });
}

createApp();
