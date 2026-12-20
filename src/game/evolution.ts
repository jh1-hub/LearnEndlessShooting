import {UpgradePatternId} from './types';

export const MAX_UNIT_LEVEL = 25;
export const MAX_SQUAD_UNITS = 4;
export const SQUAD_MAX_CORRECT = MAX_UNIT_LEVEL * MAX_SQUAD_UNITS; // 100

export const ALL_PATTERN_IDS: UpgradePatternId[] = [
  'missile_guard',
  'spread',
  'balance',
  'pierce',
];

export const PATTERN_META: Record<
  UpgradePatternId,
  {
    id: UpgradePatternId;
    name: string;
    role: string;
    summary: string;
    accent: string;
    secondary: string;
    shipHull: 'striker' | 'widowing' | 'vanguard' | 'lance';
  }
> = {
  missile_guard: {
    id: 'missile_guard',
    name: 'TYPE-A',
    role: 'ミサイル＆迎撃',
    summary: '上下ミサイルを次々増設し、迎撃オービットと多重クロスレーザーで制圧する防衛火力型。',
    accent: '#FBBF24',
    secondary: '#FB923C',
    shipHull: 'striker',
  },
  spread: {
    id: 'spread',
    name: 'TYPE-B',
    role: '拡散＆波動',
    summary: '7-Way拡散と三重リップル波動で画面全体を薙ぎ払う豪快な広範囲制圧型。',
    accent: '#34D399',
    secondary: '#818CF8',
    shipHull: 'widowing',
  },
  balance: {
    id: 'balance',
    name: 'TYPE-C',
    role: 'バランス＆ドローン',
    summary: 'ツイン・ドローン・ミサイル・極太レーザーをテンポよく揃える万能編隊型。',
    accent: '#22D3EE',
    secondary: '#67E8F9',
    shipHull: 'vanguard',
  },
  pierce: {
    id: 'pierce',
    name: 'TYPE-D',
    role: '貫通レーザー＆後方',
    summary: '初期は細レーザー単発へ切替、直後に主砲併用＆ギガレーザー3連・後方5-Wayへ覚醒。',
    accent: '#F43F5E',
    secondary: '#FB7185',
    shipHull: 'lance',
  },
};

export interface UnitLoadout {
  patternId: UpgradePatternId;
  level: number; // 1..25
  loopTier: number; // 0 before 100, 1+ for post-100 overdrive loops
  loopStep: number; // 0..24 inside loop

  // Base forward plasma
  normalEnabled: boolean;
  normalBarrels: number; // 1..4
  normalSpeed: number;
  normalRate: number; // shots/sec
  normalSize: number;
  normalPierce: number;
  normalDamage: number;
  normalTrail: boolean;

  // Spread angled shots (separate upper & lower for crisp steps)
  spreadUpCount: number; // 0..3
  spreadDownCount: number; // 0..3
  spreadAngleDeg: number;
  spreadSpeed: number;
  spreadSize: number;
  spreadDamage: number;
  spreadRate: number;

  // Twin parallel lasers/bolts
  twinPairs: number; // 0..2
  twinGap: number;
  twinSpeed: number;
  twinSize: number;
  twinRate: number;
  twinDamage: number;

  // Missiles (separate bottom & top counts)
  missileBottom: number; // 0..4
  missileTop: number; // 0..4
  missileSpeed: number;
  missileRate: number;
  missileBurst: number;
  missileHoming: boolean;
  missileDamage: number;

  // Orbiting interceptors
  orbitCount: number; // 0..6
  orbitRadius: number;
  orbitSpinSpeed: number;
  orbitFireEnabled: boolean;
  orbitFireRate: number;
  orbitSize: number;
  orbitDamage: number;

  // Cross sine twin laser
  crossPairs: number; // 0..2
  crossWidth: number;
  crossAmp: number;
  crossSpeed: number;
  crossRate: number;
  crossDamage: number;
  crossSingleMode: boolean;

  // Expanding ripple ring wave
  rippleCount: number; // 0..3
  rippleSpeed: number;
  rippleGrowRate: number;
  rippleThickness: number;
  rippleRate: number;
  rippleDamage: number;

  // Heavy piercing beam laser
  laserBeams: number; // 0..3
  laserWidth: number;
  laserSpeed: number;
  laserLen: number;
  laserRate: number;
  laserDamage: number;
  laserTrailGlow: boolean;
  laserColor: string;

  // Rear defense shot
  backCenter: boolean;
  backUpCount: number; // 0..2
  backDownCount: number; // 0..2
  backSpeed: number;
  backSize: number;
  backRate: number;
  backDamage: number;

  // Escort drones (orbit/follow sub-units)
  droneCount: number; // 0..4
  droneFireRate: number;
  droneBulletSize: number;
  droneDamage: number;
  droneMissileSync: boolean;
  droneLaserSync: boolean;

  // Visual tier modifiers
  accentColor: string;
  muzzleScale: number;
  auraLevel: number; // 0..4
  plumeScale: number;
  globalDamageMult: number;
  globalSpeedMult: number;
  energyShift: 'base' | 'bright' | 'gold' | 'crimson' | 'prism';
}

export interface EvolutionStepDef {
  shortTag: string;
  label: string;
  apply: (l: UnitLoadout) => void;
}

function makeBaseLoadout(patternId: UpgradePatternId): UnitLoadout {
  const meta = PATTERN_META[patternId];
  return {
    patternId,
    level: 1,
    loopTier: 0,
    loopStep: 0,
    normalEnabled: true,
    normalBarrels: 1,
    normalSpeed: 820,
    normalRate: 3.6,
    normalSize: 5.0,
    normalPierce: 0,
    normalDamage: 14,
    normalTrail: false,

    spreadUpCount: 0,
    spreadDownCount: 0,
    spreadAngleDeg: 15,
    spreadSpeed: 760,
    spreadSize: 5.2,
    spreadDamage: 11,
    spreadRate: 2.8,

    twinPairs: 0,
    twinGap: 14,
    twinSpeed: 880,
    twinSize: 5.0,
    twinRate: 3.4,
    twinDamage: 11,

    missileBottom: 0,
    missileTop: 0,
    missileSpeed: 520,
    missileRate: 1.25,
    missileBurst: 26,
    missileHoming: false,
    missileDamage: 20,

    orbitCount: 0,
    orbitRadius: 44,
    orbitSpinSpeed: 2.6,
    orbitFireEnabled: false,
    orbitFireRate: 1.35,
    orbitSize: 7.0,
    orbitDamage: 14,

    crossPairs: 0,
    crossWidth: 3.5,
    crossAmp: 24,
    crossSpeed: 700,
    crossRate: 2.0,
    crossDamage: 12,
    crossSingleMode: true,

    rippleCount: 0,
    rippleSpeed: 520,
    rippleGrowRate: 1.4,
    rippleThickness: 3.8,
    rippleRate: 1.35,
    rippleDamage: 18,

    laserBeams: 0,
    laserWidth: 4.5,
    laserSpeed: 1180,
    laserLen: 105,
    laserRate: 2.1,
    laserDamage: 28,
    laserTrailGlow: false,
    laserColor: '#F43F5E',

    backCenter: false,
    backUpCount: 0,
    backDownCount: 0,
    backSpeed: 740,
    backSize: 4.8,
    backRate: 2.6,
    backDamage: 14,

    droneCount: 0,
    droneFireRate: 2.0,
    droneBulletSize: 4.4,
    droneDamage: 11,
    droneMissileSync: false,
    droneLaserSync: false,

    accentColor: meta.accent,
    muzzleScale: 1,
    auraLevel: 0,
    plumeScale: 1,
    globalDamageMult: 1,
    globalSpeedMult: 1,
    energyShift: 'base',
  };
}

// 24 high-impact transitions (Lv.1 base -> Lv.25 MAX) per ship type.
// Players feel an unmistakable jump in firepower and visual spectacle on EVERY single answer!

const TYPE_A_STEPS: EvolutionStepDef[] = [
  {shortTag: 'MISSILE (LOW)', label: '下部ミサイル 1発装備', apply: (l) => { l.missileBottom = 1; l.muzzleScale += 0.15; }},
  {shortTag: 'MISSILE (UP) + SPD', label: '上部ミサイル追加 & 弾速UP', apply: (l) => { l.missileTop = 1; l.normalSpeed += 180; l.normalTrail = true; }},
  {shortTag: 'ORBIT +1', label: '迎撃オービット 1基展開', apply: (l) => { l.orbitCount = 1; l.orbitSpinSpeed += 0.8; }},
  {shortTag: 'CROSS (1)', label: '波形レーザー(細1本)装備', apply: (l) => { l.crossPairs = 1; l.crossSingleMode = true; }},
  {shortTag: 'MISSILE LOW+1', label: '下部ミサイル 2連装 & 飛翔加速', apply: (l) => { l.missileBottom = 2; l.missileSpeed += 160; l.plumeScale += 0.2; }},
  {shortTag: 'CROSS TWIN', label: 'クロスレーザー 交差2本化', apply: (l) => { l.crossSingleMode = false; l.crossWidth += 1.5; }},
  {shortTag: 'ORBIT +1 & FIRE', label: 'オービット 2基目 & 迎撃弾発射!', apply: (l) => { l.orbitCount = 2; l.orbitFireEnabled = true; }},
  {shortTag: 'MISSILE HOMING!', label: '上部2連装 & 追尾誘導化!', apply: (l) => { l.missileTop = 2; l.missileHoming = true; l.missileBurst += 14; }},
  {shortTag: 'NORMAL x2', label: '主砲 2連並列 & 連射大幅UP', apply: (l) => { l.normalBarrels = 2; l.normalRate += 1.3; }},
  {shortTag: 'DRONE +1 & AURA', label: '追従ドローン 1基目 & オーラ展開', apply: (l) => { l.droneCount = 1; l.auraLevel = 1; l.normalSize += 2.0; }},
  {shortTag: 'CROSS AMP+ & BURST', label: 'クロス大振幅 & ミサイル大爆風', apply: (l) => { l.crossAmp += 18; l.crossRate += 0.7; l.missileBurst += 18; l.missileDamage += 10; }},
  {shortTag: 'ORBIT +1', label: '迎撃オービット 3基目 & 範囲拡大', apply: (l) => { l.orbitCount = 3; l.orbitRadius += 12; l.orbitSize += 1.5; }},
  {shortTag: 'MISSILE x6!', label: 'ミサイル上下 3連装(計6発!)', apply: (l) => { l.missileBottom = 3; l.missileTop = 3; l.missileRate += 0.45; }},
  {shortTag: 'CROSS HIGH!', label: 'クロスレーザー 高出力化 & 大振幅', apply: (l) => { l.crossPairs = 1; l.crossSingleMode = false; l.crossWidth += 2.2; l.crossAmp += 10; l.crossDamage *= 1.85; }},
  {shortTag: 'NORMAL x3 & BRIGHT', label: '主砲 3連貫通 & 高輝度エネルギー', apply: (l) => { l.normalBarrels = 3; l.normalPierce = 1; l.energyShift = 'bright'; l.accentColor = '#FDE047'; }},
  {shortTag: 'DRONE +1 & SYNC', label: 'ドローン 2基目 & ミサイル同期射撃!', apply: (l) => { l.droneCount = 2; l.droneMissileSync = true; }},
  {shortTag: 'ORBIT +1', label: '迎撃オービット 4基目 & 連射UP', apply: (l) => { l.orbitCount = 4; l.orbitFireRate += 0.65; l.auraLevel = 2; }},
  {shortTag: 'MISSILE x8!', label: 'ミサイル上下 4連装(計8発!)', apply: (l) => { l.missileBottom = 4; l.missileTop = 4; l.missileSpeed += 140; }},
  {shortTag: 'CROSS MEGA', label: 'クロス極太 & 超高速連射', apply: (l) => { l.crossWidth += 2.6; l.crossSpeed += 220; l.crossRate += 0.7; l.crossDamage *= 1.2; }},
  {shortTag: 'DRONE +1 & NORM x4', label: 'ドローン 3基目 & 主砲4連化', apply: (l) => { l.droneCount = 3; l.normalBarrels = 4; l.normalRate += 1.0; }},
  {shortTag: 'ORBIT x6 GOLD', label: 'オービット6基完成 & 黄金プラズマ!', apply: (l) => { l.orbitCount = 6; l.orbitSpinSpeed += 1.4; l.energyShift = 'gold'; l.accentColor = '#FACC15'; l.auraLevel = 3; }},
  {shortTag: 'DRONE x4 RAPID', label: 'ドローン4基完成 & 超高速連射', apply: (l) => { l.droneCount = 4; l.droneFireRate += 1.3; l.droneBulletSize += 2.0; }},
  {shortTag: 'BURST TITAN', label: 'ミサイル超広域爆風 & 威力激増', apply: (l) => { l.missileBurst += 26; l.missileDamage += 18; l.missileRate += 0.5; }},
  {shortTag: 'TYPE-A MAX!', label: 'TYPE-A 最終覚醒完了!', apply: (l) => { l.auraLevel = 4; l.plumeScale += 0.45; l.globalDamageMult *= 1.45; l.globalSpeedMult *= 1.2; l.energyShift = 'prism'; l.accentColor = '#FDE047'; }},
];

const TYPE_B_STEPS: EvolutionStepDef[] = [
  {shortTag: 'ANGLE UP +1', label: '斜め上ショット 1本追加', apply: (l) => { l.spreadUpCount = 1; l.normalTrail = true; }},
  {shortTag: '3-WAY SHOT!', label: '斜め下追加(3-Way完成) & 弾速UP', apply: (l) => { l.spreadDownCount = 1; l.normalSpeed += 180; l.spreadSpeed += 160; }},
  {shortTag: 'RIPPLE WAVE!', label: 'リップル波動弾 装備', apply: (l) => { l.rippleCount = 1; l.rippleGrowRate += 0.4; }},
  {shortTag: 'BULLET SIZE+', label: '全弾ビッグサイズ化 & 連射UP', apply: (l) => { l.normalSize += 2.2; l.spreadSize += 2.4; l.normalRate += 1.0; l.spreadRate += 0.9; }},
  {shortTag: '5-WAY SHOT!', label: '斜め上下 2本目(5-Way!)', apply: (l) => { l.spreadUpCount = 2; l.spreadDownCount = 2; l.spreadAngleDeg += 3; }},
  {shortTag: 'RIPPLE x2!', label: 'リップル 二重リング化 & 太さUP', apply: (l) => { l.rippleCount = 2; l.rippleThickness += 2.4; l.rippleDamage += 8; }},
  {shortTag: 'DRONE +1', label: '追従ドローン 1基目配備', apply: (l) => { l.droneCount = 1; l.droneBulletSize += 1.6; }},
  {shortTag: 'NORMAL x2 & RATE+', label: '中央主砲 2連化 & 高速連射', apply: (l) => { l.normalBarrels = 2; l.rippleRate += 0.45; l.muzzleScale += 0.25; }},
  {shortTag: '7-WAY SHOT!', label: '斜め上下 3本目(7-Way!)', apply: (l) => { l.spreadUpCount = 3; l.spreadDownCount = 3; l.spreadAngleDeg += 3; }},
  {shortTag: 'AURA I & SIZE+', label: 'エメラルドオーラ & 弾サイズさらに拡大', apply: (l) => { l.auraLevel = 1; l.spreadSize += 2.6; l.normalSize += 2.0; }},
  {shortTag: 'DRONE +1', label: '追従ドローン 2基目配備', apply: (l) => { l.droneCount = 2; l.droneDamage += 6; }},
  {shortTag: 'RIPPLE GROW+', label: '波動リング超拡大 & 弾速UP', apply: (l) => { l.rippleGrowRate += 0.9; l.rippleSpeed += 180; }},
  {shortTag: 'RIPPLE x3!', label: 'リップル 三重リング展開!', apply: (l) => { l.rippleCount = 3; l.rippleThickness += 2.8; }},
  {shortTag: 'PIERCE & NORMAL x3', label: '中央3連化 & 全拡散 貫通付与', apply: (l) => { l.normalBarrels = 3; l.normalPierce = 1; l.auraLevel = 2; }},
  {shortTag: 'ENERGY BRIGHT', label: '兵装エネルギー高輝度化', apply: (l) => { l.energyShift = 'bright'; l.accentColor = '#6EE7B7'; l.spreadRate += 1.0; }},
  {shortTag: 'DRONE +1 & SYNC', label: 'ドローン 3基目 & レーザー同期!', apply: (l) => { l.droneCount = 3; l.droneLaserSync = true; }},
  {shortTag: 'BULLET MEGA', label: '超大型プラズマ拡散弾', apply: (l) => { l.spreadSize += 2.8; l.normalSize += 2.2; l.spreadDamage += 8; }},
  {shortTag: 'RIPPLE RATE+', label: '波動弾 ハイペース連射', apply: (l) => { l.rippleRate += 0.55; l.rippleDamage += 14; }},
  {shortTag: 'NORMAL x4', label: '中央主砲 4連ストリーム', apply: (l) => { l.normalBarrels = 4; l.normalRate += 1.0; }},
  {shortTag: 'DRONE x4', label: '追従ドローン 4基完成', apply: (l) => { l.droneCount = 4; l.droneFireRate += 1.0; }},
  {shortTag: 'ENERGY GOLD', label: '黄金波動エネルギー覚醒!', apply: (l) => { l.energyShift = 'gold'; l.accentColor = '#FDE047'; l.auraLevel = 3; }},
  {shortTag: 'PIERCE Lv2', label: '貫通力強化 & 拡散弾超高速化', apply: (l) => { l.normalPierce = 2; l.spreadSpeed += 200; l.globalSpeedMult *= 1.15; }},
  {shortTag: 'RIPPLE TITAN', label: '極大波動リング完成', apply: (l) => { l.rippleGrowRate += 1.0; l.rippleThickness += 3.5; l.rippleDamage += 22; }},
  {shortTag: 'TYPE-B MAX!', label: 'TYPE-B 最終覚醒完了!', apply: (l) => { l.auraLevel = 4; l.plumeScale += 0.45; l.globalDamageMult *= 1.45; l.energyShift = 'prism'; l.accentColor = '#34D399'; }},
];

const TYPE_C_STEPS: EvolutionStepDef[] = [
  {shortTag: 'TWIN SHOT!', label: 'ツインショット(並列2発)装備', apply: (l) => { l.twinPairs = 1; l.normalTrail = true; }},
  {shortTag: 'DRONE +1', label: '追従ドローン 1基目配備', apply: (l) => { l.droneCount = 1; l.normalSpeed += 170; l.twinSpeed += 180; }},
  {shortTag: 'MISSILE (LOW)', label: '下部ミサイル 1発装備', apply: (l) => { l.missileBottom = 1; }},
  {shortTag: 'MISSILE (UP)', label: '上部ミサイル 1発追加', apply: (l) => { l.missileTop = 1; l.twinRate += 1.0; }},
  {shortTag: 'LASER (OFF NORM)', label: '細レーザー切替（主砲一時解除）', apply: (l) => { l.laserBeams = 1; l.laserWidth = 4.2; l.laserColor = '#22D3EE'; l.normalEnabled = false; }},
  {shortTag: 'LASER WIDTH Lv2', label: 'レーザー太さUP & 弾速延長', apply: (l) => { l.laserWidth += 4.2; l.laserSpeed += 300; l.laserLen += 55; }},
  {shortTag: 'NORMAL BACK!', label: 'ノーマル主砲 併用復活!', apply: (l) => { l.normalEnabled = true; l.normalBarrels = 1; l.muzzleScale += 0.25; }},
  {shortTag: 'DRONE +1', label: '追従ドローン 2基目配備', apply: (l) => { l.droneCount = 2; l.droneFireRate += 0.7; }},
  {shortTag: 'TWIN x2 (QUAD!)', label: 'クアッドツイン(並列4発!)', apply: (l) => { l.twinPairs = 2; l.twinSize += 2.2; }},
  {shortTag: 'MISSILE x4 HOMING', label: 'ミサイル上下2連 & 追尾誘導!', apply: (l) => { l.missileBottom = 2; l.missileTop = 2; l.missileHoming = true; l.auraLevel = 1; }},
  {shortTag: 'LASER WIDTH Lv3', label: 'レーザー極太 Lv3 & 残光強化', apply: (l) => { l.laserWidth += 5.5; l.laserTrailGlow = true; l.laserDamage += 14; }},
  {shortTag: 'DRONE +1', label: '追従ドローン 3基目配備', apply: (l) => { l.droneCount = 3; l.droneBulletSize += 2.4; }},
  {shortTag: 'NORMAL x2 & RATE+', label: '主砲 2連化 & レーザー連射UP', apply: (l) => { l.normalBarrels = 2; l.laserRate += 0.7; }},
  {shortTag: 'LASER x2!', label: 'ツイン極太レーザー展開!', apply: (l) => { l.laserBeams = 2; l.auraLevel = 2; }},
  {shortTag: 'DRONE LASER SYNC', label: 'ドローン レーザー同期射撃!', apply: (l) => { l.droneLaserSync = true; l.energyShift = 'bright'; l.accentColor = '#67E8F9'; }},
  {shortTag: 'MISSILE x6!', label: 'ミサイル上下 3連装(計6発!)', apply: (l) => { l.missileBottom = 3; l.missileTop = 3; l.missileSpeed += 180; }},
  {shortTag: 'DRONE x4', label: '追従ドローン 4基完成', apply: (l) => { l.droneCount = 4; }},
  {shortTag: 'DRONE MISSILE', label: 'ドローン ミサイル同期追加!', apply: (l) => { l.droneMissileSync = true; l.missileBurst += 20; }},
  {shortTag: 'NORMAL x3 & PIERCE', label: '主砲 3連貫通化', apply: (l) => { l.normalBarrels = 3; l.normalPierce = 1; }},
  {shortTag: 'LASER x3!', label: 'トリプル極太レーザー展開!', apply: (l) => { l.laserBeams = 3; l.laserWidth += 4.8; }},
  {shortTag: 'ORBIT +2 GOLD', label: '支援オービット2基 & 黄金覚醒!', apply: (l) => { l.orbitCount = 2; l.orbitFireEnabled = true; l.energyShift = 'gold'; l.accentColor = '#FDE047'; l.auraLevel = 3; }},
  {shortTag: 'NORMAL x4 & TWIN+', label: '主砲 4連化 & ツイン高出力', apply: (l) => { l.normalBarrels = 4; l.twinSize += 2.6; l.twinRate += 1.0; }},
  {shortTag: 'DRONE OVER', label: 'ドローン超高速斉射 & 大爆風', apply: (l) => { l.droneFireRate += 1.2; l.missileRate += 0.55; l.missileDamage += 16; }},
  {shortTag: 'TYPE-C MAX!', label: 'TYPE-C 最終覚醒完了!', apply: (l) => { l.auraLevel = 4; l.plumeScale += 0.45; l.globalDamageMult *= 1.45; l.globalSpeedMult *= 1.2; l.energyShift = 'prism'; l.accentColor = '#22D3EE'; }},
];

const TYPE_D_STEPS: EvolutionStepDef[] = [
  {shortTag: 'LASER (OFF NORM)', label: '細レーザー切替（主砲一時解除）', apply: (l) => { l.laserBeams = 1; l.laserWidth = 3.8; l.laserColor = '#F43F5E'; l.normalEnabled = false; l.laserRate = 2.4; }},
  {shortTag: 'LASER SPEED+ & LEN', label: 'レーザー超高速 & 長射程化', apply: (l) => { l.laserSpeed += 340; l.laserLen += 65; l.laserRate += 0.6; }},
  {shortTag: 'BACK SHOT (1)', label: '後方ショット 1発装備 & 連射UP', apply: (l) => { l.backCenter = true; l.backSpeed += 220; l.muzzleScale += 0.25; }},
  {shortTag: 'NORMAL BACK! + Lv2', label: '主砲併用復活! & レーザー太さLv2', apply: (l) => { l.normalEnabled = true; l.normalTrail = true; l.laserWidth += 4.2; l.laserDamage += 12; }},
  {shortTag: 'BACK 3-WAY!', label: '後方ショット 3-Way完成', apply: (l) => { l.backUpCount = 1; l.backDownCount = 1; l.backSize += 1.8; }},
  {shortTag: 'TWIN SHOT!', label: 'ツインショット併用', apply: (l) => { l.twinPairs = 1; l.twinSpeed += 180; }},
  {shortTag: 'LASER Lv3 & GLOW', label: 'レーザー極太 Lv3 & 残光火花', apply: (l) => { l.laserWidth += 5.5; l.laserTrailGlow = true; l.laserDamage += 18; }},
  {shortTag: 'DRONE +1 (LASER)', label: 'レーザー支援ドローン 1基目', apply: (l) => { l.droneCount = 1; l.droneLaserSync = true; l.auraLevel = 1; }},
  {shortTag: 'LASER x2!', label: 'ツイン極太レーザー化!', apply: (l) => { l.laserBeams = 2; l.laserRate += 0.65; }},
  {shortTag: 'BACK 5-WAY!', label: '後方ショット 5-Way完成!', apply: (l) => { l.backUpCount = 2; l.backDownCount = 2; l.backRate += 0.9; }},
  {shortTag: 'NORMAL x2 & TWIN+', label: '主砲 2連化 & ツイン拡大', apply: (l) => { l.normalBarrels = 2; l.twinSize += 2.2; l.normalSpeed += 200; }},
  {shortTag: 'DRONE +1', label: 'レーザー支援ドローン 2基目', apply: (l) => { l.droneCount = 2; l.droneFireRate += 0.6; }},
  {shortTag: 'LASER Lv4 MEGA', label: 'レーザー超極太 Lv4', apply: (l) => { l.laserWidth += 6.5; l.laserLen += 75; l.laserDamage += 24; l.auraLevel = 2; }},
  {shortTag: 'TWIN x2 (QUAD!)', label: 'クアッドツイン(並列4発!)', apply: (l) => { l.twinPairs = 2; l.energyShift = 'bright'; l.laserColor = '#FB7185'; l.accentColor = '#FDA4AF'; }},
  {shortTag: 'PIERCE & NORMAL x3', label: '主砲 3連貫通化', apply: (l) => { l.normalBarrels = 3; l.normalPierce = 2; }},
  {shortTag: 'CROSS LASER!', label: '交差レーザー 補助展開', apply: (l) => { l.crossPairs = 1; l.crossSingleMode = false; l.crossWidth += 1.6; }},
  {shortTag: 'DRONE +1', label: 'レーザー支援ドローン 3基目', apply: (l) => { l.droneCount = 3; }},
  {shortTag: 'LASER x3!', label: 'トリプルメガレーザー展開!', apply: (l) => { l.laserBeams = 3; l.laserRate += 0.7; }},
  {shortTag: 'BACK OVER', label: '後方5-Way 巨大弾 & 超高速化', apply: (l) => { l.backSize += 3.0; l.backSpeed += 240; l.backDamage += 14; }},
  {shortTag: 'GOLD CRIMSON!', label: '黄金紅蓮ビーム覚醒!', apply: (l) => { l.energyShift = 'gold'; l.laserColor = '#F59E0B'; l.accentColor = '#FDE047'; l.auraLevel = 3; }},
  {shortTag: 'DRONE x4 RAPID', label: '支援ドローン4基完成 & 高速連射', apply: (l) => { l.droneCount = 4; l.droneFireRate += 1.2; }},
  {shortTag: 'NORMAL x4 & CROSS+', label: '主砲4連 & クロス高出力化', apply: (l) => { l.normalBarrels = 4; l.crossPairs = 1; l.crossSingleMode = false; l.crossWidth += 2.2; l.crossDamage *= 1.8; }},
  {shortTag: 'GIGA LASER!', label: 'ギガレーザー超極太化', apply: (l) => { l.laserWidth += 7.0; l.laserLen += 90; l.laserDamage += 30; }},
  {shortTag: 'TYPE-D MAX!', label: 'TYPE-D 最終覚醒完了!', apply: (l) => { l.auraLevel = 4; l.plumeScale += 0.45; l.globalDamageMult *= 1.5; l.globalSpeedMult *= 1.22; l.energyShift = 'prism'; l.laserColor = '#F43F5E'; l.accentColor = '#FB7185'; }},
];

export const EVOLUTION_STEPS: Record<UpgradePatternId, EvolutionStepDef[]> = {
  missile_guard: TYPE_A_STEPS,
  spread: TYPE_B_STEPS,
  balance: TYPE_C_STEPS,
  pierce: TYPE_D_STEPS,
};

export function getSquadOrder(mainPatternId: UpgradePatternId): UpgradePatternId[] {
  return [
    mainPatternId,
    ...ALL_PATTERN_IDS.filter((id) => id !== mainPatternId),
  ];
}

export interface SquadUnitState {
  slotIndex: number; // 0 = Main, 1..3 = Option wingmen
  patternId: UpgradePatternId;
  level: number; // 1..25
  isMain: boolean;
  isMax: boolean;
  loadout: UnitLoadout;
}

export interface SquadSnapshot {
  totalCorrect: number;
  loopTier: number; // 0 before 100, 1 for 100..124, 2 for 125..149, ...
  loopStep: number; // 0..24
  units: SquadUnitState[];
  activeSlotIndex: number;
  nextUpgradeLabel: string;
  nextUpgradeTag: string;
}

const LOOP_PALETTES: Array<{shift: UnitLoadout['energyShift']; laser: string; accent: string; name: string}> = [
  {shift: 'gold', laser: '#FACC15', accent: '#FDE047', name: 'GOLDEN'},
  {shift: 'crimson', laser: '#F43F5E', accent: '#FB7185', name: 'CRIMSON'},
  {shift: 'bright', laser: '#A78BFA', accent: '#C4B5FD', name: 'HYPER VIOLET'},
  {shift: 'prism', laser: '#22D3EE', accent: '#67E8F9', name: 'PRISM'},
];

export function computeUnitLoadout(
  patternId: UpgradePatternId,
  level: number,
  loopTier = 0,
  loopStep = 0,
): UnitLoadout {
  const clamped = Math.max(1, Math.min(MAX_UNIT_LEVEL, Math.floor(level)));
  const loadout = makeBaseLoadout(patternId);
  const steps = EVOLUTION_STEPS[patternId];
  const count = Math.min(steps.length, clamped - 1);
  for (let i = 0; i < count; i++) {
    steps[i].apply(loadout);
  }
  loadout.level = clamped;
  loadout.loopTier = loopTier;
  loadout.loopStep = loopStep;

  if (loopTier > 0) {
    const pal = LOOP_PALETTES[(loopTier - 1) % LOOP_PALETTES.length];
    const totalLoopAnswers = (loopTier - 1) * MAX_UNIT_LEVEL + loopStep;
    const dmgScale =
      Math.pow(1.09, Math.min(totalLoopAnswers, 50)) *
      (1 + Math.max(0, totalLoopAnswers - 50) * 0.12);
    loadout.globalDamageMult *= dmgScale;
    loadout.globalSpeedMult *= Math.min(1.9, 1 + totalLoopAnswers * 0.015);
    loadout.muzzleScale += Math.min(0.9, totalLoopAnswers * 0.03);
    loadout.auraLevel = 4;
    loadout.energyShift = pal.shift;
    loadout.accentColor = pal.accent;
    loadout.laserColor = pal.laser;
  }

  return loadout;
}

export function computeSquadSnapshot(
  mainPatternId: UpgradePatternId,
  totalCorrect: number,
): SquadSnapshot {
  const safeCorrect = Math.max(0, Math.floor(totalCorrect));
  const order = getSquadOrder(mainPatternId);
  const units: SquadUnitState[] = [];

  const isLoop = safeCorrect >= SQUAD_MAX_CORRECT;
  const loopTier = isLoop
    ? Math.floor((safeCorrect - SQUAD_MAX_CORRECT) / MAX_UNIT_LEVEL) + 1
    : 0;
  const loopStep = isLoop
    ? (safeCorrect - SQUAD_MAX_CORRECT) % MAX_UNIT_LEVEL
    : 0;

  for (let slot = 0; slot < MAX_SQUAD_UNITS; slot++) {
    const threshold = slot * MAX_UNIT_LEVEL;
    if (slot === 0 || safeCorrect >= threshold) {
      const unitLv = isLoop
        ? MAX_UNIT_LEVEL
        : Math.min(MAX_UNIT_LEVEL, safeCorrect - threshold + 1);
      const patternId = order[slot];
      const loadout = computeUnitLoadout(patternId, unitLv, loopTier, loopStep);
      units.push({
        slotIndex: slot,
        patternId,
        level: unitLv,
        isMain: slot === 0,
        isMax: unitLv >= MAX_UNIT_LEVEL,
        loadout,
      });
    }
  }

  let activeSlotIndex = Math.min(
    MAX_SQUAD_UNITS - 1,
    Math.floor(safeCorrect / MAX_UNIT_LEVEL),
  );
  let nextUpgradeLabel = '';
  let nextUpgradeTag = '';

  if (isLoop) {
    activeSlotIndex = 0;
    const pal = LOOP_PALETTES[loopTier % LOOP_PALETTES.length];
    const nextStep = loopStep + 1;
    if (nextStep >= MAX_UNIT_LEVEL) {
      nextUpgradeTag = `LOOP ${loopTier + 1}`;
      nextUpgradeLabel = `全機 OVERDRIVE ${pal.name} 進化`;
    } else {
      nextUpgradeTag = `OVER +${nextStep}`;
      nextUpgradeLabel = `全編隊 出力強化（LOOP ${loopTier} · +${nextStep}）`;
    }
  } else {
    const nextCorrect = safeCorrect + 1;
    if (
      nextCorrect === MAX_UNIT_LEVEL ||
      nextCorrect === MAX_UNIT_LEVEL * 2 ||
      nextCorrect === MAX_UNIT_LEVEL * 3
    ) {
      const nextSlot = Math.floor(nextCorrect / MAX_UNIT_LEVEL);
      const nextPat = order[nextSlot];
      nextUpgradeTag = `OPT-${nextSlot} JOIN!`;
      nextUpgradeLabel = `僚機 ${PATTERN_META[nextPat].name}（${PATTERN_META[nextPat].role}）追加`;
    } else if (nextCorrect >= SQUAD_MAX_CORRECT) {
      const pal = LOOP_PALETTES[0];
      nextUpgradeTag = 'LOOP 1!';
      nextUpgradeLabel = `全機 OVERDRIVE ${pal.name} 進化`;
    } else {
      const unitSlot = Math.max(0, Math.min(MAX_SQUAD_UNITS - 1, Math.floor(nextCorrect / MAX_UNIT_LEVEL)));
      const pat = order[unitSlot];
      const stepIdx = (nextCorrect % MAX_UNIT_LEVEL) - 1;
      const step = EVOLUTION_STEPS[pat][Math.max(0, Math.min(MAX_UNIT_LEVEL - 2, stepIdx))];
      const prefix = unitSlot === 0 ? '' : `OPT-${unitSlot} `;
      nextUpgradeTag = `${prefix}${step.shortTag}`;
      nextUpgradeLabel = `${prefix}${step.label}`;
    }
  }

  return {
    totalCorrect: safeCorrect,
    loopTier,
    loopStep,
    units,
    activeSlotIndex,
    nextUpgradeLabel,
    nextUpgradeTag,
  };
}

export interface UpgradeEventInfo {
  slotIndex: number;
  patternId: UpgradePatternId;
  shortTag: string;
  label: string;
  isNewWingman: boolean;
  isLoopTierUp: boolean;
  isUnitMaxed: boolean;
}

export function describeAchievedUpgrade(
  mainPatternId: UpgradePatternId,
  newTotalCorrect: number,
): UpgradeEventInfo {
  const order = getSquadOrder(mainPatternId);

  if (newTotalCorrect >= SQUAD_MAX_CORRECT) {
    const offset = newTotalCorrect - SQUAD_MAX_CORRECT;
    const loopTier = Math.floor(offset / MAX_UNIT_LEVEL) + 1;
    const loopStep = offset % MAX_UNIT_LEVEL;
    const pal = LOOP_PALETTES[(loopTier - 1) % LOOP_PALETTES.length];
    if (loopStep === 0) {
      return {
        slotIndex: 0,
        patternId: mainPatternId,
        shortTag: `LOOP ${loopTier}!`,
        label: `OVERDRIVE LOOP ${loopTier}（${pal.name}）発動！`,
        isNewWingman: false,
        isLoopTierUp: true,
        isUnitMaxed: true,
      };
    }
    return {
      slotIndex: 0,
      patternId: mainPatternId,
      shortTag: `OVER +${loopStep}`,
      label: `全編隊 出力強化（LOOP ${loopTier} · 威力+9%）`,
      isNewWingman: false,
      isLoopTierUp: false,
      isUnitMaxed: false,
    };
  }

  if (
    newTotalCorrect === MAX_UNIT_LEVEL ||
    newTotalCorrect === MAX_UNIT_LEVEL * 2 ||
    newTotalCorrect === MAX_UNIT_LEVEL * 3
  ) {
    const slot = Math.floor(newTotalCorrect / MAX_UNIT_LEVEL);
    const pat = order[slot];
    return {
      slotIndex: slot,
      patternId: pat,
      shortTag: `OPT-${slot} ${PATTERN_META[pat].name}!`,
      label: `僚機 ${PATTERN_META[pat].name}（${PATTERN_META[pat].role}）が編隊に合流！`,
      isNewWingman: true,
      isLoopTierUp: false,
      isUnitMaxed: false,
    };
  }

  const slot = Math.max(0, Math.min(MAX_SQUAD_UNITS - 1, Math.floor(newTotalCorrect / MAX_UNIT_LEVEL)));
  const pat = order[slot];
  const stepIdx = (newTotalCorrect % MAX_UNIT_LEVEL) - 1;
  const clampedStepIdx = Math.max(0, Math.min(MAX_UNIT_LEVEL - 2, stepIdx));
  const step = EVOLUTION_STEPS[pat][clampedStepIdx];
  const prefix = slot === 0 ? '' : `OPT-${slot} `;
  return {
    slotIndex: slot,
    patternId: pat,
    shortTag: `${prefix}${step.shortTag}`,
    label: `${prefix}${step.label}`,
    isNewWingman: false,
    isLoopTierUp: false,
    isUnitMaxed: (newTotalCorrect + 1) % MAX_UNIT_LEVEL === 0,
  };
}
