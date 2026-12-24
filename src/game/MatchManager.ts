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

export const MATCH_DURATION_SEC = 180; // 3-minute party match!

export function formatMatchClock(seconds: number): string {
  const clamped = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export class MatchManager {
  public phase: MatchPhase = 'lobby';
  public timeLeft = MATCH_DURATION_SEC;
  private readonly scores = new Map<string, ScoreEntry>();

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

  public recordKill(attackerId: string | null, victimId: string): void {
    if (attackerId && attackerId !== victimId) {
      const attacker = this.scores.get(attackerId);
      if (attacker) attacker.kills += 1;
    }
    const victim = this.scores.get(victimId);
    if (victim) victim.deaths += 1;
  }

  public startRound(): void {
    this.phase = 'playing';
    this.timeLeft = MATCH_DURATION_SEC;
    this.scores.forEach((s) => {
      s.kills = 0;
      s.deaths = 0;
    });
  }

  public clearBots(): void {
    for (const [id, entry] of this.scores.entries()) {
      if (entry.isBot) this.scores.delete(id);
    }
  }

  /** Advances round timer (called by Host or solo mode). Returns true when round ends. */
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
