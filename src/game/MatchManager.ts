import type { CharacterId } from '../data/characters';
import type { MatchPhase, ScoreSync } from '../net/NetworkManager';
import type { TeamId } from './TeamConfig';

export interface ScoreEntry {
  id: string;
  name: string;
  charId: CharacterId;
  isBot: boolean;
  team: TeamId;
  kills: number;
  deaths: number;
}

export const MATCH_DURATION_SEC = 180; // 3-minute party match
export const COUNTDOWN_DURATION_SEC = 10; // 10-second synchronized pre-match countdown

export function formatMatchClock(seconds: number): string {
  const clamped = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export class MatchManager {
  public phase: MatchPhase = 'lobby';
  public timeLeft = MATCH_DURATION_SEC;
  public countdownLeft = COUNTDOWN_DURATION_SEC;
  private readonly scores = new Map<string, ScoreEntry>();
  private readonly seenKillEvents = new Set<string>();

  public ensureEntry(
    id: string,
    name: string,
    charId: CharacterId,
    isBot = false,
    team: TeamId = 'none'
  ): ScoreEntry {
    const existing = this.scores.get(id);
    if (existing) {
      existing.name = name;
      existing.charId = charId;
      existing.isBot = isBot;
      existing.team = team;
      return existing;
    }
    const created: ScoreEntry = { id, name, charId, isBot, team, kills: 0, deaths: 0 };
    this.scores.set(id, created);
    return created;
  }

  public removeEntry(id: string): void {
    this.scores.delete(id);
  }

  public markKillEventSeen(eventId: string): boolean {
    if (!eventId) return true;
    if (this.seenKillEvents.has(eventId)) return false;
    this.seenKillEvents.add(eventId);
    if (this.seenKillEvents.size > 200) {
      const first = this.seenKillEvents.values().next().value;
      if (first) this.seenKillEvents.delete(first);
    }
    return true;
  }

  public recordKill(attackerId: string | null, victimId: string, eventId?: string): boolean {
    if (eventId && !this.markKillEventSeen(eventId)) return false;
    if (attackerId && attackerId !== victimId) {
      const attacker = this.scores.get(attackerId);
      if (attacker) attacker.kills += 1;
    }
    const victim = this.scores.get(victimId);
    if (victim) victim.deaths += 1;
    return true;
  }

  public startCountdown(): void {
    this.phase = 'countdown';
    this.countdownLeft = COUNTDOWN_DURATION_SEC;
    this.timeLeft = MATCH_DURATION_SEC;
    this.seenKillEvents.clear();
    this.scores.forEach((s) => {
      s.kills = 0;
      s.deaths = 0;
    });
  }

  public cancelCountdown(): void {
    if (this.phase === 'countdown') {
      this.phase = 'lobby';
      this.countdownLeft = COUNTDOWN_DURATION_SEC;
    }
  }

  public startRound(): void {
    this.phase = 'playing';
    this.timeLeft = MATCH_DURATION_SEC;
    this.countdownLeft = 0;
    this.seenKillEvents.clear();
    this.scores.forEach((s) => {
      s.kills = 0;
      s.deaths = 0;
    });
  }

  public returnToLobby(): void {
    this.phase = 'lobby';
    this.countdownLeft = COUNTDOWN_DURATION_SEC;
    this.timeLeft = MATCH_DURATION_SEC;
  }

  public clearBots(): void {
    for (const [id, entry] of this.scores.entries()) {
      if (entry.isBot) this.scores.delete(id);
    }
  }

  /** Advances 10-second start countdown. Returns true when countdown hits 0. */
  public tickCountdown(dt: number): boolean {
    if (this.phase !== 'countdown') return false;
    this.countdownLeft = Math.max(0, this.countdownLeft - dt);
    if (this.countdownLeft <= 0) {
      this.phase = 'playing';
      return true;
    }
    return false;
  }

  /** Advances round timer. Returns true when round ends. */
  public tick(dt: number): boolean {
    if (this.phase !== 'playing') return false;
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    if (this.timeLeft <= 0) {
      this.phase = 'result';
      return true;
    }
    return false;
  }

  public getTeamKills(team: 'red' | 'blue'): number {
    let sum = 0;
    this.scores.forEach((s) => {
      if (s.team === team) sum += s.kills;
    });
    return sum;
  }

  public getSortedLeaderboard(): ScoreEntry[] {
    return Array.from(this.scores.values()).sort((a, b) => {
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (a.deaths !== b.deaths) return a.deaths - b.deaths;
      return a.name.localeCompare(b.name);
    });
  }

  public toSyncPayload(): ScoreSync[] {
    return this.getSortedLeaderboard().map((s) => ({
      id: s.id,
      n: s.name,
      c: s.charId,
      b: s.isBot,
      tm: s.team,
      k: s.kills,
      d: s.deaths,
    }));
  }

  public applySyncPayload(list: ScoreSync[], localId: string): void {
    const keepIds = new Set<string>([localId]);
    for (const item of list) {
      const mappedId = item.id === localId ? localId : item.id;
      keepIds.add(mappedId);
      const entry = this.ensureEntry(mappedId, item.n, item.c, item.b, item.tm ?? 'none');
      entry.kills = item.k;
      entry.deaths = item.d;
    }
    for (const id of Array.from(this.scores.keys())) {
      if (!keepIds.has(id)) this.scores.delete(id);
    }
  }
}
