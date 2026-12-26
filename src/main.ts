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
import {
  createDefaultSlots,
  cycleCharacterId,
  getTeamLabel,
  type GameMode,
  type LobbySlot,
  type TeamId,
} from './game/TeamConfig';
import { CombatTarget, HitEvent, WeaponSystem } from './game/WeaponFactory';
import {
  generateRoomCode,
  NetworkManager,
  sanitizeRoomCode,
  type AnimCode,
  type HelloPacket,
  type SlotSync,
} from './net/NetworkManager';
import { getWeaponIcon, HudUI } from './ui/HudUI';
import { TouchControlsUI } from './ui/TouchControlsUI';
import * as THREE from 'three';

type GamePhase = 'title' | 'countdown' | 'playing' | 'paused' | 'result';

declare global {
  interface Window {
    __GAME_DEBUG__?: () => {
      phase: GamePhase;
      roomPhase: string;
      gameMode: GameMode;
      localTeam: TeamId;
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
      countdownLeft: number;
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
  return `玩家${Math.floor(10 + Math.random() * 89)}`;
}

function makeEventId(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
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
  let gameMode: GameMode = 'team';
  let selectedCharId: CharacterId = 'sheep';
  let nickname = loadSavedNickname();
  let slots: LobbySlot[] = createDefaultSlots(LOCAL_FALLBACK_ID, nickname, selectedCharId);
  let readyPeers = new Set<string>();
  const knownPeerNames = new Map<string, string>();
  let localReady = false;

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
  let hostSyncTimer = 0;
  let lastCountdownBeep = -1;
  let lastLobbySig = '';
  let lastActionSig = '';

  const getLocalId = (): string => net.selfPeerId || LOCAL_FALLBACK_ID;
  const isAuthoritativeHost = (): boolean => !net.isOnline() || net.isHost;

  const getLocalHello = (): HelloPacket => ({
    n: nickname,
    c: selectedCharId,
    w: weaponSystem.currentWeaponIdx,
    hp: net.hostPriority,
    rdy: localReady,
  });

  const getSlotForPlayer = (playerId: string): LobbySlot | undefined =>
    slots.find((s) => s.kind === 'player' && s.ownerId === playerId);

  const getPlayerTeam = (playerId: string): TeamId => {
    if (gameMode === 'ffa') return 'none';
    const slot = getSlotForPlayer(playerId);
    return slot ? slot.team : 'red';
  };

  const getLocalTeam = (): TeamId => getPlayerTeam(getLocalId());

  const getSpawnForTeam = (team: TeamId): THREE.Vector3 => {
    const redSpawns = [arena.spawnPoints[0], arena.spawnPoints[2], arena.spawnPoints[4]];
    const blueSpawns = [arena.spawnPoints[1], arena.spawnPoints[3], arena.spawnPoints[5]];
    const pool = team === 'red' ? redSpawns : team === 'blue' ? blueSpawns : arena.spawnPoints;
    const localSlot = getSlotForPlayer(getLocalId());
    const idx = localSlot ? localSlot.index % pool.length : 0;
    return pool[idx].clone();
  };

  const exportSlotsSync = (): SlotSync[] =>
    slots.map((s) => ({ i: s.index, t: s.team, k: s.kind, o: s.ownerId, n: s.ownerName, c: s.charId }));

  const computeLobbySig = (incoming: SlotSync[], gm: GameMode, rdy: Set<string>): string => {
    const rdySorted = Array.from(rdy).sort().join(',');
    const slotSig = incoming.map((s) => `${s.i}:${s.t}:${s.k}:${s.o ?? ''}:${s.n}:${s.c}`).join('|');
    return `${gm}#${net.currentHostId}#${rdySorted}#${slotSig}`;
  };

  const applySlotsSync = (incoming: SlotSync[], gm: GameMode, rdy: Set<string>): boolean => {
    if (!Array.isArray(incoming) || incoming.length !== 6) return false;
    const sig = computeLobbySig(incoming, gm, rdy);
    if (sig === lastLobbySig) return false;
    lastLobbySig = sig;
    slots = incoming.map((s) => ({
      index: s.i,
      team: s.t,
      kind: s.k,
      ownerId: s.o,
      ownerName: s.n,
      charId: s.c,
    }));
    remotes.peers.forEach((_, peerId) => remotes.setTeam(peerId, getPlayerTeam(peerId)));
    // Never destroy/rebuild the lobby DOM while the player is actively playing!
    if (phase !== 'playing' && phase !== 'countdown') {
      renderSlotsUI();
    }
    return true;
  };

  const broadcastHostSnapshot = (): void => {
    if (!net.isOnline() || !isAuthoritativeHost()) return;
    net.sendMatch({
      ph: match.phase,
      gm: gameMode,
      tl: match.timeLeft,
      cd: match.countdownLeft,
      hid: net.selfPeerId,
      rdy: Array.from(readyPeers),
      sc: match.toSyncPayload(),
      bots: bots.exportBotStates(),
      sl: exportSlotsSync(),
    });
  };

  const assignPlayerToSlot = (playerId: string, name: string, charId: CharacterId, preferredSlot?: number): void => {
    const current = getSlotForPlayer(playerId);
    if (preferredSlot !== undefined) {
      const target = slots[preferredSlot];
      if (target && target.index !== current?.index && (target.kind === 'open' || (target.kind === 'ai' && !current))) {
        if (current) {
          current.kind = 'open';
          current.ownerId = null;
          current.ownerName = '';
        }
        target.kind = 'player';
        target.ownerId = playerId;
        target.ownerName = name;
        target.charId = charId;
        return;
      }
    }
    if (current) {
      current.ownerName = name;
      current.charId = charId;
      return;
    }
    const openRed = slots.filter((s) => s.team === 'red' && s.kind === 'open');
    const openBlue = slots.filter((s) => s.team === 'blue' && s.kind === 'open');
    const redPlayers = slots.filter((s) => s.team === 'red' && s.kind === 'player').length;
    const bluePlayers = slots.filter((s) => s.team === 'blue' && s.kind === 'player').length;
    const pick =
      bluePlayers < redPlayers
        ? openBlue[0] ?? openRed[0] ?? slots.find((s) => s.team === 'blue' && s.kind === 'ai') ?? slots.find((s) => s.kind === 'ai')
        : openRed[0] ?? openBlue[0] ?? slots.find((s) => s.team === 'red' && s.kind === 'ai') ?? slots.find((s) => s.kind === 'ai');
    if (pick) {
      pick.kind = 'player';
      pick.ownerId = playerId;
      pick.ownerName = name;
      pick.charId = charId;
    }
  };

  // --- Top HUD & Debug Panel ---
  const hudTop = document.createElement('div');
  hudTop.className = 'hud-top';
  const badge = document.createElement('div');
  badge.className = 'badge-pill';
  badge.textContent = '屋頂大亂鬥｜夕陽祭典 3v3';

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
    else if (phase === 'paused') setPhase('playing');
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
    toastTimer = window.setTimeout(() => toast.classList.remove('visible'), 1900);
  };

  // --- 10-Second Synchronized Countdown Overlay ---
  const countdownOverlay = document.createElement('div');
  countdownOverlay.className = 'countdown-overlay hidden';
  const cdTitle = document.createElement('div');
  cdTitle.className = 'countdown-title';
  cdTitle.textContent = '即將開戰！準備就位';
  const cdNumber = document.createElement('div');
  cdNumber.className = 'countdown-number';
  cdNumber.textContent = '10';
  const cdSub = document.createElement('div');
  cdSub.className = 'countdown-sub';
  const cdCancelBtn = document.createElement('button');
  cdCancelBtn.type = 'button';
  cdCancelBtn.className = 'secondary-btn';
  cdCancelBtn.textContent = '取消開戰（退回大廳）';
  cdCancelBtn.addEventListener('click', () => {
    if (!isAuthoritativeHost()) return;
    match.cancelCountdown();
    setPhase('title');
    broadcastHostSnapshot();
  });
  countdownOverlay.append(cdTitle, cdNumber, cdSub, cdCancelBtn);

  // --- Combat & Weapon System ---
  const hud = new HudUI(uiRoot, (idx) => {
    audio.unlock();
    weaponSystem.selectWeapon(idx);
  });

  const emitStructuredKill = (
    attackerId: string,
    attackerName: string,
    attackerTeam: TeamId,
    victimId: string,
    victimName: string,
    victimTeam: TeamId,
    weaponIdx: number,
    fall: boolean,
    eventId?: string
  ) => {
    const localId = getLocalId();
    const w = WEAPONS[weaponIdx] ?? WEAPONS[0];
    const eid = eventId ?? makeEventId();
    if (!match.recordKill(fall ? null : attackerId, victimId, eid)) return;

    const isSelf = attackerId === localId || victimId === localId;
    hud.pushKillEvent({
      attackerName: fall ? '' : attackerName,
      attackerTeam: fall ? 'none' : attackerTeam,
      victimName,
      victimTeam,
      weaponShort: w.shortName,
      weaponIcon: getWeaponIcon(w.id),
      isLocalInvolved: isSelf,
      fall,
    });
    if (!fall && attackerId === localId && victimId !== localId) {
      kills += 1;
      hud.triggerHitMarker(true);
      audio.playKillChime();
      hud.showKillCaption(formatKillFeed('你', victimName, w));
    } else if (!fall && victimId === localId) {
      hud.showKillCaption(formatKillFeed(attackerName, '你', w));
    }

    if (!eventId && net.isOnline()) {
      net.sendKill({
        eid,
        v: victimId,
        vn: victimName,
        vt: victimTeam,
        a: attackerId,
        an: attackerName,
        at: attackerTeam,
        w: weaponIdx,
        fall,
      });
    }
  };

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
    if (knockback.lengthSq() > 0.01) arena.physics.applyKnockback(playerBody, knockback);
    if (statusEffect === 'slow_staple') slowTimer = Math.max(slowTimer, statusDurationMs / 1000);
    else if (statusEffect === 'plunger_blind') {
      plungerTimer = Math.max(plungerTimer, statusDurationMs / 1000);
      audio.playPlungerPop(0.95);
    } else if (statusEffect === 'coffee_jitter') jitterTimer = Math.max(jitterTimer, statusDurationMs / 1000);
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
      const attackerTeam =
        attackerId.startsWith('bot_')
          ? bots.bots.find((b) => b.id === attackerId)?.team ?? 'none'
          : getPlayerTeam(attackerId);
      emitStructuredKill(attackerId, attackerName, attackerTeam, getLocalId(), nickname, getLocalTeam(), weaponIdx, false);
    }
  };

  const handleHit = (hit: HitEvent) => {
    const localId = getLocalId();
    const weaponIdx = Math.max(0, WEAPONS.findIndex((w) => w.id === hit.weapon.id));

    if (hit.targetId === localId) {
      applyLocalDamage(hit.damage, hit.knockback, hit.statusEffect, hit.statusDurationMs, hit.attackerId, hit.attackerName, weaponIdx);
      return;
    }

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

    const res = bots.applyHit(hit.targetId, hit.damage, hit.knockback, hit.statusEffect, hit.statusDurationMs, hit.attackerId, hit.attackerName);
    if (hit.attackerId === localId && hit.damage > 0 && res.bot && !res.killed) {
      hud.triggerHitMarker(false);
      audio.playHitMarker();
    }
    if (res.killed && res.bot) {
      const attackerTeam =
        hit.attackerId === localId
          ? getLocalTeam()
          : hit.attackerId.startsWith('bot_')
          ? bots.bots.find((b) => b.id === hit.attackerId)?.team ?? 'none'
          : getPlayerTeam(hit.attackerId);
      const aName = hit.attackerId === localId ? nickname : hit.attackerName;
      emitStructuredKill(hit.attackerId, aName, attackerTeam, res.bot.id, res.bot.name, res.bot.team, weaponIdx, false);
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

  // --- Start / Room Lobby / Pause / Result Overlay ---
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  const card = document.createElement('div');
  card.className = 'panel-card';

  const titleEl = document.createElement('h1');
  titleEl.textContent = '動物×迷因大亂鬥';
  const subtitleEl = document.createElement('p');
  subtitleEl.className = 'subtitle';

  const primaryBtn = document.createElement('button');
  primaryBtn.type = 'button';
  primaryBtn.className = 'primary-btn';

  const resultBoard = document.createElement('div');
  resultBoard.className = 'result-board hidden';
  const settingsGrid = document.createElement('div');
  settingsGrid.className = 'settings-grid';

  // Multiplayer Room & Nickname Panel
  const netBox = document.createElement('div');
  netBox.className = 'net-box';
  const nickRow = document.createElement('div');
  nickRow.className = 'net-row';
  const nickLabel = document.createElement('span');
  nickLabel.style.cssText = 'font-size:12px;font-weight:800;color:#475569;white-space:nowrap;align-self:center;';
  nickLabel.textContent = '暱稱';
  const nickInput = document.createElement('input');
  nickInput.type = 'text';
  nickInput.maxLength = 12;
  nickInput.className = 'net-input';
  nickInput.placeholder = '輸入你的暱稱（最多12字）';
  nickInput.value = nickname;
  const renameBtn = document.createElement('button');
  renameBtn.type = 'button';
  renameBtn.className = 'net-btn alt';
  renameBtn.textContent = '改名';

  const commitNickname = (showFeedback = false): void => {
    const cleaned = nickInput.value.trim().slice(0, 12);
    if (!cleaned) {
      nickInput.value = nickname;
      if (showFeedback) showToast('暱稱不能空白喔');
      return;
    }
    const changed = cleaned !== nickname;
    nickname = cleaned;
    nickInput.value = nickname;
    try { window.localStorage.setItem('amf_nickname', nickname); } catch {}
    const mySlot = getSlotForPlayer(getLocalId());
    if (mySlot) mySlot.ownerName = nickname;
    match.ensureEntry(getLocalId(), nickname, selectedCharId, false, getLocalTeam());
    if (changed || showFeedback) {
      net.sendHello(getLocalHello());
      renderSlotsUI();
      broadcastHostSnapshot();
      if (showFeedback) showToast(`已改名為「${nickname}」`);
    }
  };

  renameBtn.addEventListener('click', () => {
    audio.unlock();
    commitNickname(true);
  });
  nickInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitNickname(true);
      nickInput.blur();
    }
  });
  nickInput.addEventListener('change', () => commitNickname(true));
  nickRow.append(nickLabel, nickInput, renameBtn);

  const roomRow = document.createElement('div');
  roomRow.className = 'net-row';
  const roomInput = document.createElement('input');
  roomInput.type = 'text';
  roomInput.maxLength = 10;
  roomInput.className = 'net-input';
  roomInput.placeholder = '輸入房號（留空隨機開房）';
  const urlRoom = NetworkManager.getRoomFromUrl();
  if (urlRoom) roomInput.value = urlRoom;

  const createRoomBtn = document.createElement('button');
  createRoomBtn.type = 'button';
  createRoomBtn.className = 'net-btn';
  createRoomBtn.textContent = '開新房';
  const joinRoomBtn = document.createElement('button');
  joinRoomBtn.type = 'button';
  joinRoomBtn.className = 'net-btn alt';
  joinRoomBtn.textContent = '加入房間';
  roomRow.append(roomInput, createRoomBtn, joinRoomBtn);

  const onlineActions = document.createElement('div');
  onlineActions.className = 'net-row hidden';
  const copyLinkBtn = document.createElement('button');
  copyLinkBtn.type = 'button';
  copyLinkBtn.className = 'net-btn';
  copyLinkBtn.style.flex = '1';
  copyLinkBtn.textContent = '複製連結給朋友';
  const leaveRoomBtn = document.createElement('button');
  leaveRoomBtn.type = 'button';
  leaveRoomBtn.className = 'net-btn danger';
  leaveRoomBtn.textContent = '離開';
  onlineActions.append(copyLinkBtn, leaveRoomBtn);

  const netStatusEl = document.createElement('div');
  netStatusEl.className = 'net-status';
  netStatusEl.innerHTML = `<span><i class="dot"></i>目前：單機模式</span><span>可隨時開房連線</span>`;
  netBox.append(nickRow, roomRow, onlineActions, netStatusEl);

  // Mode Toggle (2-Team 3v3 vs FFA)
  const gmRow = document.createElement('div');
  gmRow.className = 'setting-row';
  const gmLabel = document.createElement('span');
  gmLabel.textContent = '對戰模式';
  const gmSeg = document.createElement('div');
  gmSeg.className = 'segmented';
  gmSeg.style.gridTemplateColumns = 'repeat(2, 1fr)';
  const gmTeamBtn = document.createElement('button');
  gmTeamBtn.type = 'button';
  gmTeamBtn.textContent = '紅藍對抗（上限 3v3）';
  const gmFfaBtn = document.createElement('button');
  gmFfaBtn.type = 'button';
  gmFfaBtn.textContent = '自由大亂鬥';
  gmSeg.append(gmTeamBtn, gmFfaBtn);
  gmRow.append(gmLabel, gmSeg);

  const applyGameMode = (mode: GameMode) => {
    gameMode = mode;
    gmTeamBtn.classList.toggle('active', mode === 'team');
    gmFfaBtn.classList.toggle('active', mode === 'ffa');
    match.ensureEntry(getLocalId(), nickname, selectedCharId, false, getLocalTeam());
    remotes.peers.forEach((_, pid) => remotes.setTeam(pid, getPlayerTeam(pid)));
    if (match.phase === 'playing' && isAuthoritativeHost()) syncBotsWithScoreboard();
    renderSlotsUI();
    syncPrimaryActionButton();
    broadcastHostSnapshot();
  };
  gmTeamBtn.addEventListener('click', () => {
    if (isAuthoritativeHost()) applyGameMode('team');
    else showToast('只有房主可切換對戰模式');
  });
  gmFfaBtn.addEventListener('click', () => {
    if (isAuthoritativeHost()) applyGameMode('ffa');
    else showToast('只有房主可切換對戰模式');
  });

  // 2-Team 6-Slot Configurable Roster UI
  const slotSection = document.createElement('div');
  slotSection.className = 'setting-row';
  const slotHeaderRow = document.createElement('div');
  slotHeaderRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';
  const slotHeaderText = document.createElement('div');
  slotHeaderText.style.cssText = 'display:flex;flex-direction:column;gap:2px;';
  const slotHeader = document.createElement('span');
  slotHeader.style.cssText = 'font-weight:900;font-size:13px;color:#1e293b;';
  slotHeader.textContent = '分隊配置（每隊最多 3 人）';
  const slotSubHint = document.createElement('small');
  slotSubHint.style.cssText = 'font-size:11px;color:#64748b;font-weight:600;';
  slotSubHint.textContent = '點空位可換隊 · 房主點 AI 名稱可換角色';
  slotHeaderText.append(slotHeader, slotSubHint);

  const balanceBtn = document.createElement('button');
  balanceBtn.type = 'button';
  balanceBtn.className = 'net-btn alt';
  balanceBtn.style.cssText = 'padding:5px 10px;font-size:12px;white-space:nowrap;';
  balanceBtn.textContent = '平均分隊';
  balanceBtn.title = '自動將房內真人玩家與 AI 平均分配到紅隊和藍隊';
  slotHeaderRow.append(slotHeaderText, balanceBtn);

  const teamColumns = document.createElement('div');
  teamColumns.className = 'team-columns';
  slotSection.append(slotHeaderRow, teamColumns);

  const syncBotsWithScoreboard = () => {
    match.clearBots();
    bots.spawnFromSlots(slots, gameMode, arena.spawnPoints);
    bots.bots.forEach((b) => match.ensureEntry(b.id, b.name, b.charId, true, b.team));
  };

  const handleHostSlotRequest = (
    actorId: string,
    req: { req: 'move' | 'toggle_ai' | 'cycle_bot' | 'mode' | 'ready' | 'balance'; slot?: number; mode?: GameMode; rdy?: boolean }
  ) => {
    if (req.req === 'mode' && req.mode) {
      applyGameMode(req.mode);
      return;
    }
    if (req.req === 'ready') {
      if (req.rdy) readyPeers.add(actorId);
      else readyPeers.delete(actorId);
      renderSlotsUI();
      broadcastHostSnapshot();
      return;
    }
    if (req.req === 'balance') {
      const humans = slots.filter((s) => s.kind === 'player');
      const existingAis = slots.filter((s) => s.kind === 'ai').map((s) => s.charId);
      slots.forEach((s) => {
        s.kind = 'open';
        s.ownerId = null;
        s.ownerName = '';
      });
      // Alternate humans across Red (0,1,2) and Blue (3,4,5), then keep existing AIs balanced too!
      const orderedOrder = [0, 3, 1, 4, 2, 5];
      let cursor = 0;
      humans.forEach((h) => {
        const idx = orderedOrder[cursor++];
        if (idx !== undefined && slots[idx]) {
          slots[idx].kind = 'player';
          slots[idx].ownerId = h.ownerId;
          slots[idx].ownerName = h.ownerName;
          slots[idx].charId = h.charId;
        }
      });
      existingAis.forEach((charId) => {
        const idx = orderedOrder[cursor++];
        if (idx !== undefined && slots[idx]) {
          slots[idx].kind = 'ai';
          slots[idx].charId = charId;
        }
      });
      match.ensureEntry(getLocalId(), nickname, selectedCharId, false, getLocalTeam());
      remotes.peers.forEach((_, pid) => remotes.setTeam(pid, getPlayerTeam(pid)));
      if (match.phase === 'playing') syncBotsWithScoreboard();
      renderSlotsUI();
      broadcastHostSnapshot();
      return;
    }

    const idx = req.slot;
    if (idx === undefined || !slots[idx]) return;
    const target = slots[idx];

    if (req.req === 'move') {
      const current = getSlotForPlayer(actorId);
      if (target.kind === 'open' && current) {
        const savedName = current.ownerName;
        const savedChar = current.charId;
        current.kind = 'open';
        current.ownerId = null;
        current.ownerName = '';
        target.kind = 'player';
        target.ownerId = actorId;
        target.ownerName = savedName;
        target.charId = savedChar;
      }
    } else if (req.req === 'toggle_ai') {
      if (target.kind === 'ai') target.kind = 'open';
      else if (target.kind === 'open') target.kind = 'ai';
    } else if (req.req === 'cycle_bot' && target.kind === 'ai') {
      target.charId = cycleCharacterId(target.charId);
    }

    match.ensureEntry(getLocalId(), nickname, selectedCharId, false, getLocalTeam());
    remotes.peers.forEach((_, pid) => remotes.setTeam(pid, getPlayerTeam(pid)));
    if (match.phase === 'playing') syncBotsWithScoreboard();
    renderSlotsUI();
    broadcastHostSnapshot();
  };

  balanceBtn.addEventListener('click', () => {
    if (!isAuthoritativeHost()) {
      showToast('只有房主可以平均分隊');
      return;
    }
    handleHostSlotRequest(getLocalId(), { req: 'balance' });
    showToast('已平均分配紅藍兩隊！');
  });

  const renderSlotsUI = () => {
    gmTeamBtn.classList.toggle('active', gameMode === 'team');
    gmFfaBtn.classList.toggle('active', gameMode === 'ffa');
    const isHost = isAuthoritativeHost();
    balanceBtn.classList.toggle('hidden', !isHost || gameMode !== 'team');
    const localId = getLocalId();
    teamColumns.innerHTML = '';

    (['red', 'blue'] as const).forEach((team) => {
      const col = document.createElement('div');
      col.className = `team-col ${team}`;
      const title = document.createElement('div');
      title.className = 'team-col-title';
      title.textContent = gameMode === 'team' ? (team === 'red' ? '🔴 紅隊' : '🔵 藍隊') : team === 'red' ? '槽位 A（1-3）' : '槽位 B（4-6）';
      col.appendChild(title);

      slots
        .filter((s) => s.team === team)
        .forEach((slot) => {
          const item = document.createElement('div');
          const isMe = slot.kind === 'player' && slot.ownerId === localId;
          item.className = `slot-item ${isMe ? 'me' : ''}`;

          const mainBtn = document.createElement('button');
          mainBtn.type = 'button';
          mainBtn.className = 'slot-main-btn';

          if (slot.kind === 'player') {
            const ch = getCharacterById(slot.charId);
            const isSlotHost = slot.ownerId === (net.currentHostId || localId);
            mainBtn.textContent = `${ch.badgeEmoji} ${isSlotHost ? '👑' : ''}${slot.ownerName || '玩家'}${isMe ? '(你)' : ''}`;
            mainBtn.disabled = true;
            item.appendChild(mainBtn);
            if (net.isOnline() && !isSlotHost) {
              const rBadge = document.createElement('span');
              const isRdy = slot.ownerId ? readyPeers.has(slot.ownerId) : false;
              rBadge.className = `ready-badge ${isRdy ? '' : 'wait'}`;
              rBadge.textContent = isRdy ? '就緒' : '等待';
              item.appendChild(rBadge);
            }
          } else if (slot.kind === 'ai') {
            const ch = getCharacterById(slot.charId);
            mainBtn.textContent = `${ch.badgeEmoji} AI·${ch.name}`;
            mainBtn.title = isHost ? '點擊切換此 AI 角色' : '只有房主可換 AI 角色';
            mainBtn.addEventListener('click', () => {
              if (isHost) handleHostSlotRequest(localId, { req: 'cycle_bot', slot: slot.index });
              else showToast('只有房主可更換 AI 角色');
            });
            item.appendChild(mainBtn);
            if (isHost) {
              const kickBtn = document.createElement('button');
              kickBtn.type = 'button';
              kickBtn.className = 'slot-mini-btn kick';
              kickBtn.textContent = '× 移除';
              kickBtn.title = '移除這個 AI（改為空位）';
              kickBtn.addEventListener('click', () => handleHostSlotRequest(localId, { req: 'toggle_ai', slot: slot.index }));
              item.appendChild(kickBtn);
            }
          } else {
            mainBtn.textContent = '＋ 加入這隊';
            mainBtn.addEventListener('click', () => {
              if (isHost) handleHostSlotRequest(localId, { req: 'move', slot: slot.index });
              else net.sendSlotRequest({ req: 'move', slot: slot.index });
            });
            item.appendChild(mainBtn);
            if (isHost) {
              const addAiBtn = document.createElement('button');
              addAiBtn.type = 'button';
              addAiBtn.className = 'slot-mini-btn open';
              addAiBtn.textContent = '+AI';
              addAiBtn.title = '把此空位設為 AI';
              addAiBtn.addEventListener('click', () => handleHostSlotRequest(localId, { req: 'toggle_ai', slot: slot.index }));
              item.appendChild(addAiBtn);
            }
          }
          col.appendChild(item);
        });
      teamColumns.appendChild(col);
    });
  };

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
      const mySlot = getSlotForPlayer(getLocalId());
      if (mySlot) mySlot.charId = c.id;
      match.ensureEntry(getLocalId(), nickname, selectedCharId, false, getLocalTeam());
      net.sendHello(getLocalHello());
      syncCharButtons();
      renderSlotsUI();
      broadcastHostSnapshot();
    });
    charButtons.set(c.id, btn);
    charGrid.appendChild(btn);
  });
  const syncCharButtons = () => {
    const cfg = getCharacterById(selectedCharId);
    charLabel.textContent = `你的角色：${cfg.name}（${cfg.tagline}）`;
    charButtons.forEach((btn, id) => btn.classList.toggle('active', id === selectedCharId));
  };
  syncCharButtons();
  charRow.append(charLabel, charGrid);

  // Sensitivity / Volume / Mode / Reset
  const sensRow = document.createElement('label');
  sensRow.className = 'setting-row';
  const sensLabel = document.createElement('span');
  sensLabel.textContent = '視角靈敏度：1.0×';
  const sensInput = document.createElement('input');
  sensInput.type = 'range'; sensInput.min = '0.4'; sensInput.max = '2.4'; sensInput.step = '0.1'; sensInput.value = '1.0';
  sensRow.append(sensLabel, sensInput);

  const volRow = document.createElement('label');
  volRow.className = 'setting-row';
  const volLabel = document.createElement('span');
  volLabel.textContent = '音效音量：70%';
  const volInput = document.createElement('input');
  volInput.type = 'range'; volInput.min = '0'; volInput.max = '1'; volInput.step = '0.05'; volInput.value = '0.7';
  volRow.append(volLabel, volInput);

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
  resetBtn.textContent = '回到隊伍出生點';

  settingsGrid.append(netBox, gmRow, slotSection, charRow, sensRow, volRow, modeRow, resetBtn);

  const keycaps = document.createElement('div');
  keycaps.className = 'keycap-list';
  keycaps.innerHTML = '<span>左鍵 開火</span><span>1-5 切槍</span><span>R 換彈</span><span>Tab 戰績</span><span>Space 跳躍</span>';

  card.append(titleEl, subtitleEl, primaryBtn, resultBoard, settingsGrid, keycaps);
  overlay.appendChild(card);
  uiRoot.append(hudTop, debugPanel, controlsHint, toast, countdownOverlay, overlay);

  const syncPrimaryActionButton = () => {
    primaryBtn.disabled = false;
    if (phase === 'result') {
      primaryBtn.textContent = isAuthoritativeHost() ? '回到房間大廳' : '等待房主重開…';
      return;
    }
    if (phase === 'paused') {
      primaryBtn.textContent = '繼續對戰';
      return;
    }
    if (net.status === 'connecting') {
      titleEl.textContent = net.isHost ? `正在建立房間 ${net.roomId}…` : `正在加入房間 ${net.roomId}…`;
      subtitleEl.textContent = '連線完成後會直接進入房間大廳，請稍候幾秒…';
      primaryBtn.textContent = '連線中…';
      primaryBtn.disabled = true;
      return;
    }
    if (!net.isOnline()) {
      titleEl.textContent = '動物×迷因大亂鬥';
      subtitleEl.textContent = urlRoom
        ? `偵測到邀請房間 ${urlRoom}，正在連線進大廳等待房主…`
        : '紅藍兩小組（上限 3v3），可自由加/踢 AI、換角色或開房對戰！';
      primaryBtn.textContent = '開始屋頂大亂鬥（單人）';
      return;
    }
    if (isAuthoritativeHost()) {
      titleEl.textContent = `👑 房間 ${net.roomId}（你是房主）`;
      subtitleEl.textContent = '確認分隊與 AI 配置後，按開始全體倒數 10 秒開戰！';
      primaryBtn.textContent = '開始對戰（10 秒倒數）';
    } else {
      titleEl.textContent = `房間 ${net.roomId}（等待房主開戰）`;
      subtitleEl.textContent = '房主尚未開始對戰，你可以先選角色、點空位換隊，並按準備！';
      primaryBtn.textContent = localReady ? '✅ 已準備好（點此取消）' : '準備好了！';
    }
  };

  renderSlotsUI();

  const getAllCombatTargets = (): CombatTarget[] => {
    const playerTarget: CombatTarget = {
      id: getLocalId(),
      name: nickname,
      team: getLocalTeam(),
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
      createRoomBtn.disabled = status === 'connecting';
      joinRoomBtn.disabled = status === 'connecting';

      if (net.selfPeerId) {
        const oldSlot = getSlotForPlayer(LOCAL_FALLBACK_ID);
        if (oldSlot) {
          oldSlot.ownerId = net.selfPeerId;
          oldSlot.ownerName = nickname;
        }
        match.removeEntry(LOCAL_FALLBACK_ID);
      }

      if (status === 'offline') {
        netStatusEl.innerHTML = `<span><i class="dot"></i>目前：單機模式</span><span>可開房或輸入房號</span>`;
        remotes.clear();
        readyPeers.clear();
        knownPeerNames.clear();
        localReady = false;
        lastLobbySig = '';
        lastActionSig = '';
        slots = createDefaultSlots(LOCAL_FALLBACK_ID, nickname, selectedCharId);
        match.returnToLobby();
      } else if (status === 'connecting') {
        netStatusEl.innerHTML = `<span><i class="dot"></i>連線中 ${roomId}</span><span>${message ?? ''}</span>`;
      } else if (status === 'connected') {
        const role = isHost ? '👑房主' : '成員';
        netStatusEl.innerHTML = `<span><i class="dot"></i>房間 ${roomId} · ${role}</span><span>在線 ${peerCount + 1} 人</span>`;
      } else {
        netStatusEl.innerHTML = `<span><i class="dot"></i>連線失敗</span><span>${message ?? '請稍後重試'}</span>`;
      }
      match.ensureEntry(getLocalId(), nickname, selectedCharId, false, getLocalTeam());
      renderSlotsUI();
      syncPrimaryActionButton();
    },
    onPeerHello: (peerId, data) => {
      if (data.rdy) readyPeers.add(peerId);
      else readyPeers.delete(peerId);
      const prevName = knownPeerNames.get(peerId);
      knownPeerNames.set(peerId, data.n);

      if (isAuthoritativeHost() && net.selfPeerId) {
        assignPlayerToSlot(peerId, data.n, data.c);
        renderSlotsUI();
        broadcastHostSnapshot();
      }
      const tm = getPlayerTeam(peerId);
      remotes.upsertHello(peerId, data, tm);
      match.ensureEntry(peerId, data.n, data.c, false, tm);

      if (!prevName) showToast(`${data.n} 加入了房間！`);
      else if (prevName !== data.n) showToast(`${prevName} 改名為 ${data.n}`);
      syncPrimaryActionButton();
    },
    onPeerLeave: (peerId) => {
      const entity = remotes.peers.get(peerId);
      if (entity) showToast(`${entity.name} 離開了房間`);
      readyPeers.delete(peerId);
      knownPeerNames.delete(peerId);
      const slot = getSlotForPlayer(peerId);
      if (slot) {
        slot.kind = 'open';
        slot.ownerId = null;
        slot.ownerName = '';
      }
      remotes.remove(peerId);
      match.removeEntry(peerId);
      renderSlotsUI();
      syncPrimaryActionButton();
      broadcastHostSnapshot();
    },
    onPeerState: (peerId, data) => remotes.applyState(peerId, data),
    onPeerShoot: (peerId, data) => {
      const peer = remotes.peers.get(peerId);
      if (!peer) return;
      const w = WEAPONS[data.w] ?? WEAPONS[0];
      const origin = new THREE.Vector3(data.o[0], data.o[1], data.o[2]);
      const dir = new THREE.Vector3(data.d[0], data.d[1], data.d[2]).normalize();
      const dist = origin.distanceTo(playerBody.pos);
      weaponSystem.fireFromRay(peerId, peer.name, origin, dir, w, [], 1.0, Math.max(0.16, 1 - dist / 42) * 0.85, undefined, peer.team);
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
          emitStructuredKill(senderPeerId, data.an, getPlayerTeam(senderPeerId), res.bot.id, res.bot.name, res.bot.team, data.w, false);
          void w;
        }
      }
    },
    onPeerKill: (_senderPeerId, data) => {
      emitStructuredKill(data.a, data.an, data.at ?? 'none', data.v, data.vn, data.vt ?? 'none', data.w, data.fall, data.eid);
    },
    onSlotRequest: (senderPeerId, data) => {
      if (!isAuthoritativeHost()) return;
      handleHostSlotRequest(senderPeerId, data);
    },
    onMatchSync: (_senderPeerId, data) => {
      if (isAuthoritativeHost()) return;
      const nextMode = data.gm ?? 'team';
      const nextReady = new Set(data.rdy ?? []);
      gameMode = nextMode;
      match.timeLeft = data.tl;
      match.countdownLeft = data.cd;
      readyPeers = nextReady;

      const lobbyChanged = applySlotsSync(data.sl, nextMode, nextReady);
      match.applySyncPayload(data.sc, getLocalId());
      if (data.ph === 'playing') {
        bots.syncNetworkTargets(data.bots);
      }

      // Enforce room-wide phase sync so members NEVER enter the map before Host starts!
      let phaseChanged = false;
      if (data.ph === 'lobby' && (phase === 'countdown' || phase === 'playing' || phase === 'result')) {
        match.returnToLobby();
        bots.clear();
        setPhase('title');
        phaseChanged = true;
      } else if (data.ph === 'countdown' && phase !== 'countdown') {
        match.phase = 'countdown';
        respawnPlayerAt(getSpawnForTeam(getLocalTeam()));
        setPhase('countdown');
        phaseChanged = true;
      } else if (data.ph === 'playing' && phase !== 'playing' && phase !== 'paused') {
        match.phase = 'playing';
        respawnPlayerAt(getSpawnForTeam(getLocalTeam()));
        setPhase('playing');
        if (!controller.isTouchMode()) controller.requestDesktopPointerLock();
        phaseChanged = true;
      } else if (data.ph === 'result' && phase === 'playing') {
        showResultScreen();
        phaseChanged = true;
      }

      // Only touch title/button DOM when phase, host, room, or ready state actually changed!
      const actionSig = `${phase}#${net.status}#${net.roomId}#${isAuthoritativeHost()}#${localReady}`;
      if (phaseChanged || lobbyChanged || actionSig !== lastActionSig) {
        lastActionSig = actionSig;
        if (phase !== 'playing') syncPrimaryActionButton();
      }
    },
    onRematch: () => {
      match.returnToLobby();
      bots.clear();
      setPhase('title');
    },
  });

  createRoomBtn.addEventListener('click', () => {
    audio.unlock();
    commitNickname(false);
    const code = sanitizeRoomCode(roomInput.value) || generateRoomCode();
    roomInput.value = code;
    showToast(`正在建立房間 ${code}…`);
    void net.join(code, getLocalHello, true);
  });

  joinRoomBtn.addEventListener('click', () => {
    audio.unlock();
    commitNickname(false);
    const code = sanitizeRoomCode(roomInput.value);
    if (!code) {
      showToast('請先輸入房號，或點「開新房」');
      return;
    }
    showToast(`正在加入房間 ${code}…`);
    void net.join(code, getLocalHello, false);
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
    roomInput.value = '';
    bots.clear();
    setPhase('title');
    showToast('已離開房間，回到單機模式');
  });

  // --- Player Controller ---
  const controller = new PlayerController({
    canvas,
    camera: sceneManager.camera,
    touchUI,
    onPointerLockChange: (locked) => {
      if (!locked && phase === 'playing' && !controller.isTouchMode()) setPhase('paused');
    },
    onFireChange: (firing) => { audio.unlock(); isFiring = firing; },
    onReload: () => { audio.unlock(); weaponSystem.startReload(); },
    onWeaponSelect: (idx) => { audio.unlock(); weaponSystem.selectWeapon(idx); },
    onWeaponCycle: (delta) => { audio.unlock(); weaponSystem.cycleWeapon(delta); },
  });

  const syncModeButtons = () => {
    modeButtons.forEach((btn, mode) => btn.classList.toggle('active', controller.modeSetting === mode));
    controlsHint.classList.toggle('hidden', phase !== 'playing' || controller.isTouchMode());
  };
  modeOptions.forEach(({ mode, label }) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.addEventListener('click', () => { controller.setModeSetting(mode); syncModeButtons(); });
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

  const respawnPlayerAt = (spawnPos = getSpawnForTeam(getLocalTeam()), yaw = Math.atan2(-spawnPos.x, -spawnPos.z) + Math.PI) => {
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
  resetBtn.addEventListener('click', () => { respawnPlayerAt(); showToast('已重置到隊伍出生點'); });

  const renderResultBoard = () => {
    const lb = match.getSortedLeaderboard();
    const localId = getLocalId();
    const renderRows = (list: typeof lb) =>
      list
        .map((e, i) => {
          const ch = getCharacterById(e.charId);
          return `<div class="sb-row ${e.id === localId ? 'me' : ''}">
            <span class="sb-rank">#${i + 1}</span>
            <span class="sb-name">${ch.badgeEmoji} ${e.name}${e.isBot ? ' <small>[AI]</small>' : ''}</span>
            <span class="sb-kd">${e.kills} 殺 / ${e.deaths} 亡</span>
          </div>`;
        })
        .join('');

    if (gameMode === 'team') {
      const redKills = match.getTeamKills('red');
      const blueKills = match.getTeamKills('blue');
      titleEl.textContent = redKills > blueKills ? '🏆 紅隊獲勝！' : blueKills > redKills ? '🏆 藍隊獲勝！' : '🤝 雙方平手！';
      subtitleEl.textContent = `紅隊 ${redKills} 殺 vs 藍隊 ${blueKills} 殺`;
      resultBoard.innerHTML = `
        <div class="sb-team-head red">🔴 紅隊（${redKills} 殺）</div>${renderRows(lb.filter((e) => e.team === 'red'))}
        <div class="sb-team-head blue">🔵 藍隊（${blueKills} 殺）</div>${renderRows(lb.filter((e) => e.team === 'blue'))}
      `;
    } else {
      const winner = lb[0];
      titleEl.textContent = winner ? `🏆 冠軍：${winner.name}` : '對戰結束';
      subtitleEl.textContent = '3 分鐘屋頂大亂鬥結算排行榜';
      resultBoard.innerHTML = renderRows(lb);
    }
  };

  const showResultScreen = () => {
    phase = 'result';
    isFiring = false;
    coffeeRoll = 0;
    sceneManager.camera.rotation.z = 0;
    controller.setActive(false);
    controller.exitPointerLock();
    weaponSystem.setViewModelVisible(false);
    countdownOverlay.classList.add('hidden');
    renderResultBoard();
    resultBoard.classList.remove('hidden');
    settingsGrid.classList.add('hidden');
    keycaps.classList.add('hidden');
    syncPrimaryActionButton();
    overlay.classList.remove('hidden');
    controlsHint.classList.add('hidden');
  };

  const beginLiveMatch = () => {
    kills = 0;
    deaths = 0;
    respawnTimer = 0;
    match.startRound();
    match.ensureEntry(getLocalId(), nickname, selectedCharId, false, getLocalTeam());
    if (isAuthoritativeHost()) syncBotsWithScoreboard();
    respawnPlayerAt(getSpawnForTeam(getLocalTeam()));
    setPhase('playing');
    if (!controller.isTouchMode()) controller.requestDesktopPointerLock();
    broadcastHostSnapshot();
  };

  const setPhase = (next: GamePhase) => {
    phase = next;
    const isPlaying = phase === 'playing';
    const isCountdown = phase === 'countdown';
    controller.setActive(isPlaying);
    weaponSystem.setViewModelVisible(isPlaying && respawnTimer <= 0);
    overlay.classList.toggle('hidden', isPlaying || isCountdown);
    countdownOverlay.classList.toggle('hidden', !isCountdown);
    cdCancelBtn.classList.toggle('hidden', !isAuthoritativeHost());
    controlsHint.classList.toggle('hidden', !isPlaying || controller.isTouchMode());
    resultBoard.classList.toggle('hidden', next !== 'result');
    settingsGrid.classList.toggle('hidden', next === 'result');
    keycaps.classList.toggle('hidden', next === 'result');

    if (phase === 'title') {
      renderSlotsUI();
    } else if (phase === 'paused') {
      isFiring = false;
      showScoreboard = false;
      coffeeRoll = 0;
      sceneManager.camera.rotation.z = 0;
      renderSlotsUI();
      titleEl.textContent = '暫停／分隊與設定';
      subtitleEl.textContent = net.isOnline()
        ? `房間 ${net.roomId}（在線 ${net.getPeerCount() + 1} 人）· ${gameMode === 'team' ? '紅藍兩小組' : '自由大亂鬥'}`
        : '隨時可切換模式、加/踢 AI 或換隊。';
      controller.exitPointerLock();
    } else if (phase === 'countdown') {
      isFiring = false;
      showScoreboard = false;
      lastCountdownBeep = -1;
      controller.exitPointerLock();
      const myTeam = getLocalTeam();
      cdSub.textContent =
        gameMode === 'team'
          ? `你在 ${myTeam === 'red' ? '🔴 紅隊' : '🔵 藍隊'} · 準備出發！`
          : '自由大亂鬥即將開始！';
    }
    syncPrimaryActionButton();
  };

  const handlePrimaryClick = () => {
    audio.unlock();
    commitNickname(false);
    if (phase === 'result') {
      if (!isAuthoritativeHost()) {
        showToast('等待房主回到大廳重開');
        return;
      }
      match.returnToLobby();
      bots.clear();
      setPhase('title');
      if (net.isOnline()) net.sendRematch();
      broadcastHostSnapshot();
      return;
    }
    if (phase === 'paused') {
      setPhase('playing');
      if (!controller.isTouchMode()) controller.requestDesktopPointerLock();
      return;
    }
    // Do not start solo gameplay while still connecting to an online room!
    if (net.status === 'connecting') {
      showToast('房間連線中，請稍候…');
      return;
    }
    // Online non-host member toggles Ready state (NEVER enters map before Host!)
    if (net.isOnline() && !isAuthoritativeHost()) {
      localReady = !localReady;
      net.sendSlotRequest({ req: 'ready', rdy: localReady });
      net.sendHello(getLocalHello());
      syncPrimaryActionButton();
      return;
    }
    // Online Host triggers synchronized 10-second pre-match countdown!
    if (net.isOnline() && isAuthoritativeHost()) {
      match.startCountdown();
      respawnPlayerAt(getSpawnForTeam(getLocalTeam()));
      setPhase('countdown');
      broadcastHostSnapshot();
      return;
    }
    // Solo practice starts immediately!
    beginLiveMatch();
  };

  primaryBtn.addEventListener('click', handlePrimaryClick);

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Tab' && phase === 'playing') { e.preventDefault(); showScoreboard = true; }
    else if (e.code === 'Escape' && phase === 'playing' && !controller.isPointerLocked()) setPhase('paused');
  });
  window.addEventListener('keyup', (e) => { if (e.code === 'Tab') showScoreboard = false; });

  match.ensureEntry(getLocalId(), nickname, selectedCharId, false, getLocalTeam());
  respawnPlayerAt();
  setPhase('title');

  // Auto-join invite room as MEMBER (never as Host, stays in Lobby waiting for Host!)
  if (urlRoom) void net.join(urlRoom, getLocalHello, false);

  window.__GAME_DEBUG__ = () => {
    const s = sceneManager.getStats();
    return {
      phase, roomPhase: match.phase, gameMode, localTeam: getLocalTeam(),
      pos: [Number(playerBody.pos.x.toFixed(2)), Number(playerBody.pos.y.toFixed(2)), Number(playerBody.pos.z.toFixed(2))],
      vel: [Number(playerBody.vel.x.toFixed(2)), Number(playerBody.vel.y.toFixed(2)), Number(playerBody.vel.z.toFixed(2))],
      hp: playerHp, kills, deaths, charId: selectedCharId, weaponId: weaponSystem.getCurrentWeapon().id,
      botCount: bots.bots.length, roomId: net.roomId, netStatus: net.status, peerCount: net.getPeerCount(),
      isHost: net.isHost, countdownLeft: Math.ceil(match.countdownLeft), timeLeft: Math.round(match.timeLeft),
      grounded: playerBody.grounded, onRamp: playerBody.onRamp, touchMode: controller.isTouchMode(),
      drawCalls: s.drawCalls, triangles: s.triangles, pixelRatio: s.pixelRatio, fps: Math.round(fps),
    };
  };

  let lastTime = performance.now();
  let rafId = 0;

  const tick = (now: number) => {
    rafId = requestAnimationFrame(tick);
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    fpsFrames++; fpsElapsed += dt;
    if (fpsElapsed >= 0.4) { fps = fpsFrames / fpsElapsed; fpsFrames = 0; fpsElapsed = 0; }

    remotes.update(dt);

    // Host periodically broadcasts room state in ALL phases (10Hz in gameplay for smooth bots!).
    if (net.isOnline() && isAuthoritativeHost()) {
      hostSyncTimer += dt;
      const interval = match.phase === 'playing' ? 0.1 : 0.6;
      if (hostSyncTimer >= interval) {
        hostSyncTimer = 0;
        broadcastHostSnapshot();
      }
    }

    if (phase === 'countdown') {
      if (isAuthoritativeHost()) {
        const go = match.tickCountdown(dt);
        if (go) {
          beginLiveMatch();
        }
      } else {
        match.countdownLeft = Math.max(0, match.countdownLeft - dt);
      }
      const sec = Math.max(1, Math.ceil(match.countdownLeft));
      cdNumber.textContent = String(sec);
      if (sec !== lastCountdownBeep && sec <= 10 && sec >= 1) {
        lastCountdownBeep = sec;
        audio.playSwap();
      }
      orbitAngle += dt * 0.16;
      sceneManager.camera.position.set(Math.cos(orbitAngle) * 26, 11.5, Math.sin(orbitAngle) * 26);
      sceneManager.camera.lookAt(0, 1.5, 0);
    } else if (phase === 'playing') {
      const localId = getLocalId();
      const localTeam = getLocalTeam();
      if (slowTimer > 0) slowTimer = Math.max(0, slowTimer - dt);
      if (plungerTimer > 0) plungerTimer = Math.max(0, plungerTimer - dt);
      if (jitterTimer > 0) jitterTimer = Math.max(0, jitterTimer - dt);

      if (isAuthoritativeHost()) {
        const ended = match.tick(dt);
        if (ended) { broadcastHostSnapshot(); showResultScreen(); }
      }

      const allTargets = getAllCombatTargets();
      if (respawnTimer > 0) {
        respawnTimer -= dt;
        weaponSystem.setViewModelVisible(false);
        if (respawnTimer <= 0) {
          respawnTimer = 0;
          const sp = getSpawnForTeam(localTeam);
          respawnPlayerAt(sp, Math.atan2(-sp.x, -sp.z) + Math.PI);
          weaponSystem.setViewModelVisible(true);
        }
      } else {
        const moveInput = controller.sampleMoveInput();
        moveInput.speedMultiplier = (slowTimer > 0 ? 0.65 : 1.0) * (jitterTimer > 0 ? 1.25 : 1.0);
        arena.physics.step(playerBody, moveInput, dt, () => {
          deaths += 1; respawnTimer = 3.0; isFiring = false;
          emitStructuredKill('', '', 'none', localId, nickname, localTeam, weaponSystem.currentWeaponIdx, true);
        });

        controller.lookSpeedScale = controller.isTouchMode() && weaponSystem.isAimingNearTarget(allTargets, localId) ? 0.68 : 1.0;
        if (isFiring) weaponSystem.tryPlayerFire(localId, nickname, allTargets, controller.isTouchMode(), localTeam);
        controller.syncCamera(playerBody, dt, moveInput.sprinting);

        if (weaponSystem.recoilPitchKick > 0.001) sceneManager.camera.rotation.x += weaponSystem.recoilPitchKick * 0.55;
        if (jitterTimer > 0) {
          coffeeRoll = Math.sin(now * 0.055) * 0.025;
          sceneManager.camera.rotation.x += Math.cos(now * 0.072) * 0.008;
        } else if (Math.abs(coffeeRoll) > 0.0005) coffeeRoll *= Math.exp(-dt * 12);
        else coffeeRoll = 0;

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
        w: weaponSystem.currentWeaponIdx, a: animCode, hp: Math.round(playerHp), al: respawnTimer <= 0,
      });

      weaponSystem.update(dt, pSpeed, allTargets, controller.isTouchMode());
      if (isAuthoritativeHost()) {
        bots.update(dt, allTargets, weaponSystem, (bot) => {
          const attackerTeam =
            bot.lastAttackerId === localId
              ? getLocalTeam()
              : bot.lastAttackerId.startsWith('bot_')
              ? bots.bots.find((b) => b.id === bot.lastAttackerId)?.team ?? 'none'
              : getPlayerTeam(bot.lastAttackerId);
          emitStructuredKill(bot.lastAttackerId, bot.lastAttackerName, attackerTeam, bot.id, bot.name, bot.team, 0, true);
        });
      } else {
        bots.updateNetworkInterpolation(dt);
      }

      hud.update(dt, {
        hp: playerHp, maxHp: playerMaxHp, kills, deaths, gameMode, localTeam,
        redScore: match.getTeamKills('red'), blueScore: match.getTeamKills('blue'),
        timeLeftSec: match.timeLeft,
        roomLabel: net.isOnline() ? `房 ${net.roomId} · ${getTeamLabel(localTeam)}` : '',
        leaderboard: match.getSortedLeaderboard(), localId, showScoreboard,
        weaponIdx: weaponSystem.currentWeaponIdx, ammo: weaponSystem.getCurrentAmmo(),
        isReloading: weaponSystem.isReloading, reloadProgress: weaponSystem.reloadProgress,
        respawnSec: respawnTimer, slowActive: slowTimer > 0, jitterActive: jitterTimer > 0,
        plungerActive: plungerTimer > 0, character: getCharacterById(selectedCharId),
        touchMode: controller.isTouchMode(), visible: true,
      });
    } else if (phase === 'title') {
      orbitAngle += dt * 0.14;
      sceneManager.camera.position.set(Math.cos(orbitAngle) * 26, 11.5, Math.sin(orbitAngle) * 26);
      sceneManager.camera.lookAt(0, 1.5, 0);
      hud.update(dt, {
        hp: playerHp, maxHp: playerMaxHp, kills, deaths, gameMode, localTeam: getLocalTeam(),
        redScore: 0, blueScore: 0, timeLeftSec: match.timeLeft, roomLabel: '', leaderboard: [],
        localId: getLocalId(), showScoreboard: false, weaponIdx: weaponSystem.currentWeaponIdx,
        ammo: weaponSystem.getCurrentAmmo(), isReloading: false, reloadProgress: 0, respawnSec: 0,
        slowActive: false, jitterActive: false, plungerActive: false,
        character: getCharacterById(selectedCharId), touchMode: controller.isTouchMode(), visible: false,
      });
    } else {
      hud.update(dt, {
        hp: playerHp, maxHp: playerMaxHp, kills, deaths, gameMode, localTeam: getLocalTeam(),
        redScore: match.getTeamKills('red'), blueScore: match.getTeamKills('blue'),
        timeLeftSec: match.timeLeft, roomLabel: '', leaderboard: [], localId: getLocalId(),
        showScoreboard: false, weaponIdx: weaponSystem.currentWeaponIdx, ammo: weaponSystem.getCurrentAmmo(),
        isReloading: false, reloadProgress: 0, respawnSec: 0,
        slowActive: slowTimer > 0, jitterActive: jitterTimer > 0, plungerActive: plungerTimer > 0,
        character: getCharacterById(selectedCharId), touchMode: controller.isTouchMode(), visible: false,
      });
    }

    sceneManager.render();

    if (debugVisible) {
      const s = sceneManager.getStats();
      debugPanel.innerHTML = [
        `FPS: ${Math.round(fps)} | DPR: ${s.pixelRatio.toFixed(2)}`,
        `Draw Calls: ${s.drawCalls} | Tris: ${s.triangles.toLocaleString()}`,
        `Mode: ${gameMode} (${getTeamLabel(getLocalTeam())}) | Host: ${net.isHost} | Phase: ${phase}`,
        `Bots: ${bots.bots.filter((b) => b.alive).length}/${bots.bots.length} | Room: ${net.roomId || 'SOLO'}`,
      ].join('<br>');
    }
  };

  rafId = requestAnimationFrame(tick);

  window.addEventListener('beforeunload', () => {
    cancelAnimationFrame(rafId);
    void net.leave();
    remotes.dispose(); bots.dispose(); weaponSystem.dispose(); hud.dispose();
    audio.dispose(); assets.dispose(); controller.dispose(); touchUI.dispose();
    sceneManager.dispose(); disposeSharedStylizedResources();
  });
}

createApp();
