export type CharacterId = 'sheep' | 'capybara' | 'panda' | 'rb_bangs' | 'leather_ceo';

export interface SkillSlotMeta {
  id: string;
  name: string;
  description: string;
  cooldownSec: number;
}

export interface CharacterConfig {
  id: CharacterId;
  name: string;
  tagline: string;
  accentColor: string;
  bodyColor: string;
  handColor: string;
  sleeveColor: string;
  badgeEmoji: string;
  /** Optional Y rotation offset (rad) for external GLB models that do not face +Z. */
  rotationOffsetY?: number;
  skill: SkillSlotMeta;
}

export const CHARACTERS: CharacterConfig[] = [
  {
    id: 'sheep',
    name: '咩咩羊',
    tagline: '蓬鬆捲毛＋戰術領巾',
    accentColor: '#6b8e23',
    bodyColor: '#f6f3eb',
    handColor: '#f4efe6',
    sleeveColor: '#5d7b2f',
    badgeEmoji: '🐑',
    skill: {
      id: 'wool_shield',
      name: '羊毛緩衝盾',
      description: '反彈一發子彈並爆出超響咩叫',
      cooldownSec: 12,
    },
  },
  {
    id: 'capybara',
    name: '泡澡卡皮巴拉',
    tagline: '死魚眼＋頭頂白毛巾',
    accentColor: '#7fb3d5',
    bodyColor: '#9b6f47',
    handColor: '#8d623d',
    sleeveColor: '#e8f1f5',
    badgeEmoji: 'Cap',
    skill: {
      id: 'onsen_field',
      name: '溫泉領域',
      description: '3 秒內免疫擊退與減速',
      cooldownSec: 16,
    },
  },
  {
    id: 'panda',
    name: '厭世熊貓',
    tagline: '黑眼圈圓耳＋戰術腰包',
    accentColor: '#2ec4b6',
    bodyColor: '#f5f5f5',
    handColor: '#252830',
    sleeveColor: '#1f2430',
    badgeEmoji: '🐼',
    skill: {
      id: 'bamboo_slam',
      name: '竹筍重擊',
      description: '近距離拍飛對手並造成短暫僵直',
      cooldownSec: 10,
    },
  },
  {
    id: 'rb_bangs',
    name: '喔啊啊欸欸',
    tagline: '誇張大斜劉海＋復古襯衫',
    accentColor: '#c0392b',
    bodyColor: '#f3d2b3',
    handColor: '#efc8a4',
    sleeveColor: '#8e2c3e',
    badgeEmoji: '🎤',
    skill: {
      id: 'riff_wave',
      name: '轉音震波',
      description: '高音轉音干擾敵人準星＋微擊退',
      cooldownSec: 14,
    },
  },
  {
    id: 'leather_ceo',
    name: '日久見仁勳',
    tagline: '黑色拉鍊皮衣＋銀髮眼鏡',
    accentColor: '#76b900',
    bodyColor: '#1e2126',
    handColor: '#e9c6a5',
    sleeveColor: '#1a1d22',
    badgeEmoji: '🧥',
    skill: {
      id: 'keynote_beam',
      name: '發表會光束',
      description: '短暫高射速與微幅增傷 Buff',
      cooldownSec: 18,
    },
  },
];

// Clean fallback display marker for capybara since older fonts vary on emoji
CHARACTERS[1].badgeEmoji = '♨️';

export function getCharacterById(id: CharacterId): CharacterConfig {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}
