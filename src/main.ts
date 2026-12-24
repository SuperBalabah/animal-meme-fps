import './style.css';
import { CHARACTERS, CharacterId, getCharacterById } from './data/characters';
import { formatKillFeed, WEAPONS } from './data/weapons';
import { AssetManager } from './engine/AssetManager';
import { AudioSynth } from './engine/AudioSynth';
import { createPlayerBody, PhysicsBody } from './engine/Physics';
import { SceneManager } from './engine/SceneManager';
import { disposeSharedStylizedResources } from './engine/StylizedMaterials';
import { buildRooftopArena } from './game/ArenaBuilder';
import { BotManager } from './game/BotManager';
import { MatchManager } from './game/MatchManager';
import { ControlModeSetting, PlayerController } from './game/PlayerController';
import { RemotePlayerManager } from './game/RemotePlayerManager';
import { CombatTarget, HitEvent, WeaponSystem } from './game/WeaponFactory';
import {
  generateRoomCode,
  NetworkManager,
  sanitizeRoomCode,
  type AnimCode,
} from './net/NetworkManager';
import { HudUI } from './ui/HudUI';
import { TouchControlsUI } from './ui/TouchControlsUI';
import * as THREE from 'three';

type GamePhase = 'title' | 'playing' | 'paused' | 'result';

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
      roomId: string;
      netStatus: string;
      peerCount: number;
      isHost: boolean;
      timeLeft: number;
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

const LOCAL_FALLBACK_ID = 'local_player';

function loadSavedNickname(): string {
  try {
    const saved = window.localStorage.getItem('amf_nickname');
    if (saved && saved.trim()) return saved.trim().slice(0, 12);
  } catch {
    // Ignore storage errors
  }
  const suffix = String(Math.floor(10 + Math.random() * 89));
  return `玩家${suffix}`;
}

function createApp(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui-root') as HTMLDivElement;

  const sceneManager = new SceneManager(canvas);
  const arena = buildRooftopArena();
  sceneManager.scene.add(arena.group);

  const audio = new AudioSynth();
  const assets = new AssetManager();
  const net = new NetworkManager();
  const match = new MatchManager();
  const remotes = new RemotePlayerManager(sceneManager.scene, assets);
  const playerBody: PhysicsBody = createPlayerBody(arena.spawnPoints[0]);
  const touchUI = new TouchControlsUI(uiRoot);
  const bots = new BotManager(sceneManager.scene, arena.physics, arena.pickFarthestSpawn, assets);

  let phase: GamePhase = 'title';
  let selectedCharId: CharacterId = 'sheep';
  let nickname = loadSavedNickname();
  let botCount = 4;
  let playerHp = 100;
  const playerMaxHp = 100;
  let kills = 0;
  let deaths = 0;
  let respawnTimer = 0;
  let isFiring = false;
  let showScoreboard = false;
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
  let hostSyncTimer = 0;

  const getLocalId = (): string => net.selfPeerId || LOCAL_FALLBACK_ID;
  const isAuthoritativeHost = (): boolean => !net.isOnline() || net.isHost;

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
  controlsHint.textContent = 'WASD 移動 · 左鍵開火 · R 換彈 · 1-5/滾輪 切槍 · Tab 戰績 · Esc 暫停';

  const toast = document.createElement('div');
  toast.className = 'toast';
  const showToast = (msg: string) => {
    toast.textContent = msg;
    toast.classList.add('visible');
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('visible'), 1800);
  };

  // --- Combat & Weapon System ---
  const hud = new HudUI(uiRoot, (idx) => {
    audio.unlock();
    weaponSystem.selectWeapon(idx);
  });

  const applyLocalDamage = (
    damage: number,
    knockback: THREE.Vector3,
    statusEffect: HitEvent['statusEffect'],
    statusDurationMs: number,
    attackerId: string,
    attackerName: string,
    weaponIdx: number
  ) => {
    if (respawnTimer > 0 || phase !== 'playing') return;
    if (knockback.lengthSq() > 0.01) {
      arena.physics.applyKnockback(playerBody, knockback);
    }
    if (statusEffect === 'slow_staple') {
      slowTimer = Math.max(slowTimer, statusDurationMs / 1000);
    } else if (statusEffect === 'plunger_blind') {
      plungerTimer = Math.max(plungerTimer, statusDurationMs / 1000);
      audio.playPlungerPop(0.95);
    } else if (statusEffect === 'coffee_jitter') {
      jitterTimer = Math.max(jitterTimer, statusDurationMs / 1000);
    }
    if (damage <= 0) return;

    playerHp = Math.max(0, playerHp - damage);
    hud.triggerDamageFlash();
    audio.playHurt();

    if (playerHp <= 0) {
      deaths += 1;
      respawnTimer = 3.0;
      isFiring = false;
      slowTimer = 0;
      plungerTimer = 0;
      jitterTimer = 0;
      coffeeRoll = 0;
      sceneManager.camera.rotation.z = 0;
      const w = WEAPONS[weaponIdx] ?? WEAPONS[0];
      match.recordKill(attackerId, getLocalId());
      hud.pushKillFeed(formatKillFeed(attackerName, nickname, w));
      if (net.isOnline()) {
        net.sendKill({
          v: getLocalId(),
          vn: nickname,
          a: attackerId,
          an: attackerName,
          w: weaponIdx,
          fall: false,
        });
      }
    }
  };

  const handleHit = (hit: HitEvent) => {
    const localId = getLocalId();
    const weaponIdx = Math.max(0, WEAPONS.findIndex((w) => w.id === hit.weapon.id));

    // Local player hit (e.g. from AI bot or self rocket jump knockback)
    if (hit.targetId === localId) {
      applyLocalDamage(
        hit.damage,
        hit.knockback,
        hit.statusEffect,
        hit.statusDurationMs,
        hit.attackerId,
        hit.attackerName,
        weaponIdx
      );
      return;
    }

    // Remote multiplayer peer hit (Shooter-Side Hit Detection!)
    if (remotes.peers.has(hit.targetId)) {
      if (hit.attackerId === localId && hit.damage > 0) {
        remotes.triggerHitFlash(hit.targetId);
        hud.triggerHitMarker(false);
        audio.playHitMarker();
      }
      if (hit.attackerId === localId || (isAuthoritativeHost() && hit.attackerId.startsWith('bot_'))) {
        net.sendHit({
          t: hit.targetId,
          dmg: hit.damage,
          kb: [hit.knockback.x, hit.knockback.y, hit.knockback.z],
          fx: hit.statusEffect,
          fxMs: hit.statusDurationMs,
          w: weaponIdx,
          an: hit.attackerId === localId ? nickname : hit.attackerName,
        });
      }
      return;
    }

    // Target is a bot (only Host/solo applies authoritative bot damage & kill score)
    if (!isAuthoritativeHost()) {
      if (hit.attackerId === localId && hit.damage > 0) {
        hud.triggerHitMarker(false);
        audio.playHitMarker();
        net.sendHit({
          t: hit.targetId,
          dmg: hit.damage,
          kb: [hit.knockback.x, hit.knockback.y, hit.knockback.z],
          fx: hit.statusEffect,
          fxMs: hit.statusDurationMs,
          w: weaponIdx,
          an: nickname,
        });
      }
      return;
    }

    const res = bots.applyHit(
      hit.targetId,
      hit.damage,
      hit.knockback,
      hit.statusEffect,
      hit.statusDurationMs,
      hit.attackerId,
      hit.attackerName
    );
    if (hit.attackerId === localId && hit.damage > 0 && res.bot) {
      hud.triggerHitMarker(res.killed);
      if (res.killed) {
        kills += 1;
        match.recordKill(localId, res.bot.id);
        audio.playKillChime();
        const feed = formatKillFeed(nickname, res.bot.name, hit.weapon);
        hud.pushKillFeed(feed);
        net.sendKill({ v: res.bot.id, vn: res.bot.name, a: localId, an: nickname, w: weaponIdx, fall: false });
      } else {
        audio.playHitMarker();
      }
    } else if (res.killed && res.bot) {
      match.recordKill(hit.attackerId, res.bot.id);
      hud.pushKillFeed(formatKillFeed(hit.attackerName, res.bot.name, hit.weapon));
      net.sendKill({ v: res.bot.id, vn: res.bot.name, a: hit.attackerId, an: hit.attackerName, w: weaponIdx, fall: false });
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
  weaponSystem.onLocalFire = (weaponIdx, origin, dir) => {
    if (net.isOnline()) {
      net.sendShoot({
        w: weaponIdx,
        o: [Number(origin.x.toFixed(2)), Number(origin.y.toFixed(2)), Number(origin.z.toFixed(2))],
        d: [Number(dir.x.toFixed(3)), Number(dir.y.toFixed(3)), Number(dir.z.toFixed(3))],
      });
    }
  };

  // --- Start / Pause / Result Overlay ---
  const overlay = document.createElement('div');
  overlay.className = 'overlay';

  const card = document.createElement('div');
  card.className = 'panel-card';

  const titleEl = document.createElement('h1');
  titleEl.textContent = '動物×迷因大亂鬥';

  const subtitleEl = document.createElement('p');
  subtitleEl.className = 'subtitle';
  subtitleEl.textContent = '開房傳連結給朋友，或單人跟 AI 展開 3 分鐘屋頂大亂鬥！';

  const primaryBtn = document.createElement('button');
  primaryBtn.type = 'button';
  primaryBtn.className = 'primary-btn';
  primaryBtn.textContent = '開始屋頂大亂鬥';

  const resultBoard = document.createElement('div');
  resultBoard.className = 'result-board hidden';

  const settingsGrid = document.createElement('div');
  settingsGrid.className = 'settings-grid';

  // Multiplayer Room & Nickname Panel
  const netBox = document.createElement('div');
  netBox.className = 'net-box';
  const nickRow = document.createElement('div');
  nickRow.className = 'net-row';
  const nickInput = document.createElement('input');
  nickInput.type = 'text';
  nickInput.maxLength = 12;
  nickInput.className = 'net-input';
  nickInput.placeholder = '輸入你的暱稱';
  nickInput.value = nickname;
  nickInput.addEventListener('change', () => {
    nickname = nickInput.value.trim().slice(0, 12) || loadSavedNickname();
    nickInput.value = nickname;
    try { window.localStorage.setItem('amf_nickname', nickname); } catch {}
    match.ensureEntry(getLocalId(), nickname, selectedCharId, false);
    net.sendHello({ n: nickname, c: selectedCharId, w: weaponSystem.currentWeaponIdx });
  });
  nickRow.append(nickInput);

  const roomRow = document.createElement('div');
  roomRow.className = 'net-row';
  const roomInput = document.createElement('input');
  roomInput.type = 'text';
  roomInput.maxLength = 10;
  roomInput.className = 'net-input';
  roomInput.placeholder = '房號（留空自動產生）';
  const urlRoom = NetworkManager.getRoomFromUrl();
  if (urlRoom) roomInput.value = urlRoom;

  const createRoomBtn = document.createElement('button');
  createRoomBtn.type = 'button';
  createRoomBtn.className = 'net-btn';
  createRoomBtn.textContent = '開新房';

  const joinRoomBtn = document.createElement('button');
  joinRoomBtn.type = 'button';
  joinRoomBtn.className = 'net-btn alt';
  joinRoomBtn.textContent = '加入';
  roomRow.append(roomInput, createRoomBtn, joinRoomBtn);

  const onlineActions = document.createElement('div');
  onlineActions.className = 'net-row hidden';
  const copyLinkBtn = document.createElement('button');
  copyLinkBtn.type = 'button';
  copyLinkBtn.className = 'net-btn';
  copyLinkBtn.style.flex = '1';
  copyLinkBtn.textContent = '複製邀請連結';
  const leaveRoomBtn = document.createElement('button');
  leaveRoomBtn.type = 'button';
  leaveRoomBtn.className = 'net-btn danger';
  leaveRoomBtn.textContent = '離開房間';
  onlineActions.append(copyLinkBtn, leaveRoomBtn);

  const netStatusEl = document.createElement('div');
  netStatusEl.className = 'net-status';
  netStatusEl.innerHTML = `<span><i class="dot"></i>目前：單機模式</span><span>可隨時開房連線</span>`;

  netBox.append(nickRow, roomRow, onlineActions, netStatusEl);

  // Character Picker
  const charRow = document.createElement('div');
  charRow.className = 'setting-row';
  const charLabel = document.createElement('span');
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
      match.ensureEntry(getLocalId(), nickname, selectedCharId, false);
      net.sendHello({ n: nickname, c: selectedCharId, w: weaponSystem.currentWeaponIdx });
      syncCharButtons();
      if (matchStarted && isAuthoritativeHost()) {
        syncBotsWithScoreboard();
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
  botLabel.textContent = 'AI 機器人數量（房主控制）';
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
      if (matchStarted && isAuthoritativeHost()) {
        syncBotsWithScoreboard();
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

  settingsGrid.append(netBox, charRow, botRow, sensRow, volRow, modeRow, resetBtn);

  const keycaps = document.createElement('div');
  keycaps.className = 'keycap-list';
  keycaps.innerHTML =
    '<span>左鍵 開火</span><span>1-5 切槍</span><span>R 換彈</span><span>Tab 戰績</span><span>Space 跳躍</span>';

  card.append(titleEl, subtitleEl, primaryBtn, resultBoard, settingsGrid, keycaps);
  overlay.appendChild(card);

  uiRoot.append(hudTop, debugPanel, controlsHint, toast, overlay);

  // --- Helpers ---
  const syncBotsWithScoreboard = () => {
    match.clearBots();
    bots.spawnBots(botCount, selectedCharId, arena.spawnPoints);
    bots.bots.forEach((b) => match.ensureEntry(b.id, b.name, b.charId, true));
  };

  const getAllCombatTargets = (): CombatTarget[] => {
    const playerTarget: CombatTarget = {
      id: getLocalId(),
      name: nickname,
      pos: playerBody.pos,
      radius: 0.42,
      height: 1.7,
      alive: respawnTimer <= 0,
    };
    return [playerTarget, ...bots.getTargets(), ...remotes.getTargets()];
  };

  // --- Trystero Callbacks ---
  net.setCallbacks({
    onStatusChange: (status, roomId, peerCount, isHost, message) => {
      netStatusEl.className = `net-status ${status}`;
      const online = status === 'connecting' || status === 'connected';
      roomRow.classList.toggle('hidden', online);
      onlineActions.classList.toggle('hidden', !online);
      if (status === 'offline') {
        netStatusEl.innerHTML = `<span><i class="dot"></i>目前：單機模式</span><span>可開房或輸入房號</span>`;
        remotes.clear();
      } else if (status === 'connecting') {
        netStatusEl.innerHTML = `<span><i class="dot"></i>連線中 ${roomId}</span><span>${message ?? ''}</span>`;
      } else if (status === 'connected') {
        const role = isHost ? '房主' : '成員';
        netStatusEl.innerHTML = `<span><i class="dot"></i>房間 ${roomId} · ${role}</span><span>在線 ${peerCount + 1} 人</span>`;
      } else {
        netStatusEl.innerHTML = `<span><i class="dot"></i>連線失敗</span><span>${message ?? '請稍後重試'}</span>`;
      }
      // Update scoreboard local ID when peerId arrives
      match.ensureEntry(getLocalId(), nickname, selectedCharId, false);
      if (net.selfPeerId) match.removeEntry(LOCAL_FALLBACK_ID);
    },
    onPeerHello: (peerId, data) => {
      remotes.upsertHello(peerId, data);
      match.ensureEntry(peerId, data.n, data.c, false);
      showToast(`${data.n} 加入了房間！`);
    },
    onPeerLeave: (peerId) => {
      const entity = remotes.peers.get(peerId);
      if (entity) showToast(`${entity.name} 離開了房間`);
      remotes.remove(peerId);
      match.removeEntry(peerId);
    },
    onPeerState: (peerId, data) => {
      remotes.applyState(peerId, data);
    },
    onPeerShoot: (peerId, data) => {
      const peer = remotes.peers.get(peerId);
      if (!peer) return;
      const w = WEAPONS[data.w] ?? WEAPONS[0];
      const origin = new THREE.Vector3(data.o[0], data.o[1], data.o[2]);
      const dir = new THREE.Vector3(data.d[0], data.d[1], data.d[2]).normalize();
      const dist = origin.distanceTo(playerBody.pos);
      const distScale = Math.max(0.16, 1 - dist / 42);
      // Visual & audio mirror only (damage is authoritative on shooter-side `hit` packet)
      weaponSystem.fireFromRay(peerId, peer.name, origin, dir, w, [], 1.0, distScale * 0.85);
    },
    onPeerHit: (senderPeerId, data) => {
      const localId = getLocalId();
      const w = WEAPONS[data.w] ?? WEAPONS[0];
      const kb = new THREE.Vector3(data.kb[0], data.kb[1], data.kb[2]);
      if (data.t === localId) {
        applyLocalDamage(data.dmg, kb, data.fx, data.fxMs, senderPeerId, data.an, data.w);
      } else if (isAuthoritativeHost() && data.t.startsWith('bot_')) {
        const res = bots.applyHit(data.t, data.dmg, kb, data.fx, data.fxMs, senderPeerId, data.an);
        if (res.killed && res.bot) {
          match.recordKill(senderPeerId, res.bot.id);
          hud.pushKillFeed(formatKillFeed(data.an, res.bot.name, w));
          net.sendKill({
            v: res.bot.id,
            vn: res.bot.name,
            a: senderPeerId,
            an: data.an,
            w: data.w,
            fall: false,
          });
        }
      }
    },
    onPeerKill: (_senderPeerId, data) => {
      const w = WEAPONS[data.w] ?? WEAPONS[0];
      if (data.a === getLocalId() && data.v !== getLocalId()) {
        kills += 1;
        hud.triggerHitMarker(true);
        audio.playKillChime();
      }
      match.recordKill(data.fall ? null : data.a, data.v);
      const msg = data.fall
        ? `${data.vn} 飛出屋頂墜樓了`
        : formatKillFeed(data.an, data.vn, w);
      hud.pushKillFeed(msg);
    },
    onMatchSync: (_senderPeerId, data) => {
      if (isAuthoritativeHost()) return;
      match.timeLeft = data.tl;
      match.applySyncPayload(data.sc, getLocalId());
      bots.applyNetworkBots(data.bots, 0.05);
      if (data.ph === 'result' && phase === 'playing') {
        showResultScreen();
      }
    },
    onRematch: () => {
      startNewRound();
    },
  });

  createRoomBtn.addEventListener('click', () => {
    audio.unlock();
    const code = sanitizeRoomCode(roomInput.value) || generateRoomCode();
    roomInput.value = code;
    void net.join(code, { n: nickname, c: selectedCharId, w: weaponSystem.currentWeaponIdx });
  });

  joinRoomBtn.addEventListener('click', () => {
    audio.unlock();
    const code = sanitizeRoomCode(roomInput.value);
    if (!code) {
      showToast('請先輸入房號，或點「開新房」');
      return;
    }
    void net.join(code, { n: nickname, c: selectedCharId, w: weaponSystem.currentWeaponIdx });
  });

  copyLinkBtn.addEventListener('click', async () => {
    const invite = net.buildInviteUrl();
    try {
      await navigator.clipboard.writeText(invite);
      showToast(`已複製邀請連結（房間 ${net.roomId}）`);
    } catch {
      window.prompt('複製這個邀請連結給朋友：', invite);
    }
  });

  leaveRoomBtn.addEventListener('click', () => {
    void net.leave();
    showToast('已離開房間，回到單機模式');
  });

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

  const respawnPlayerAt = (
    spawnPos = arena.spawnPoints[0],
    yaw = Math.atan2(-spawnPos.x, -spawnPos.z) + Math.PI
  ) => {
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

  const renderResultBoard = () => {
    const lb = match.getSortedLeaderboard();
    const localId = getLocalId();
    const winner = lb[0];
    titleEl.textContent = winner ? `🏆 冠軍：${winner.name}` : '對戰結束';
    subtitleEl.textContent = '3 分鐘屋頂大亂鬥結算排行榜';
    resultBoard.innerHTML = lb
      .map((e, i) => {
        const ch = getCharacterById(e.charId);
        return `<div class="sb-row ${e.id === localId ? 'me' : ''}">
          <span class="sb-rank">#${i + 1}</span>
          <span class="sb-name">${ch.badgeEmoji} ${e.name}${e.isBot ? ' <small>[AI]</small>' : ''}</span>
          <span class="sb-kd">${e.kills} 殺 / ${e.deaths} 亡</span>
        </div>`;
      })
      .join('');
  };

  const showResultScreen = () => {
    phase = 'result';
    isFiring = false;
    coffeeRoll = 0;
    sceneManager.camera.rotation.z = 0;
    controller.setActive(false);
    controller.exitPointerLock();
    weaponSystem.setViewModelVisible(false);
    renderResultBoard();
    resultBoard.classList.remove('hidden');
    settingsGrid.classList.add('hidden');
    keycaps.classList.add('hidden');
    primaryBtn.textContent = '再來一局';
    overlay.classList.remove('hidden');
    controlsHint.classList.add('hidden');
  };

  const startNewRound = () => {
    kills = 0;
    deaths = 0;
    respawnTimer = 0;
    match.startRound();
    match.ensureEntry(getLocalId(), nickname, selectedCharId, false);
    if (isAuthoritativeHost()) {
      syncBotsWithScoreboard();
    }
    respawnPlayerAt(arena.spawnPoints[0]);
    matchStarted = true;
    setPhase('playing');
    if (!controller.isTouchMode()) {
      controller.requestDesktopPointerLock();
    }
  };

  const setPhase = (next: GamePhase) => {
    phase = next;
    const isPlaying = phase === 'playing';
    controller.setActive(isPlaying);
    weaponSystem.setViewModelVisible(isPlaying && respawnTimer <= 0);
    overlay.classList.toggle('hidden', isPlaying);
    controlsHint.classList.toggle('hidden', !isPlaying || controller.isTouchMode());
    resultBoard.classList.toggle('hidden', next !== 'result');
    settingsGrid.classList.toggle('hidden', next === 'result');
    keycaps.classList.toggle('hidden', next === 'result');

    if (phase === 'paused') {
      isFiring = false;
      showScoreboard = false;
      coffeeRoll = 0;
      sceneManager.camera.rotation.z = 0;
      titleEl.textContent = '暫停／房間與設定';
      subtitleEl.textContent = net.isOnline()
        ? `目前在房間 ${net.roomId}（在線 ${net.getPeerCount() + 1} 人）`
        : '隨時可以開房連線、換角或調整 AI 人數。';
      primaryBtn.textContent = '繼續大亂鬥';
      controller.exitPointerLock();
    } else if (phase === 'title') {
      titleEl.textContent = '動物×迷因大亂鬥';
      subtitleEl.textContent = urlRoom
        ? `偵測到邀請房間 ${urlRoom}，點開始自動加入並展開對戰！`
        : '開房傳連結給朋友，或單人跟 AI 展開 3 分鐘屋頂大亂鬥！';
      primaryBtn.textContent = urlRoom ? `加入房間 ${urlRoom} 開打` : '開始屋頂大亂鬥';
    }
  };

  const resumeGame = () => {
    audio.unlock();
    if (phase === 'result') {
      if (net.isOnline()) net.sendRematch();
      startNewRound();
      return;
    }
    if (!matchStarted) {
      if (urlRoom && !net.isOnline()) {
        void net.join(urlRoom, { n: nickname, c: selectedCharId, w: weaponSystem.currentWeaponIdx });
      }
      startNewRound();
      return;
    }
    setPhase('playing');
    if (!controller.isTouchMode()) {
      controller.requestDesktopPointerLock();
    }
  };

  primaryBtn.addEventListener('click', resumeGame);

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Tab' && phase === 'playing') {
      e.preventDefault();
      showScoreboard = true;
    } else if (e.code === 'Escape' && phase === 'playing' && !controller.isPointerLocked()) {
      setPhase('paused');
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Tab') showScoreboard = false;
  });

  match.ensureEntry(getLocalId(), nickname, selectedCharId, false);
  respawnPlayerAt();
  setPhase('title');

  // Auto-join if invited via ?room=ABCDEF
  if (urlRoom) {
    void net.join(urlRoom, { n: nickname, c: selectedCharId, w: weaponSystem.currentWeaponIdx });
  }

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
      roomId: net.roomId,
      netStatus: net.status,
      peerCount: net.getPeerCount(),
      isHost: net.isHost,
      timeLeft: Math.round(match.timeLeft),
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

    remotes.update(dt);

    if (phase === 'playing') {
      const localId = getLocalId();
      if (slowTimer > 0) slowTimer = Math.max(0, slowTimer - dt);
      if (plungerTimer > 0) plungerTimer = Math.max(0, plungerTimer - dt);
      if (jitterTimer > 0) jitterTimer = Math.max(0, jitterTimer - dt);

      // Authoritative 3-minute round countdown & 1Hz Host sync
      if (isAuthoritativeHost()) {
        const ended = match.tick(dt);
        if (ended) {
          if (net.isOnline()) {
            net.sendMatch({
              ph: 'result',
              tl: 0,
              sc: match.toSyncPayload(),
              bots: bots.exportBotStates(),
            });
          }
          showResultScreen();
        } else if (net.isOnline()) {
          hostSyncTimer += dt;
          if (hostSyncTimer >= 0.25) {
            hostSyncTimer = 0;
            net.sendMatch({
              ph: match.phase,
              tl: match.timeLeft,
              sc: match.toSyncPayload(),
              bots: bots.exportBotStates(),
            });
          }
        }
      }

      const allTargets = getAllCombatTargets();
      const playerTarget = allTargets[0];

      if (respawnTimer > 0) {
        respawnTimer -= dt;
        weaponSystem.setViewModelVisible(false);
        if (respawnTimer <= 0) {
          respawnTimer = 0;
          const enemyPositions = [
            ...bots.bots.filter((b) => b.alive).map((b) => b.body.pos.clone()),
            ...Array.from(remotes.peers.values()).filter((p) => p.alive).map((p) => p.renderPos.clone()),
          ];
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
          match.recordKill(null, localId);
          hud.pushKillFeed(`${nickname} 不小心飛出屋頂了`);
          if (net.isOnline()) {
            net.sendKill({
              v: localId,
              vn: nickname,
              a: '',
              an: '',
              w: weaponSystem.currentWeaponIdx,
              fall: true,
            });
          }
        });

        if (controller.isTouchMode()) {
          controller.lookSpeedScale = weaponSystem.isAimingNearTarget(allTargets, localId) ? 0.68 : 1.0;
        } else {
          controller.lookSpeedScale = 1.0;
        }

        if (isFiring) {
          weaponSystem.tryPlayerFire(localId, nickname, allTargets, controller.isTouchMode());
        }

        controller.syncCamera(playerBody, dt, moveInput.sprinting);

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
      const animCode: AnimCode = !playerBody.grounded ? 2 : pSpeed > 1.0 ? 1 : 0;
      net.sendStateThrottled(now, {
        p: [Number(playerBody.pos.x.toFixed(2)), Number(playerBody.pos.y.toFixed(2)), Number(playerBody.pos.z.toFixed(2))],
        r: [Number(controller.yaw.toFixed(3)), Number(controller.pitch.toFixed(3))],
        w: weaponSystem.currentWeaponIdx,
        a: animCode,
        hp: Math.round(playerHp),
        al: respawnTimer <= 0,
      });

      weaponSystem.update(dt, pSpeed, allTargets, controller.isTouchMode());
      if (isAuthoritativeHost()) {
        bots.update(dt, playerTarget, weaponSystem, (bot) => {
          const attacker = bot.lastAttackerId || null;
          match.recordKill(attacker, bot.id);
          if (bot.lastAttackerId === localId) {
            kills += 1;
            audio.playKillChime();
            hud.pushKillFeed(`${nickname} 把 ${bot.name} 轟下屋頂了！`);
          } else {
            hud.pushKillFeed(`${bot.name} 飛出屋頂墜樓了`);
          }
          if (net.isOnline()) {
            net.sendKill({
              v: bot.id,
              vn: bot.name,
              a: bot.lastAttackerId,
              an: bot.lastAttackerName,
              w: 0,
              fall: true,
            });
          }
        });
      }

      hud.update(dt, {
        hp: playerHp,
        maxHp: playerMaxHp,
        kills,
        deaths,
        timeLeftSec: match.timeLeft,
        roomLabel: net.isOnline() ? `房 ${net.roomId} · ${net.getPeerCount() + 1}人` : '',
        leaderboard: match.getSortedLeaderboard(),
        localId,
        showScoreboard,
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
        timeLeftSec: match.timeLeft,
        roomLabel: '',
        leaderboard: [],
        localId: getLocalId(),
        showScoreboard: false,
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
        timeLeftSec: match.timeLeft,
        roomLabel: '',
        leaderboard: [],
        localId: getLocalId(),
        showScoreboard: false,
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
        `Room: ${net.roomId || 'SOLO'} (${net.getPeerCount() + 1}P) | Host: ${net.isHost}`,
        `Bots: ${bots.bots.filter((b) => b.alive).length}/${bots.bots.length} | Wep: ${weaponSystem.getCurrentWeapon().shortName}`,
      ].join('<br>');
    }
  };

  rafId = requestAnimationFrame(tick);

  window.addEventListener('beforeunload', () => {
    cancelAnimationFrame(rafId);
    void net.leave();
    remotes.dispose();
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
