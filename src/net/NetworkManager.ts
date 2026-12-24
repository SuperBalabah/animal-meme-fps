import { joinRoom, type Room } from 'trystero';
import type { CharacterId } from '../data/characters';
import type { StatusEffectType } from '../data/weapons';
import type { GameMode, SlotKind, TeamId } from '../game/TeamConfig';

export type NetStatus = 'offline' | 'connecting' | 'connected' | 'error';
export type MatchPhase = 'lobby' | 'playing' | 'result';
export type AnimCode = 0 | 1 | 2; // 0 = idle, 1 = run, 2 = jump

export interface HelloPacket {
  n: string;
  c: CharacterId;
  w: number;
}

export interface StatePacket {
  p: [number, number, number];
  r: [number, number]; // [yaw, pitch]
  w: number;
  a: AnimCode;
  hp: number;
  al: boolean;
}

export interface ShootPacket {
  w: number;
  o: [number, number, number];
  d: [number, number, number];
}

export interface HitPacket {
  t: string; // targetId (peerId or bot_X)
  dmg: number;
  kb: [number, number, number];
  fx: StatusEffectType;
  fxMs: number;
  w: number;
  an: string; // attacker name
}

export interface KillPacket {
  v: string;
  vn: string;
  a: string;
  an: string;
  w: number;
  fall: boolean;
}

export interface ScoreSync {
  id: string;
  n: string;
  c: CharacterId;
  b: boolean;
  tm: TeamId;
  k: number;
  d: number;
}

export interface SlotSync {
  i: number;
  t: 'red' | 'blue';
  k: SlotKind;
  o: string | null;
  n: string;
  c: CharacterId;
}

export interface BotSync {
  id: string;
  c: CharacterId;
  n: string;
  tm: TeamId;
  w: number;
  p: [number, number, number];
  y: number;
  hp: number;
  al: boolean;
}

export interface SlotRequestPacket {
  req: 'move' | 'toggle_ai' | 'cycle_bot' | 'mode';
  slot?: number;
  mode?: GameMode;
}

export interface MatchPacket {
  ph: MatchPhase;
  gm: GameMode;
  tl: number; // timeLeft seconds
  sc: ScoreSync[];
  bots: BotSync[];
  sl: SlotSync[];
}

export interface RematchPacket {
  ts: number;
}

export interface NetworkCallbacks {
  onStatusChange?: (status: NetStatus, roomId: string, peerCount: number, isHost: boolean, message?: string) => void;
  onPeerHello?: (peerId: string, data: HelloPacket) => void;
  onPeerLeave?: (peerId: string) => void;
  onPeerState?: (peerId: string, data: StatePacket) => void;
  onPeerShoot?: (peerId: string, data: ShootPacket) => void;
  onPeerHit?: (senderPeerId: string, data: HitPacket) => void;
  onPeerKill?: (senderPeerId: string, data: KillPacket) => void;
  onMatchSync?: (senderPeerId: string, data: MatchPacket) => void;
  onSlotRequest?: (senderPeerId: string, data: SlotRequestPacket) => void;
  onRematch?: (senderPeerId: string) => void;
}

const APP_ID = 'animal-meme-fps-rooftop-v1';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 6): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return out;
}

export function sanitizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
}

export class NetworkManager {
  public status: NetStatus = 'offline';
  public roomId = '';
  public selfPeerId = '';
  public isHost = true;

  private room: Room | null = null;
  private callbacks: NetworkCallbacks = {};
  private peerIds = new Set<string>();
  private lastStateSentMs = 0;
  private relayTimeoutId: number | null = null;

  private helloSend: ((data: HelloPacket) => Promise<void>) | null = null;
  private stateSend: ((data: StatePacket) => Promise<void>) | null = null;
  private shootSend: ((data: ShootPacket) => Promise<void>) | null = null;
  private hitSend: ((data: HitPacket) => Promise<void>) | null = null;
  private killSend: ((data: KillPacket) => Promise<void>) | null = null;
  private matchSend: ((data: MatchPacket) => Promise<void>) | null = null;
  private slotReqSend: ((data: SlotRequestPacket) => Promise<void>) | null = null;
  private rematchSend: ((data: RematchPacket) => Promise<void>) | null = null;

  public static getRoomFromUrl(): string {
    try {
      const params = new URLSearchParams(window.location.search);
      return sanitizeRoomCode(params.get('room') ?? '');
    } catch {
      return '';
    }
  }

  public static setRoomInUrl(code: string): void {
    try {
      const url = new URL(window.location.href);
      if (code) url.searchParams.set('room', code);
      else url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore in restricted environments
    }
  }

  public buildInviteUrl(): string {
    const url = new URL(window.location.href);
    if (this.roomId) url.searchParams.set('room', this.roomId);
    return url.toString();
  }

  public setCallbacks(cb: NetworkCallbacks): void {
    this.callbacks = cb;
  }

  public getPeerCount(): number {
    return this.peerIds.size;
  }

  public getPeerIds(): string[] {
    return Array.from(this.peerIds);
  }

  public isOnline(): boolean {
    return this.room !== null && this.status !== 'offline';
  }

  private recomputeHost(): void {
    if (!this.selfPeerId) {
      this.isHost = true;
      return;
    }
    const all = [this.selfPeerId, ...this.peerIds].sort();
    this.isHost = all[0] === this.selfPeerId;
  }

  private emitStatus(next: NetStatus, message?: string): void {
    this.status = next;
    this.recomputeHost();
    this.callbacks.onStatusChange?.(this.status, this.roomId, this.peerIds.size, this.isHost, message);
  }

  public async join(rawRoomCode: string, localHello: HelloPacket): Promise<boolean> {
    const code = sanitizeRoomCode(rawRoomCode) || generateRoomCode();
    await this.leave();

    this.roomId = code;
    NetworkManager.setRoomInUrl(code);
    this.emitStatus('connecting', '正在透過 WebRTC Relay 連線…');

    try {
      const room = joinRoom({ appId: APP_ID }, code);
      this.room = room;

      const hello = room.makeAction<HelloPacket>('hello');
      const state = room.makeAction<StatePacket>('state');
      const shoot = room.makeAction<ShootPacket>('shoot');
      const hit = room.makeAction<HitPacket>('hit');
      const kill = room.makeAction<KillPacket>('kill');
      const match = room.makeAction<MatchPacket>('match');
      const slotReq = room.makeAction<SlotRequestPacket>('slotreq');
      const rematch = room.makeAction<RematchPacket>('rematch');

      this.helloSend = (d) => hello.send(d);
      this.stateSend = (d) => state.send(d);
      this.shootSend = (d) => shoot.send(d);
      this.hitSend = (d) => hit.send(d);
      this.killSend = (d) => kill.send(d);
      this.matchSend = (d) => match.send(d);
      this.slotReqSend = (d) => slotReq.send(d);
      this.rematchSend = (d) => rematch.send(d);

      hello.onMessage((data, ctx) => {
        if (ctx.peerId === this.selfPeerId) return;
        this.peerIds.add(ctx.peerId);
        this.recomputeHost();
        this.callbacks.onPeerHello?.(ctx.peerId, data);
        this.emitStatus('connected');
      });

      state.onMessage((data, ctx) => {
        if (ctx.peerId === this.selfPeerId) return;
        this.callbacks.onPeerState?.(ctx.peerId, data);
      });

      shoot.onMessage((data, ctx) => {
        if (ctx.peerId === this.selfPeerId) return;
        this.callbacks.onPeerShoot?.(ctx.peerId, data);
      });

      hit.onMessage((data, ctx) => {
        if (ctx.peerId === this.selfPeerId) return;
        this.callbacks.onPeerHit?.(ctx.peerId, data);
      });

      kill.onMessage((data, ctx) => {
        if (ctx.peerId === this.selfPeerId) return;
        this.callbacks.onPeerKill?.(ctx.peerId, data);
      });

      match.onMessage((data, ctx) => {
        if (ctx.peerId === this.selfPeerId) return;
        this.callbacks.onMatchSync?.(ctx.peerId, data);
      });

      slotReq.onMessage((data, ctx) => {
        if (ctx.peerId === this.selfPeerId) return;
        this.callbacks.onSlotRequest?.(ctx.peerId, data);
      });

      rematch.onMessage((_data, ctx) => {
        if (ctx.peerId === this.selfPeerId) return;
        this.callbacks.onRematch?.(ctx.peerId);
      });

      room.onPeerJoin((ctx) => {
        this.peerIds.add(ctx.peerId);
        this.emitStatus('connected');
        // Send our current profile to the newly joined peer
        void this.helloSend?.(localHello).catch(() => {});
      });

      room.onPeerLeave((ctx) => {
        this.peerIds.delete(ctx.peerId);
        this.callbacks.onPeerLeave?.(ctx.peerId);
        this.emitStatus('connected');
      });

      room.onError((err) => {
        if (err.code === 'relay-failed') {
          this.emitStatus('error', '公開 Relay 連線失敗，可稍後重試或先單人打 AI');
        }
      });

      // Fallback hint if signaling takes > 6 seconds without error
      this.relayTimeoutId = window.setTimeout(() => {
        if (this.status === 'connecting') {
          this.emitStatus('connected', '已建立房間，等待朋友加入…');
        }
      }, 6000);

      await room.ready;
      const self = await room.getSelf();
      this.selfPeerId = self.peerId;

      const existingPeers = Object.keys(room.getPeers());
      existingPeers.forEach((id) => this.peerIds.add(id));

      if (this.relayTimeoutId !== null) {
        window.clearTimeout(this.relayTimeoutId);
        this.relayTimeoutId = null;
      }

      this.emitStatus('connected', existingPeers.length > 0 ? undefined : '等待朋友透過邀請連結加入…');
      await this.helloSend?.(localHello).catch(() => {});
      return true;
    } catch {
      this.emitStatus('error', '連線建立失敗，已切換回單機模式');
      return false;
    }
  }

  public sendHello(data: HelloPacket): void {
    if (!this.isOnline()) return;
    void this.helloSend?.(data).catch(() => {});
  }

  /** Throttled 20Hz local player transform broadcast. */
  public sendStateThrottled(nowMs: number, data: StatePacket): void {
    if (!this.isOnline() || this.peerIds.size === 0) return;
    if (nowMs - this.lastStateSentMs < 50) return;
    this.lastStateSentMs = nowMs;
    void this.stateSend?.(data).catch(() => {});
  }

  public sendShoot(data: ShootPacket): void {
    if (!this.isOnline() || this.peerIds.size === 0) return;
    void this.shootSend?.(data).catch(() => {});
  }

  public sendHit(data: HitPacket): void {
    if (!this.isOnline() || this.peerIds.size === 0) return;
    void this.hitSend?.(data).catch(() => {});
  }

  public sendKill(data: KillPacket): void {
    if (!this.isOnline() || this.peerIds.size === 0) return;
    void this.killSend?.(data).catch(() => {});
  }

  public sendMatch(data: MatchPacket): void {
    if (!this.isOnline() || this.peerIds.size === 0) return;
    void this.matchSend?.(data).catch(() => {});
  }

  public sendSlotRequest(data: SlotRequestPacket): void {
    if (!this.isOnline() || this.peerIds.size === 0) return;
    void this.slotReqSend?.(data).catch(() => {});
  }

  public sendRematch(): void {
    if (!this.isOnline() || this.peerIds.size === 0) return;
    void this.rematchSend?.({ ts: Date.now() }).catch(() => {});
  }

  public async leave(): Promise<void> {
    if (this.relayTimeoutId !== null) {
      window.clearTimeout(this.relayTimeoutId);
      this.relayTimeoutId = null;
    }
    const prev = this.room;
    this.room = null;
    this.helloSend = null;
    this.stateSend = null;
    this.shootSend = null;
    this.hitSend = null;
    this.killSend = null;
    this.matchSend = null;
    this.slotReqSend = null;
    this.rematchSend = null;
    this.peerIds.clear();
    this.selfPeerId = '';
    this.roomId = '';
    this.isHost = true;

    if (prev) {
      try {
        await prev.leave();
      } catch {
        // Ignore disconnect errors
      }
    }
    NetworkManager.setRoomInUrl('');
    this.emitStatus('offline');
  }
}
