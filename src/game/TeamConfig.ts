import { CHARACTERS, type CharacterId } from '../data/characters';

export type TeamId = 'none' | 'red' | 'blue';
export type GameMode = 'team' | 'ffa';
export type SlotKind = 'open' | 'ai' | 'player';

export interface LobbySlot {
  index: number; // 0..2 = red, 3..5 = blue
  team: 'red' | 'blue';
  kind: SlotKind;
  ownerId: string | null; // peerId or localId when kind === 'player'
  ownerName: string;
  charId: CharacterId;
}

export const TEAM_COLORS = {
  red: '#ff5c4d',
  blue: '#339af0',
  none: '#ffd43b',
} as const;

export const TEAM_LABELS = {
  red: '紅隊',
  blue: '藍隊',
  none: '混戰',
} as const;

export function getTeamColor(team: TeamId): string {
  return TEAM_COLORS[team];
}

export function getTeamLabel(team: TeamId): string {
  return TEAM_LABELS[team];
}

export function createDefaultSlots(
  localId: string,
  localName: string,
  localCharId: CharacterId
): LobbySlot[] {
  const botChars: CharacterId[] = CHARACTERS.map((c) => c.id).filter((id) => id !== localCharId);
  const pickBotChar = (n: number): CharacterId => botChars[n % botChars.length] ?? 'sheep';

  return [
    { index: 0, team: 'red', kind: 'player', ownerId: localId, ownerName: localName, charId: localCharId },
    { index: 1, team: 'red', kind: 'ai', ownerId: null, ownerName: '', charId: pickBotChar(0) },
    { index: 2, team: 'red', kind: 'ai', ownerId: null, ownerName: '', charId: pickBotChar(1) },
    { index: 3, team: 'blue', kind: 'ai', ownerId: null, ownerName: '', charId: pickBotChar(2) },
    { index: 4, team: 'blue', kind: 'ai', ownerId: null, ownerName: '', charId: pickBotChar(3) },
    { index: 5, team: 'blue', kind: 'ai', ownerId: null, ownerName: '', charId: pickBotChar(0) },
  ];
}

export function cycleCharacterId(current: CharacterId): CharacterId {
  const idx = CHARACTERS.findIndex((c) => c.id === current);
  return CHARACTERS[(idx + 1) % CHARACTERS.length].id;
}
