import { CharacterConfig, getCharacterById } from '../data/characters';
import { WEAPONS, WeaponConfig } from '../data/weapons';
import { formatMatchClock, type ScoreEntry } from '../game/MatchManager';
import type { GameMode, TeamId } from '../game/TeamConfig';

export interface HudSnapshot {
  hp: number;
  maxHp: number;
  kills: number;
  deaths: number;
  gameMode: GameMode;
  localTeam: TeamId;
  redScore: number;
  blueScore: number;
  timeLeftSec: number;
  roomLabel: string;
  leaderboard: ScoreEntry[];
  localId: string;
  showScoreboard: boolean;
  weaponIdx: number;
  ammo: number;
  isReloading: boolean;
  reloadProgress: number;
  respawnSec: number;
  slowActive: boolean;
  jitterActive: boolean;
  plungerActive: boolean;
  character: CharacterConfig;
  touchMode: boolean;
  visible: boolean;
}

export interface KillFeedEvent {
  attackerName: string;
  attackerTeam: TeamId;
  victimName: string;
  victimTeam: TeamId;
  weaponShort: string;
  weaponIcon: string;
  isLocalInvolved: boolean;
  fall?: boolean;
}

const WEAPON_ICONS: Record<string, string> = {
  duck_bazooka: '🦆',
  stapler_smg: '📎',
  megaphone_shotgun: '📢',
  plunger_sniper: '🪠',
  coffee_launcher: '☕',
};

export function getWeaponIcon(weaponId: string): string {
  return WEAPON_ICONS[weaponId] ?? '💥';
}

export class HudUI {
  private readonly root: HTMLDivElement;
  private readonly crosshair: HTMLDivElement;
  private readonly hpCard: HTMLDivElement;
  private readonly hpFill: HTMLDivElement;
  private readonly hpText: HTMLSpanElement;
  private readonly scoreBadge: HTMLDivElement;
  private readonly timerPill: HTMLDivElement;
  private readonly scoreboardOverlay: HTMLDivElement;
  private readonly scoreboardBody: HTMLDivElement;
  private readonly skillBadge: HTMLDivElement;
  private readonly ammoText: HTMLDivElement;
  private readonly weaponName: HTMLDivElement;
  private readonly reloadBar: HTMLDivElement;
  private readonly weaponSlots: HTMLButtonElement[] = [];
  private readonly killFeed: HTMLDivElement;
  private readonly killCaption: HTMLDivElement;
  private readonly statusBar: HTMLDivElement;
  private readonly plungerOverlay: HTMLDivElement;
  private readonly damageFlash: HTMLDivElement;
  private readonly coffeeVignette: HTMLDivElement;
  private readonly respawnOverlay: HTMLDivElement;
  private readonly respawnNumber: HTMLDivElement;
  private killCaptionTimer = 0;

  private hitMarkerTimer = 0;
  private damageFlashTimer = 0;
  private lastWeaponIdx = -1;
  private lastTeamRed = false;
  private lastTeamBlue = false;
  private lastHpWidth = '';
  private lastHpBg = '';
  private lastHpText = '';
  private lastScoreText = '';
  private lastTimerHtml = '';
  private lastTimerUrgent = false;
  private lastScoreboardHtml = '';
  private lastSkillText = '';
  private lastWeaponName = '';
  private lastAmmoText = '';
  private lastReloadWidth = '';
  private lastStatusHtml = '';
  private lastRespawnText = '';

  constructor(parent: HTMLElement, onWeaponSelect: (idx: number) => void) {
    this.root = document.createElement('div');
    this.root.className = 'game-hud hidden';

    // Crosshair with hitmarker ticks
    this.crosshair = document.createElement('div');
    this.crosshair.className = 'crosshair';
    const hm = document.createElement('div');
    hm.className = 'hitmarker';
    this.crosshair.appendChild(hm);

    // Damage & coffee screen vignettes
    this.damageFlash = document.createElement('div');
    this.damageFlash.className = 'damage-flash';
    this.coffeeVignette = document.createElement('div');
    this.coffeeVignette.className = 'coffee-vignette';

    // Translucent Red Toilet Plunger Blind Overlay (2s!)
    this.plungerOverlay = document.createElement('div');
    this.plungerOverlay.className = 'plunger-overlay hidden';
    this.plungerOverlay.innerHTML = `
      <svg viewBox="0 0 260 260" class="plunger-svg" aria-hidden="true">
        <defs>
          <radialGradient id="cupGrad" cx="42%" cy="35%" r="62%">
            <stop offset="0%" stop-color="#ff6b6b" stop-opacity="0.9"/>
            <stop offset="70%" stop-color="#d62828" stop-opacity="0.86"/>
            <stop offset="100%" stop-color="#8b1414" stop-opacity="0.9"/>
          </radialGradient>
        </defs>
        <rect x="118" y="4" width="24" height="96" rx="10" fill="#c7955d" opacity="0.82"/>
        <ellipse cx="130" cy="145" rx="92" ry="86" fill="url(#cupGrad)"/>
        <ellipse cx="130" cy="158" rx="68" ry="62" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="6"/>
        <circle cx="96" cy="112" r="14" fill="rgba(255,255,255,0.28)"/>
        <text x="130" y="160" text-anchor="middle" fill="rgba(255,255,255,0.92)" font-size="22" font-weight="900">啵！</text>
      </svg>
    `;

    // Kill feed (top-right, under top buttons)
    this.killFeed = document.createElement('div');
    this.killFeed.className = 'kill-feed';

    // Punchy lower-center meme caption when local player scores a kill
    this.killCaption = document.createElement('div');
    this.killCaption.className = 'kill-caption hidden';

    // Score & Skill placeholder pill (top-left under badge)
    this.scoreBadge = document.createElement('div');
    this.scoreBadge.className = 'score-pill';
    this.scoreBadge.textContent = '擊殺 0 · 陣亡 0';

    // Top-center match countdown & room status pill
    this.timerPill = document.createElement('div');
    this.timerPill.className = 'timer-pill';
    this.timerPill.textContent = '03:00';

    // Tab Scoreboard overlay
    this.scoreboardOverlay = document.createElement('div');
    this.scoreboardOverlay.className = 'scoreboard-overlay hidden';
    const sbTitle = document.createElement('div');
    sbTitle.className = 'scoreboard-title';
    sbTitle.textContent = '即時戰績板';
    this.scoreboardBody = document.createElement('div');
    this.scoreboardBody.className = 'scoreboard-body';
    this.scoreboardOverlay.append(sbTitle, this.scoreboardBody);

    this.skillBadge = document.createElement('div');
    this.skillBadge.className = 'skill-pill';

    // Status pill bar
    this.statusBar = document.createElement('div');
    this.statusBar.className = 'status-bar';

    // Bottom-left HP bar (with own-team color stripe!)
    this.hpCard = document.createElement('div');
    this.hpCard.className = 'hp-card';
    const hpWrap = this.hpCard;
    const hpTrack = document.createElement('div');
    hpTrack.className = 'hp-track';
    this.hpFill = document.createElement('div');
    this.hpFill.className = 'hp-fill';
    hpTrack.appendChild(this.hpFill);
    this.hpText = document.createElement('span');
    this.hpText.className = 'hp-text';
    this.hpText.textContent = '100';
    hpWrap.append(hpTrack, this.hpText);

    // Bottom-right Weapon & Ammo card (desktop + compact mobile positioning)
    const ammoWrap = document.createElement('div');
    ammoWrap.className = 'ammo-card';
    this.weaponName = document.createElement('div');
    this.weaponName.className = 'weapon-name';
    this.ammoText = document.createElement('div');
    this.ammoText.className = 'ammo-text';
    const reloadTrack = document.createElement('div');
    reloadTrack.className = 'reload-track';
    this.reloadBar = document.createElement('div');
    this.reloadBar.className = 'reload-fill';
    reloadTrack.appendChild(this.reloadBar);

    const slotStrip = document.createElement('div');
    slotStrip.className = 'weapon-slots';
    WEAPONS.forEach((w: WeaponConfig, idx: number) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'weapon-slot';
      btn.innerHTML = `<span class="slot-num">${idx + 1}</span><span>${w.shortName}</span>`;
      btn.addEventListener('click', () => onWeaponSelect(idx));
      this.weaponSlots.push(btn);
      slotStrip.appendChild(btn);
    });

    ammoWrap.append(this.weaponName, this.ammoText, reloadTrack, slotStrip);

    // Respawn countdown overlay
    this.respawnOverlay = document.createElement('div');
    this.respawnOverlay.className = 'respawn-overlay hidden';
    const rLabel = document.createElement('div');
    rLabel.className = 'respawn-label';
    rLabel.textContent = '你被轟下去了！準備重生';
    this.respawnNumber = document.createElement('div');
    this.respawnNumber.className = 'respawn-number';
    this.respawnNumber.textContent = '3';
    this.respawnOverlay.append(rLabel, this.respawnNumber);

    this.root.append(
      this.damageFlash,
      this.coffeeVignette,
      this.plungerOverlay,
      this.crosshair,
      this.timerPill,
      this.scoreBadge,
      this.skillBadge,
      this.killFeed,
      this.killCaption,
      this.statusBar,
      hpWrap,
      ammoWrap,
      this.scoreboardOverlay,
      this.respawnOverlay
    );
    parent.appendChild(this.root);
  }

  public triggerHitMarker(isKill = false): void {
    this.hitMarkerTimer = isKill ? 0.28 : 0.14;
    this.crosshair.classList.add('hit');
    this.crosshair.classList.toggle('kill', isKill);
  }

  public triggerDamageFlash(): void {
    this.damageFlashTimer = 0.24;
    this.damageFlash.classList.add('visible');
  }

  /** Structured Valorant/Overwatch-style color-coded kill feed chip! */
  public pushKillEvent(ev: KillFeedEvent): void {
    const item = document.createElement('div');
    item.className = `kill-item kf-rich${ev.isLocalInvolved ? ' kf-self' : ''}`;
    const vCls = ev.victimTeam === 'red' ? 'kf-red' : ev.victimTeam === 'blue' ? 'kf-blue' : 'kf-neutral';
    if (ev.fall) {
      item.innerHTML = `<span class="kf-name ${vCls}">${ev.victimName}</span><span class="kf-mid">🪂 墜樓</span>`;
    } else {
      const aCls = ev.attackerTeam === 'red' ? 'kf-red' : ev.attackerTeam === 'blue' ? 'kf-blue' : 'kf-neutral';
      item.innerHTML = `
        <span class="kf-name ${aCls}">${ev.attackerName}</span>
        <span class="kf-mid">${ev.weaponIcon} <small>${ev.weaponShort}</small></span>
        <span class="kf-name ${vCls}">${ev.victimName}</span>
      `;
    }
    this.killFeed.prepend(item);
    while (this.killFeed.children.length > 4) {
      this.killFeed.lastChild?.remove();
    }
    window.setTimeout(() => {
      item.classList.add('fade');
      window.setTimeout(() => item.remove(), 350);
    }, 5200);
  }

  public showKillCaption(text: string): void {
    this.killCaption.textContent = text;
    this.killCaption.classList.remove('hidden');
    this.killCaptionTimer = 2.4;
  }

  public pushKillFeed(text: string): void {
    const item = document.createElement('div');
    item.className = 'kill-item';
    item.textContent = text;
    this.killFeed.prepend(item);
    while (this.killFeed.children.length > 4) {
      this.killFeed.lastChild?.remove();
    }
    window.setTimeout(() => {
      item.classList.add('fade');
      window.setTimeout(() => item.remove(), 350);
    }, 4200);
  }

  public update(dt: number, snap: HudSnapshot): void {
    this.root.classList.toggle('hidden', !snap.visible);
    this.root.classList.toggle('touch-layout', snap.touchMode);
    if (!snap.visible) return;

    if (this.hitMarkerTimer > 0) {
      this.hitMarkerTimer -= dt;
      if (this.hitMarkerTimer <= 0) {
        this.crosshair.classList.remove('hit', 'kill');
      }
    }
    if (this.damageFlashTimer > 0) {
      this.damageFlashTimer -= dt;
      if (this.damageFlashTimer <= 0) {
        this.damageFlash.classList.remove('visible');
      }
    }
    if (this.killCaptionTimer > 0) {
      this.killCaptionTimer -= dt;
      if (this.killCaptionTimer <= 0) {
        this.killCaption.classList.add('hidden');
      }
    }

    const isRed = snap.gameMode === 'team' && snap.localTeam === 'red';
    const isBlue = snap.gameMode === 'team' && snap.localTeam === 'blue';
    if (isRed !== this.lastTeamRed || isBlue !== this.lastTeamBlue) {
      this.lastTeamRed = isRed;
      this.lastTeamBlue = isBlue;
      this.hpCard.classList.toggle('team-red', isRed);
      this.hpCard.classList.toggle('team-blue', isBlue);
      this.scoreBadge.classList.toggle('team-red', isRed);
      this.scoreBadge.classList.toggle('team-blue', isBlue);
    }

    const teamPrefix =
      snap.gameMode === 'team'
        ? snap.localTeam === 'red'
          ? '🔴 紅隊｜'
          : snap.localTeam === 'blue'
          ? '🔵 藍隊｜'
          : ''
        : '';

    const hpPct = Math.round(Math.max(0, Math.min(100, (snap.hp / Math.max(1, snap.maxHp)) * 100)));
    const hpWidth = `${hpPct}%`;
    if (hpWidth !== this.lastHpWidth) {
      this.lastHpWidth = hpWidth;
      this.hpFill.style.width = hpWidth;
    }
    const hpBg =
      hpPct > 50 ? 'linear-gradient(90deg,#2ec4b6,#5eead4)' : hpPct > 25 ? '#ffd43b' : '#ff5a5f';
    if (hpBg !== this.lastHpBg) {
      this.lastHpBg = hpBg;
      this.hpFill.style.background = hpBg;
    }
    const hpText = `${Math.ceil(snap.hp)} HP`;
    if (hpText !== this.lastHpText) {
      this.lastHpText = hpText;
      this.hpText.textContent = hpText;
    }

    const scoreText = `${teamPrefix}${snap.character.badgeEmoji} ${snap.character.name} · 擊殺 ${snap.kills} · 陣亡 ${snap.deaths}`;
    if (scoreText !== this.lastScoreText) {
      this.lastScoreText = scoreText;
      this.scoreBadge.textContent = scoreText;
    }
    const clock = formatMatchClock(snap.timeLeftSec);
    const timerHtml =
      snap.gameMode === 'team'
        ? `<span class="t-red">紅 ${snap.redScore}</span> <span class="t-sep">|</span> ${clock} <span class="t-sep">|</span> <span class="t-blue">${snap.blueScore} 藍</span>`
        : snap.roomLabel
        ? `${clock} · ${snap.roomLabel}`
        : clock;
    if (timerHtml !== this.lastTimerHtml) {
      this.lastTimerHtml = timerHtml;
      if (snap.gameMode === 'team') this.timerPill.innerHTML = timerHtml;
      else this.timerPill.textContent = timerHtml;
    }
    const isUrgent = snap.timeLeftSec <= 30;
    if (isUrgent !== this.lastTimerUrgent) {
      this.lastTimerUrgent = isUrgent;
      this.timerPill.classList.toggle('urgent', isUrgent);
    }

    this.scoreboardOverlay.classList.toggle('hidden', !snap.showScoreboard);
    if (snap.showScoreboard) {
      const renderRows = (list: ScoreEntry[]) =>
        list
          .map((e, idx) => {
            const ch = getCharacterById(e.charId);
            const isMe = e.id === snap.localId;
            return `<div class="sb-row ${isMe ? 'me' : ''}">
              <span class="sb-rank">#${idx + 1}</span>
              <span class="sb-name">${ch.badgeEmoji} ${e.name}${e.isBot ? ' <small>[AI]</small>' : ''}</span>
              <span class="sb-kd">${e.kills} 殺 / ${e.deaths} 亡</span>
            </div>`;
          })
          .join('');
      const sbHtml =
        snap.gameMode === 'team'
          ? `
          <div class="sb-team-head red">紅隊（${snap.redScore} 殺）</div>${renderRows(snap.leaderboard.filter((e) => e.team === 'red'))}
          <div class="sb-team-head blue">藍隊（${snap.blueScore} 殺）</div>${renderRows(snap.leaderboard.filter((e) => e.team === 'blue'))}
        `
          : renderRows(snap.leaderboard);
      if (sbHtml !== this.lastScoreboardHtml) {
        this.lastScoreboardHtml = sbHtml;
        this.scoreboardBody.innerHTML = sbHtml;
      }
    }
    const skillText = `技能預留：${snap.character.skill.name}（${snap.character.skill.cooldownSec}s）`;
    if (skillText !== this.lastSkillText) {
      this.lastSkillText = skillText;
      this.skillBadge.textContent = skillText;
    }

    const w = WEAPONS[snap.weaponIdx];
    if (w.name !== this.lastWeaponName) {
      this.lastWeaponName = w.name;
      this.weaponName.textContent = w.name;
    }
    const ammoText = snap.isReloading ? '換彈中…' : `${snap.ammo} / ${w.magSize}`;
    if (ammoText !== this.lastAmmoText) {
      this.lastAmmoText = ammoText;
      this.ammoText.textContent = ammoText;
    }
    const reloadWidth = snap.isReloading ? `${Math.round(snap.reloadProgress * 100)}%` : '0%';
    if (reloadWidth !== this.lastReloadWidth) {
      this.lastReloadWidth = reloadWidth;
      this.reloadBar.style.width = reloadWidth;
    }

    if (this.lastWeaponIdx !== snap.weaponIdx) {
      this.lastWeaponIdx = snap.weaponIdx;
      this.weaponSlots.forEach((btn, i) => btn.classList.toggle('active', i === snap.weaponIdx));
    }

    // Status overlays
    this.plungerOverlay.classList.toggle('hidden', !snap.plungerActive);
    this.coffeeVignette.classList.toggle('visible', snap.jitterActive);
    const statuses: string[] = [];
    if (snap.slowActive) statuses.push('📎 被釘住了 -35%');
    if (snap.jitterActive) statuses.push('☕ 咖啡因過量 +25%');
    if (snap.plungerActive) statuses.push('🪠 視線受阻');
    const statusHtml = statuses.map((s) => `<span class="status-chip">${s}</span>`).join('');
    if (statusHtml !== this.lastStatusHtml) {
      this.lastStatusHtml = statusHtml;
      this.statusBar.innerHTML = statusHtml;
    }

    // Respawn overlay
    const dead = snap.respawnSec > 0;
    this.respawnOverlay.classList.toggle('hidden', !dead);
    if (dead) {
      const respawnText = String(Math.ceil(snap.respawnSec));
      if (respawnText !== this.lastRespawnText) {
        this.lastRespawnText = respawnText;
        this.respawnNumber.textContent = respawnText;
      }
    }
  }

  public dispose(): void {
    this.root.remove();
  }
}
