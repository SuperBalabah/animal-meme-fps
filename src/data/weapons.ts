export type FireMode = 'hitscan' | 'projectile' | 'aoe';
export type StatusEffectType = 'none' | 'slow_staple' | 'plunger_blind' | 'coffee_jitter';

export interface WeaponConfig {
  id: string;
  name: string;
  shortName: string;
  accentColor: string;
  fireMode: FireMode;
  damage: number;
  fireRateMs: number; // 射擊間隔（毫秒）
  magSize: number; // 彈匣容量
  reloadMs: number; // 換彈時間（毫秒）
  projectileSpeed?: number;
  pellets?: number; // 散彈顆數
  spreadRad: number; // 散佈弧度
  knockback: number; // 命中擊退力道
  selfRecoilKick: number; // 自身鏡頭後座力
  aoeRadius?: number;
  gravityScale?: number; // 投射物重力倍率（0 = 直線）
  statusEffect: StatusEffectType;
  statusDurationMs?: number;
  sfxType: string;
  /** Local muzzle tip offset relative to the viewmodel weapon mesh origin. */
  muzzleLocalOffset: [number, number, number];
  killFeedVerb: string; // 擊殺播報搞笑動詞
  killFeedTail: string; // 擊殺播報結尾
}

export const WEAPONS: WeaponConfig[] = [
  {
    id: 'duck_bazooka',
    name: '小黃鴨火箭筒',
    shortName: '小黃鴨',
    accentColor: '#ffd43b',
    fireMode: 'aoe',
    damage: 58,
    fireRateMs: 920,
    magSize: 4,
    reloadMs: 1650,
    projectileSpeed: 24,
    spreadRad: 0.012,
    knockback: 18,
    selfRecoilKick: 0.06,
    aoeRadius: 4.8,
    gravityScale: 0.35,
    statusEffect: 'none',
    sfxType: 'duck',
    muzzleLocalOffset: [0, 0.01, -0.7],
    killFeedVerb: '用尖叫小黃鴨把',
    killFeedTail: '炸上天了',
  },
  {
    id: 'stapler_smg',
    name: '釘書機衝鋒槍',
    shortName: '釘書機',
    accentColor: '#4dabf7',
    fireMode: 'hitscan',
    damage: 11,
    fireRateMs: 105,
    magSize: 28,
    reloadMs: 1150,
    spreadRad: 0.032,
    knockback: 2.2,
    selfRecoilKick: 0.012,
    statusEffect: 'slow_staple',
    statusDurationMs: 600,
    sfxType: 'stapler',
    muzzleLocalOffset: [0, 0.015, -0.46],
    killFeedVerb: '把',
    killFeedTail: '釘成了一疊待審文件',
  },
  {
    id: 'megaphone_shotgun',
    name: '大聲公散彈槍',
    shortName: '大聲公',
    accentColor: '#ff6b6b',
    fireMode: 'hitscan',
    damage: 10,
    pellets: 8,
    fireRateMs: 740,
    magSize: 6,
    reloadMs: 1350,
    spreadRad: 0.11,
    knockback: 3.4, // per pellet -> massive blast up close!
    selfRecoilKick: 0.055,
    statusEffect: 'none',
    sfxType: 'megaphone',
    muzzleLocalOffset: [0, 0, -0.63],
    killFeedVerb: '用大聲公把',
    killFeedTail: '吼到懷疑人生',
  },
  {
    id: 'plunger_sniper',
    name: '馬桶吸盤狙擊槍',
    shortName: '馬桶吸盤',
    accentColor: '#e03131',
    fireMode: 'projectile',
    damage: 66,
    fireRateMs: 1080,
    magSize: 5,
    reloadMs: 1550,
    projectileSpeed: 54,
    spreadRad: 0.004,
    knockback: 9,
    selfRecoilKick: 0.048,
    gravityScale: 0.08,
    statusEffect: 'plunger_blind',
    statusDurationMs: 2000,
    sfxType: 'plunger',
    muzzleLocalOffset: [0, 0.01, -0.84],
    killFeedVerb: '精準疏通了',
    killFeedTail: '的天靈蓋',
  },
  {
    id: 'coffee_launcher',
    name: '過勞咖啡杯榴彈砲',
    shortName: '過勞咖啡',
    accentColor: '#8d5524',
    fireMode: 'aoe',
    damage: 34,
    fireRateMs: 820,
    magSize: 5,
    reloadMs: 1500,
    projectileSpeed: 19,
    spreadRad: 0.018,
    knockback: 7,
    selfRecoilKick: 0.032,
    aoeRadius: 4.2,
    gravityScale: 1.0,
    statusEffect: 'coffee_jitter',
    statusDurationMs: 3000,
    sfxType: 'coffee',
    muzzleLocalOffset: [0, 0, -0.63],
    killFeedVerb: '強迫',
    killFeedTail: '加班喝完最後一杯美式',
  },
];

export function formatKillFeed(attacker: string, victim: string, weapon: WeaponConfig): string {
  return `${attacker} ${weapon.killFeedVerb} ${victim} ${weapon.killFeedTail}`;
}
