import React, {useEffect, useImperativeHandle, useRef} from 'react';
import {COURSES, ENEMIES} from './data';
import {
  computeSquadSnapshot,
  describeAchievedUpgrade,
  PATTERN_META,
  UnitLoadout,
} from './evolution';
import {synthAudio} from './sound';
import {
  BossShape,
  CourseId,
  EnemyTypeId,
  GameSettings,
  GameState,
  UpgradePatternId,
} from './types';

export const BATTLE_W = 1280;
export const BATTLE_H = 720;

export interface AutoBattleHandle {
  resetRun: (patternId: UpgradePatternId, courseId: CourseId) => void;
  applyCorrectUpgrade: (
    newTotalCorrect: number,
    remainingSec?: number,
    timeLimitSec?: number,
  ) => number;
  notifyQuestionStart: () => void;
  triggerMissAttack: (remainingShieldAfterHit: number) => void;
  startEndingSequence: () => void;
  finishEndingSequence: () => void;
}

export interface BattleTelemetry {
  score: number;
  enemiesDefeated: number;
  combo: number;
  bossActive: boolean;
  bossName: string;
  bossHp: number;
  bossMaxHp: number;
}

interface AutoBattleCanvasProps {
  gameState: GameState;
  patternId: UpgradePatternId;
  courseId: CourseId;
  totalCorrect: number;
  shield: number;
  maxShield: number;
  settings: GameSettings;
  isDemo?: boolean;
  demoLevel?: number;
  revengeMode?: boolean;
  endingActive?: boolean;
  combatTopFraction?: number; // 0..0.5 fraction of screen height reserved visually for top translucent quiz
  onTelemetry: (data: BattleTelemetry) => void;
  onFatalDestroyed: () => void;
  onPierceImpact?: (remainingShield: number) => void;
  battleRef: React.MutableRefObject<AutoBattleHandle | null>;
}

interface PlayerBullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  originY: number;
  radius: number;
  damage: number;
  color: string;
  kind: 'normal' | 'spread' | 'twin' | 'missile' | 'cross' | 'ripple' | 'laser' | 'back' | 'drone';
  age: number;
  maxAge: number;
  pierce: number;
  hitIds: Set<number>;
  growRate?: number;
  beamLen?: number;
  beamWidth?: number;
  crossAmp?: number;
  crossSign?: number;
  homing?: boolean;
  burstRadius?: number;
  trail?: boolean;
  phase?: number;
  crossTailSec?: number;
}

interface EnemyBullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  isPiercing: boolean;
  targetShieldAfter?: number;
  age: number;
  color: string;
  kind?: 'orb' | 'missile' | 'ring' | 'beam';
  homing?: boolean;
  beamLen?: number;
  beamWidth?: number;
  growRate?: number;
}

type BattleEnemyKind =
  | EnemyTypeId
  | 'spinner'
  | 'sniper'
  | 'splitter'
  | 'carrier'
  | 'laser_frigate'
  | 'swarm_hive'
  | 'shield_aegis'
  | 'bomber';
type EnemyMovePattern = 'sine' | 'swoop_dive' | 'hover_strafe' | 'loop_arc' | 'dash_burst' | 'ribbon';

interface Enemy {
  id: number;
  type: EnemyTypeId;
  kind: BattleEnemyKind;
  movePattern: EnemyMovePattern;
  x: number;
  y: number;
  baseY: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  radius: number;
  age: number;
  fireTimer: number;
  flashTimer: number;
  color: string;
  accent: string;
  scoreValue: number;
  amp: number;
  freq: number;
  phase: number;
  stopX: number;
  aimAngle: number;
  chargeTimer: number;
  beamTimer: number;
  spinAngle: number;
  specialTimer: number;
  splitCount: number;
  tier: number;
  isElite: boolean;
  warpTimer: number;
  dashed?: boolean;
}

interface Boss {
  id: number;
  name: string;
  shape: BossShape;
  tier: number;
  x: number;
  y: number;
  targetX: number;
  hp: number;
  maxHp: number;
  radius: number;
  age: number;
  fireTimer: number;
  flashTimer: number;
  accent: string;
  dyingTimer: number;
  burstAccum: number;
  phaseTimer: number;
  patternIdx: number;
  spiralAngle: number;
  chargeTimer: number;
  beamTimer: number;
  bobPhase: number;
  bobSpeed: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  ring?: boolean;
  shard?: boolean;
  rot?: number;
  vrot?: number;
  grow?: number;
}

interface FloatingCallout {
  x: number;
  y: number;
  text: string;
  sub?: string;
  color: string;
  life: number;
  maxLife: number;
  big?: boolean;
}

interface UnitRuntime {
  slotIndex: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  tilt: number;
  warpTimer: number; // >0 when newly joined
  pulseTimer: number; // >0 when upgraded
  orbitAngle: number;
  timers: {
    normal: number;
    spread: number;
    twin: number;
    missile: number;
    orbit: number;
    cross: number;
    ripple: number;
    laser: number;
    back: number;
    drone: number;
  };
  dronePos: Array<{x: number; y: number}>;
}

const MAX_PLAYER_BULLETS = 180;
const MAX_ENEMY_BULLETS = 96;
const MAX_ENEMIES = 20;
const MAX_PARTICLES = 150;
const MAX_CALLOUTS = 8;
const PLAYER_HIT_RADIUS = 32;

function getThreatTier(effectiveCorrect: number): number {
  if (effectiveCorrect >= 85) return 4;
  if (effectiveCorrect >= 55) return 3;
  if (effectiveCorrect >= 30) return 2;
  if (effectiveCorrect >= 15) return 1;
  return 0;
}

interface EnemyBand {
  min: number;
  ideal: number;
  max: number;
}

function getEnemyBand(effectiveCorrect: number): EnemyBand {
  if (effectiveCorrect < 4) return {min: 1, ideal: 2.5, max: 5};
  if (effectiveCorrect < 9) return {min: 2, ideal: 4.0, max: 7};
  if (effectiveCorrect < 18) return {min: 3, ideal: 5.5, max: 9};
  if (effectiveCorrect < 35) return {min: 4, ideal: 7.5, max: 12};
  if (effectiveCorrect < 65) return {min: 5, ideal: 9.0, max: 15};
  return {min: 6, ideal: 10.5, max: 17};
}

function getBaseWaveInterval(effectiveCorrect: number): number {
  if (effectiveCorrect < 4) return 2.9;
  if (effectiveCorrect < 9) return 2.4;
  if (effectiveCorrect < 18) return 1.95;
  if (effectiveCorrect < 35) return 1.55;
  if (effectiveCorrect < 65) return 1.25;
  return 1.02;
}

function makeUnitRuntime(slotIndex: number, startX: number, startY: number, isWarp = false): UnitRuntime {
  return {
    slotIndex,
    x: isWarp ? -60 : startX,
    y: startY,
    vx: 0,
    vy: 0,
    tilt: 0,
    warpTimer: isWarp ? 0.9 : 0,
    pulseTimer: isWarp ? 1.1 : 0,
    orbitAngle: slotIndex * 1.4,
    timers: {
      normal: 0,
      spread: 0.08,
      twin: 0.04,
      missile: 0.25,
      orbit: 0.4,
      cross: 0.15,
      ripple: 0.2,
      laser: 0.1,
      back: 0.22,
      drone: 0.18,
    },
    dronePos: [
      {x: startX - 38, y: startY - 40},
      {x: startX - 38, y: startY + 40},
      {x: startX - 66, y: startY - 72},
      {x: startX - 66, y: startY + 72},
    ],
  };
}

function getFormationOffset(slotIndex: number): {dx: number; dy: number} {
  switch (slotIndex) {
    case 0:
      return {dx: 0, dy: 0};
    case 1:
      return {dx: -68, dy: -66};
    case 2:
      return {dx: -68, dy: 66};
    case 3:
      return {dx: -116, dy: 0};
    default:
      return {dx: -70, dy: 0};
  }
}

function shiftColorForEnergy(base: string, shift: UnitLoadout['energyShift']): string {
  switch (shift) {
    case 'gold':
      return '#FDE047';
    case 'crimson':
      return '#FB7185';
    case 'prism':
      return '#E0F2FE';
    case 'bright':
      return '#FFFFFF';
    default:
      return base;
  }
}

function getWingmanScale(slotIndex: number): number {
  return slotIndex === 0 ? 1.0 : 0.68;
}

function drawShipHull(
  ctx: CanvasRenderingContext2D,
  hull: 'striker' | 'widowing' | 'vanguard' | 'lance',
  accent: string,
  secondary: string,
  scale: number,
  auraLevel: number,
  plumeScale: number,
  time: number,
  isFlashWhite = false,
  simpleAura = false,
) {
  ctx.save();
  ctx.scale(scale, scale);

  // Power Aura rings around hull
  if (auraLevel >= 1) {
    const pulse = 0.85 + Math.sin(time * (4 + auraLevel * 1.5)) * 0.15;
    const auraRadius = Math.max(12, (30 + auraLevel * 6) * pulse);
    const alpha = Math.min(0.45, 0.12 + auraLevel * 0.08);
    if (simpleAura) {
      ctx.fillStyle = `${accent}${Math.round(alpha * 115).toString(16).padStart(2, '0')}`;
      ctx.beginPath();
      ctx.arc(0, 0, auraRadius * 0.9, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const grad = ctx.createRadialGradient(0, 0, 8, 0, 0, auraRadius);
      grad.addColorStop(0, `${accent}${Math.round(alpha * 255).toString(16).padStart(2, '0')}`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, auraRadius, 0, Math.PI * 2);
      ctx.fill();
    }
    if (auraLevel >= 3) {
      ctx.strokeStyle = `${accent}88`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(-2, 0, auraRadius * 0.95, auraRadius * 0.62, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Thruster Flame
  const flicker = 0.86 + Math.sin(time * 42) * 0.18;
  const flameLen = Math.max(8, (20 + Math.min(3.5, plumeScale) * 14) * flicker);
  const flameGrad = ctx.createLinearGradient(-18, 0, -18 - flameLen, 0);
  flameGrad.addColorStop(0, '#FFFFFF');
  flameGrad.addColorStop(0.35, accent);
  flameGrad.addColorStop(1, 'rgba(14,165,233,0)');
  ctx.fillStyle = flameGrad;
  ctx.beginPath();
  ctx.moveTo(-16, -6);
  ctx.lineTo(-18 - flameLen, 0);
  ctx.lineTo(-16, 6);
  ctx.closePath();
  ctx.fill();

  const bodyFill = isFlashWhite ? '#FFFFFF' : '#0F172A';
  const strokeCol = isFlashWhite ? '#FFFFFF' : accent;

  ctx.lineJoin = 'round';
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = strokeCol;
  ctx.fillStyle = bodyFill;

  if (hull === 'striker') {
    // Bulky armored missile striker silhouette
    ctx.beginPath();
    ctx.moveTo(28, 0);
    ctx.lineTo(10, -10);
    ctx.lineTo(-8, -19);
    ctx.lineTo(-22, -16);
    ctx.lineTo(-16, -6);
    ctx.lineTo(-20, 0);
    ctx.lineTo(-16, 6);
    ctx.lineTo(-22, 16);
    ctx.lineTo(-8, 19);
    ctx.lineTo(10, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Missile wing pods
    ctx.fillStyle = secondary;
    ctx.fillRect(-10, -17, 11, 4.5);
    ctx.fillRect(-10, 12.5, 11, 4.5);
  } else if (hull === 'widowing') {
    // Swept forward-broad wing wave craft
    ctx.beginPath();
    ctx.moveTo(26, 0);
    ctx.lineTo(8, -9);
    ctx.lineTo(-4, -22);
    ctx.lineTo(-18, -18);
    ctx.lineTo(-12, -5);
    ctx.lineTo(-20, 0);
    ctx.lineTo(-12, 5);
    ctx.lineTo(-18, 18);
    ctx.lineTo(-4, 22);
    ctx.lineTo(8, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = secondary;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(6, -8);
    ctx.lineTo(-6, -19);
    ctx.moveTo(6, 8);
    ctx.lineTo(-6, 19);
    ctx.stroke();
  } else if (hull === 'lance') {
    // Long needle laser sniper interceptor
    ctx.beginPath();
    ctx.moveTo(35, 0);
    ctx.lineTo(8, -7);
    ctx.lineTo(-12, -16);
    ctx.lineTo(-24, -10);
    ctx.lineTo(-15, -3);
    ctx.lineTo(-20, 0);
    ctx.lineTo(-15, 3);
    ctx.lineTo(-24, 10);
    ctx.lineTo(-12, 16);
    ctx.lineTo(8, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Nose rail barrel
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(36, 0);
    ctx.stroke();
  } else {
    // Classic sharp ARROW-01 vanguard
    ctx.beginPath();
    ctx.moveTo(30, 0);
    ctx.lineTo(4, -10);
    ctx.lineTo(-14, -17);
    ctx.lineTo(-20, -10);
    ctx.lineTo(-13, 0);
    ctx.lineTo(-20, 10);
    ctx.lineTo(-14, 17);
    ctx.lineTo(4, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Glowing canopy cockpit
  ctx.fillStyle = isFlashWhite ? '#FFFFFF' : '#E0F2FE';
  ctx.beginPath();
  ctx.ellipse(6, 0, 8, 3.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.restore();
}

function drawBossShape(
  ctx: CanvasRenderingContext2D,
  boss: Boss,
) {
  ctx.save();
  ctx.translate(boss.x, boss.y);
  const flash = boss.flashTimer > 0;
  const tier = Math.max(1, boss.tier);
  const trimColor = tier >= 5 ? '#FDE047' : tier >= 4 ? '#FB7185' : boss.accent;
  const enraged = boss.hp < boss.maxHp * 0.55;

  // Rear thruster exhaust plumes (1 at MK-1 -> 3 at MK-2+ -> 5 wide flaring at MK-4+)
  const plumeCount = tier >= 4 ? 5 : tier >= 2 ? 3 : 1;
  const plumeOffsets =
    plumeCount === 5
      ? [-48, -24, 0, 24, 48]
      : plumeCount === 3
        ? [-28, 0, 28]
        : [0];
  for (let pIdx = 0; pIdx < plumeOffsets.length; pIdx++) {
    const py = plumeOffsets[pIdx];
    const isCenter = py === 0;
    const flick = 0.85 + Math.sin(boss.age * 38 + pIdx * 1.7) * 0.18;
    const pLen = (isCenter ? 46 : 32) * (1 + Math.min(0.65, (tier - 1) * 0.15)) * flick;
    const pH = isCenter ? 13 : 8;
    const fg = ctx.createLinearGradient(58, py, 58 + pLen, py);
    fg.addColorStop(0, '#FFFFFF');
    fg.addColorStop(0.35, trimColor);
    fg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(56, py - pH);
    ctx.lineTo(58 + pLen, py);
    ctx.lineTo(56, py + pH);
    ctx.closePath();
    ctx.fill();
  }

  // MK-2+ Escalating power aura behind hull
  if (tier >= 2) {
    const auraR = boss.radius + 18 + Math.min(28, (tier - 1) * 6) + Math.sin(boss.age * 5) * 6;
    const g = ctx.createRadialGradient(0, 0, boss.radius * 0.35, 0, 0, auraR);
    g.addColorStop(0, `${trimColor}${tier >= 4 ? '44' : '2E'}`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, auraR, 0, Math.PI * 2);
    ctx.fill();
  }

  // MK-5+ Outer armored wing sponsons widening the dreadnought silhouette
  if (tier >= 5) {
    ctx.fillStyle = flash ? '#FFFFFF' : '#0F172A';
    ctx.strokeStyle = flash ? '#FFFFFF' : trimColor;
    ctx.lineWidth = 2.6;
    for (const sg of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(-48, sg * 62);
      ctx.lineTo(28, sg * 86);
      ctx.lineTo(74, sg * 76);
      ctx.lineTo(56, sg * 48);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FDE047';
      ctx.fillRect(-10, sg * 70 - 3, 44, 6);
      ctx.fillStyle = flash ? '#FFFFFF' : '#0F172A';
    }
  }

  // Base hull chassis
  ctx.fillStyle = flash ? '#FFFFFF' : '#131A2D';
  ctx.strokeStyle = flash ? '#FFFFFF' : boss.accent;
  ctx.lineWidth = 3;

  if (boss.shape === 'cruiser') {
    ctx.beginPath();
    ctx.moveTo(-78, 0);
    ctx.lineTo(-42, -52);
    ctx.lineTo(36, -62);
    ctx.lineTo(74, -26);
    ctx.lineTo(74, 26);
    ctx.lineTo(36, 62);
    ctx.lineTo(-42, 52);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (boss.shape === 'dreadnought') {
    ctx.beginPath();
    ctx.moveTo(-74, -24);
    ctx.lineTo(-34, -24);
    ctx.lineTo(-34, -58);
    ctx.lineTo(68, -58);
    ctx.lineTo(68, 58);
    ctx.lineTo(-34, 58);
    ctx.lineTo(-34, 24);
    ctx.lineTo(-74, 24);
    ctx.lineTo(-54, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (boss.shape === 'mantis') {
    ctx.beginPath();
    ctx.moveTo(-84, -54);
    ctx.lineTo(-10, -28);
    ctx.lineTo(66, -48);
    ctx.lineTo(42, 0);
    ctx.lineTo(66, 48);
    ctx.lineTo(-10, 28);
    ctx.lineTo(-84, 54);
    ctx.lineTo(-44, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // citadel
    ctx.beginPath();
    ctx.moveTo(-70, 0);
    ctx.lineTo(-36, -54);
    ctx.lineTo(36, -54);
    ctx.lineTo(70, 0);
    ctx.lineTo(36, 54);
    ctx.lineTo(-36, 54);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // MK-2+ Twin forward heavy railgun pods with glowing muzzle tips
  if (tier >= 2) {
    for (const sg of [-1, 1]) {
      ctx.fillStyle = flash ? '#FFFFFF' : '#0F172A';
      ctx.strokeStyle = flash ? '#FFFFFF' : trimColor;
      ctx.lineWidth = 2.2;
      ctx.fillRect(-76, sg * 32 - 7, 56, 14);
      ctx.strokeRect(-76, sg * 32 - 7, 56, 14);
      // Glowing rail muzzle
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-84, sg * 32 - 3, 12, 6);
      ctx.fillStyle = trimColor;
      ctx.fillRect(-52, sg * 32 - 2.5, 22, 5);
    }
  }

  // MK-3+ Armored shoulder missile racks + glowing armor energy chevrons
  if (tier >= 3) {
    const rackGlow = 0.55 + Math.sin(boss.age * 8) * 0.45;
    for (const sg of [-1, 1]) {
      ctx.fillStyle = flash ? '#FFFFFF' : '#1E293B';
      ctx.strokeStyle = '#FB923C';
      ctx.lineWidth = 2;
      ctx.fillRect(-18, sg * 54 - 11, 52, 22);
      ctx.strokeRect(-18, sg * 54 - 11, 52, 22);
      for (let m = 0; m < 4; m++) {
        ctx.fillStyle = m % 2 === 0 ? `rgba(251,146,60,${0.6 + rackGlow * 0.4})` : '#FDE047';
        ctx.beginPath();
        ctx.arc(-8 + m * 12, sg * 54, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      // Diagonal hull energy chevrons
      ctx.strokeStyle = `${trimColor}CC`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(8, sg * 24);
      ctx.lineTo(28, sg * 40);
      ctx.moveTo(26, sg * 20);
      ctx.lineTo(44, sg * 36);
      ctx.stroke();
    }
  }

  // MK-4+ Twin wingtip secondary forward plasma lances & dorsal crown crest
  if (tier >= 4) {
    for (const sg of [-1, 1]) {
      ctx.fillStyle = flash ? '#FFFFFF' : '#0F172A';
      ctx.strokeStyle = flash ? '#FFFFFF' : trimColor;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-104, sg * 56);
      ctx.lineTo(-32, sg * 48);
      ctx.lineTo(-32, sg * 64);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(-98, sg * 56, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // Glowing dorsal reactor fin
    ctx.strokeStyle = trimColor;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(42, -16);
    ctx.lineTo(64, 0);
    ctx.lineTo(42, 16);
    ctx.closePath();
    ctx.stroke();
  }

  // Rotating shield halo ring (dual counter-rotating rings on MK-4+ or when enraged!)
  if (enraged || tier >= 4) {
    ctx.save();
    ctx.rotate(boss.age * 1.35);
    ctx.strokeStyle = `${boss.accent}88`;
    ctx.lineWidth = 2.4;
    ctx.setLineDash([18, 12]);
    ctx.beginPath();
    ctx.arc(0, 0, boss.radius + 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  if (tier >= 4 || (tier >= 3 && enraged)) {
    ctx.save();
    ctx.rotate(-boss.age * 1.85);
    ctx.strokeStyle = `${trimColor}AA`;
    ctx.lineWidth = 2.6;
    ctx.setLineDash([12, 16]);
    ctx.beginPath();
    ctx.arc(0, 0, boss.radius + 32, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Orbiting wing sub-turret satellites (2 at MK-2, 3 at MK-3, 4 at MK-4, up to 6 at MK-5+)
  if (tier >= 2) {
    const subCount = tier >= 5 ? 6 : tier >= 4 ? 4 : tier >= 3 ? 3 : 2;
    const rx = boss.radius + 30 + (tier >= 5 ? 12 : 0);
    const ry = boss.radius + 18 + (tier >= 5 ? 10 : 0);
    for (let sIdx = 0; sIdx < subCount; sIdx++) {
      const ang = boss.age * 1.05 + (sIdx * Math.PI * 2) / subCount;
      const sx = Math.cos(ang) * rx;
      const sy = Math.sin(ang) * ry;
      // Energy tether connecting satellites to main core on MK-3+
      if (tier >= 3) {
        ctx.strokeStyle = `${trimColor}44`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-18, 0);
        ctx.lineTo(sx, sy);
        ctx.stroke();
      }
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = trimColor;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(sx, sy, tier >= 5 ? 11 : 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Forward mini-barrel on armed satellites
      if (tier >= 3) {
        ctx.fillStyle = trimColor;
        ctx.fillRect(sx - 16, sy - 2.5, 10, 5);
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(sx, sy, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Hyper Beam charge telegraph & massive plasma cannon (+ twin wing beams on MK-4+!)
  if (boss.chargeTimer > 0) {
    const ratio = 1 - Math.min(1, boss.chargeTimer / 1.0);
    ctx.save();
    ctx.strokeStyle = `rgba(251,113,133,${0.28 + ratio * 0.65})`;
    ctx.lineWidth = 2 + ratio * 5;
    ctx.setLineDash([16, 10]);
    ctx.beginPath();
    ctx.moveTo(-54, 0);
    ctx.lineTo(-1250, 0);
    ctx.stroke();
    if (tier >= 4) {
      ctx.lineWidth = 1.4 + ratio * 2.6;
      for (const sg of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(-98, sg * 56);
        ctx.lineTo(-1250, sg * 56);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(-54, 0, 8 + ratio * 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (boss.beamTimer > 0) {
    const pulseW = 24 + Math.sin(boss.age * 45) * 6;
    ctx.save();
    ctx.fillStyle = 'rgba(244,63,94,0.34)';
    ctx.fillRect(-1300, -pulseW * 1.4, 1250, pulseW * 2.8);
    ctx.fillStyle = boss.accent;
    ctx.fillRect(-1300, -pulseW * 0.72, 1250, pulseW * 1.44);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-1300, -pulseW * 0.3, 1250, pulseW * 0.6);
    ctx.beginPath();
    ctx.arc(-54, 0, pulseW * 0.9, 0, Math.PI * 2);
    ctx.fill();

    if (tier >= 4) {
      const sideW = 8 + Math.sin(boss.age * 52) * 2.5;
      for (const sg of [-1, 1]) {
        ctx.fillStyle = `${trimColor}44`;
        ctx.fillRect(-1300, sg * 56 - sideW * 1.8, 1205, sideW * 3.6);
        ctx.fillStyle = trimColor;
        ctx.fillRect(-1300, sg * 56 - sideW * 0.9, 1205, sideW * 1.8);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(-1300, sg * 56 - sideW * 0.38, 1205, sideW * 0.76);
      }
    }
    ctx.restore();
  }

  // Pulsing core (+ golden omega crown ring on MK-5+)
  const pulse = 1 + Math.sin(boss.age * 7) * 0.14;
  ctx.fillStyle = flash ? '#FFFFFF' : boss.accent;
  ctx.beginPath();
  ctx.arc(-18, 0, 17 * pulse, 0, Math.PI * 2);
  ctx.fill();
  if (tier >= 5) {
    ctx.strokeStyle = '#FDE047';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(-18, 0, 24 * pulse, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(-18, 0, 7 * pulse, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawEnemy(ctx: CanvasRenderingContext2D, en: Enemy, time: number) {
  ctx.save();
  ctx.translate(en.x, en.y);
  const flash = en.flashTimer > 0;
  const fillCol = flash ? '#FFFFFF' : '#131C30';
  const strokeCol = flash ? '#FFFFFF' : en.color;
  const coreCol = flash ? '#FFFFFF' : en.accent;
  const r = en.radius;

  ctx.lineJoin = 'round';
  ctx.lineWidth = 2.1;
  ctx.fillStyle = fillCol;
  ctx.strokeStyle = strokeCol;

  switch (en.kind) {
    case 'drone': {
      // Tri-wing agile scout
      const flame = 6 + Math.sin(time * 36 + en.id) * 3;
      ctx.fillStyle = `${en.color}AA`;
      ctx.beginPath();
      ctx.moveTo(r * 0.7, -4);
      ctx.lineTo(r * 0.7 + flame, 0);
      ctx.lineTo(r * 0.7, 4);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.moveTo(-r, 0);
      ctx.lineTo(r * 0.15, -r * 0.92);
      ctx.lineTo(r * 0.85, -r * 0.35);
      ctx.lineTo(r * 0.45, 0);
      ctx.lineTo(r * 0.85, r * 0.35);
      ctx.lineTo(r * 0.15, r * 0.92);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = coreCol;
      ctx.beginPath();
      ctx.arc(-r * 0.15, 0, Math.max(3.5, r * 0.28), 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'interceptor': {
      // Swept forward delta jet with afterburner
      const flame = 10 + Math.sin(time * 42 + en.id) * 4;
      ctx.fillStyle = '#FB7185';
      ctx.beginPath();
      ctx.moveTo(r * 0.9, -4);
      ctx.lineTo(r * 0.9 + flame, 0);
      ctx.lineTo(r * 0.9, 4);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.moveTo(-r * 1.18, 0);
      ctx.lineTo(r * 0.35, -r * 0.42);
      ctx.lineTo(r * 0.88, -r * 0.95);
      ctx.lineTo(r * 0.62, -r * 0.18);
      ctx.lineTo(r * 0.95, 0);
      ctx.lineTo(r * 0.62, r * 0.18);
      ctx.lineTo(r * 0.88, r * 0.95);
      ctx.lineTo(r * 0.35, r * 0.42);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = coreCol;
      ctx.beginPath();
      ctx.ellipse(-r * 0.25, 0, r * 0.32, r * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'heli': {
      // Armored combat gunship with spinning top rotor blades
      ctx.beginPath();
      ctx.moveTo(-r * 0.9, 2);
      ctx.lineTo(-r * 0.45, -r * 0.52);
      ctx.lineTo(r * 0.42, -r * 0.46);
      ctx.lineTo(r * 1.2, -r * 0.18);
      ctx.lineTo(r * 1.2, r * 0.08);
      ctx.lineTo(r * 0.46, r * 0.14);
      ctx.lineTo(r * 0.25, r * 0.56);
      ctx.lineTo(-r * 0.55, r * 0.52);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Cockpit visor
      ctx.fillStyle = coreCol;
      ctx.beginPath();
      ctx.moveTo(-r * 0.72, 0);
      ctx.lineTo(-r * 0.3, -r * 0.3);
      ctx.lineTo(-r * 0.1, -r * 0.3);
      ctx.lineTo(-r * 0.22, r * 0.16);
      ctx.closePath();
      ctx.fill();

      // Rocket pod
      ctx.fillStyle = strokeCol;
      ctx.fillRect(-r * 0.22, r * 0.42, r * 0.55, r * 0.22);

      // Spinning main rotor blur & blade
      const bladeSpan = r * 1.25 * Math.abs(Math.cos(en.spinAngle));
      ctx.strokeStyle = flash ? '#FFFFFF' : '#E2E8F0';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.48);
      ctx.lineTo(0, -r * 0.72);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-bladeSpan, -r * 0.74);
      ctx.lineTo(bladeSpan, -r * 0.74);
      ctx.stroke();
      break;
    }

    case 'turret': {
      // Octagonal turret chassis with rotating cannon tracking the player
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Rotating barrel
      ctx.save();
      ctx.rotate(en.aimAngle);
      ctx.fillStyle = strokeCol;
      ctx.fillRect(0, -4.5, r * 1.15, 9);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(r * 0.85, -2.5, r * 0.28, 5);
      ctx.restore();

      ctx.fillStyle = coreCol;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.36, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'insect': {
      // Bio-mechanical wasp with fluttering energy wings
      const flap = Math.sin(time * 28 + en.id * 1.3);
      ctx.save();
      ctx.fillStyle = `${en.accent}55`;
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.ellipse(r * 0.12, -r * (0.65 + flap * 0.22), r * 0.62, r * 0.28, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(r * 0.12, r * (0.65 + flap * 0.22), r * 0.62, r * 0.28, 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Segmented body
      ctx.fillStyle = fillCol;
      ctx.strokeStyle = strokeCol;
      ctx.beginPath();
      ctx.ellipse(r * 0.35, 0, r * 0.55, r * 0.32, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-r * 0.42, 0, r * 0.44, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = coreCol;
      ctx.beginPath();
      ctx.arc(-r * 0.56, -r * 0.12, r * 0.15, 0, Math.PI * 2);
      ctx.arc(-r * 0.56, r * 0.12, r * 0.15, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'spinner': {
      // Rotating 4-blade ring satellite
      ctx.save();
      ctx.rotate(en.spinAngle);
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.66, 0, Math.PI * 2);
      ctx.stroke();
      for (let k = 0; k < 4; k++) {
        ctx.rotate(Math.PI / 2);
        ctx.fillStyle = fillCol;
        ctx.beginPath();
        ctx.moveTo(r * 0.45, -5);
        ctx.lineTo(r * 1.15, 0);
        ctx.lineTo(r * 0.45, 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();

      ctx.fillStyle = coreCol;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.32, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'sniper': {
      // Faint telegraph laser sightline while charging!
      if (en.chargeTimer > 0) {
        ctx.save();
        ctx.rotate(en.aimAngle);
        const alpha = 0.22 + (1 - Math.min(1, en.chargeTimer / 0.85)) * 0.45;
        ctx.strokeStyle = `rgba(251,113,133,${alpha})`;
        ctx.lineWidth = en.chargeTimer < 0.22 ? 2.4 : 1.2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.moveTo(r * 0.8, 0);
        ctx.lineTo(1050, 0);
        ctx.stroke();
        ctx.restore();
      }

      // Elongated twin-prong railgun craft
      ctx.beginPath();
      ctx.moveTo(-r * 1.3, -6);
      ctx.lineTo(-r * 0.3, -6);
      ctx.lineTo(r * 0.2, -r * 0.68);
      ctx.lineTo(r * 0.95, -r * 0.44);
      ctx.lineTo(r * 0.72, 0);
      ctx.lineTo(r * 0.95, r * 0.44);
      ctx.lineTo(r * 0.2, r * 0.68);
      ctx.lineTo(-r * 0.3, 6);
      ctx.lineTo(-r * 1.3, 6);
      ctx.lineTo(-r * 1.0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = en.chargeTimer > 0 ? '#FFFFFF' : coreCol;
      ctx.beginPath();
      ctx.arc(-r * 0.15, 0, en.chargeTimer > 0 ? r * 0.34 : r * 0.24, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'splitter': {
      // Twin-core crystalline prism (splits into mini-drones when destroyed!)
      const pulse = 1 + Math.sin(time * 9 + en.id) * 0.12;
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.05);
      ctx.lineTo(r * 0.92, 0);
      ctx.lineTo(0, r * 1.05);
      ctx.lineTo(-r * 0.92, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Split seam line
      ctx.strokeStyle = `${en.accent}AA`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-r * 0.72, 0);
      ctx.lineTo(r * 0.72, 0);
      ctx.stroke();

      // Twin internal glowing cores
      ctx.fillStyle = coreCol;
      ctx.beginPath();
      ctx.arc(0, -r * 0.34, r * 0.22 * pulse, 0, Math.PI * 2);
      ctx.arc(0, r * 0.34, r * 0.22 * pulse, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'carrier': {
      // Heavy boxy hangar carrier that deploys mini-drones
      ctx.beginPath();
      ctx.moveTo(-r * 0.95, -r * 0.62);
      ctx.lineTo(r * 0.7, -r * 0.72);
      ctx.lineTo(r * 1.05, -r * 0.32);
      ctx.lineTo(r * 1.05, r * 0.32);
      ctx.lineTo(r * 0.7, r * 0.72);
      ctx.lineTo(-r * 0.95, r * 0.62);
      ctx.lineTo(-r * 0.75, r * 0.28);
      ctx.lineTo(-r * 0.75, -r * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Glowing launch bay opening
      ctx.fillStyle = `${en.accent}99`;
      ctx.fillRect(-r * 0.88, -r * 0.22, r * 0.42, r * 0.44);

      // Hull stripe
      ctx.strokeStyle = `${en.accent}66`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-r * 0.2, -r * 0.56);
      ctx.lineTo(r * 0.55, -r * 0.56);
      ctx.moveTo(-r * 0.2, r * 0.56);
      ctx.lineTo(r * 0.55, r * 0.56);
      ctx.stroke();
      break;
    }

    case 'laser_frigate': {
      // Telegraph sightline or thick firing plasma beam!
      if (en.chargeTimer > 0) {
        const ratio = 1 - Math.min(1, en.chargeTimer / 0.9);
        ctx.save();
        ctx.strokeStyle = `rgba(56,189,248,${0.25 + ratio * 0.65})`;
        ctx.lineWidth = 1.5 + ratio * 3.5;
        ctx.setLineDash([12, 8]);
        ctx.beginPath();
        ctx.moveTo(-r * 1.15, 0);
        ctx.lineTo(-1200, 0);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(-r * 1.15, 0, 4 + ratio * 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (en.beamTimer > 0) {
        const bw = 11 + Math.sin(time * 42 + en.id) * 3;
        ctx.save();
        ctx.fillStyle = `${en.color}44`;
        ctx.fillRect(-1250, -bw * 1.5, 1250 - r * 0.8, bw * 3);
        ctx.fillStyle = en.color;
        ctx.fillRect(-1250, -bw * 0.7, 1250 - r * 0.8, bw * 1.4);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(-1250, -bw * 0.28, 1250 - r * 0.8, bw * 0.56);
        ctx.restore();
      }

      // Sleek forward twin-rail heavy frigate
      ctx.beginPath();
      ctx.moveTo(-r * 1.25, -r * 0.22);
      ctx.lineTo(-r * 0.45, -r * 0.3);
      ctx.lineTo(r * 0.1, -r * 0.78);
      ctx.lineTo(r * 0.95, -r * 0.64);
      ctx.lineTo(r * 1.12, 0);
      ctx.lineTo(r * 0.95, r * 0.64);
      ctx.lineTo(r * 0.1, r * 0.78);
      ctx.lineTo(-r * 0.45, r * 0.3);
      ctx.lineTo(-r * 1.25, r * 0.22);
      ctx.lineTo(-r * 0.95, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = en.chargeTimer > 0 || en.beamTimer > 0 ? '#FFFFFF' : coreCol;
      ctx.beginPath();
      ctx.ellipse(-r * 0.1, 0, r * 0.35, r * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'swarm_hive': {
      // Bio-mechanical spore mothership with orbiting eggs
      const pulse = 1 + Math.sin(time * 6 + en.id) * 0.1;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const rad = k % 2 === 0 ? r * 1.05 * pulse : r * 0.84;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      for (let k = 0; k < 3; k++) {
        const a = en.spinAngle + (k * Math.PI * 2) / 3;
        ctx.fillStyle = coreCol;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r * 0.52, Math.sin(a) * r * 0.52, r * 0.19, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.16 * pulse, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'shield_aegis': {
      // Curved forward plasma barrier shielding escort fleet
      ctx.save();
      ctx.strokeStyle = `${en.accent}AA`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(-r * 0.25, 0, r * 1.38, Math.PI * 0.62, Math.PI * 1.38);
      ctx.stroke();
      ctx.strokeStyle = `${en.color}44`;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(-r * 0.25, 0, r * 1.38, Math.PI * 0.66, Math.PI * 1.34);
      ctx.stroke();
      ctx.restore();

      // Wide cruiser body
      ctx.beginPath();
      ctx.moveTo(-r * 0.72, -r * 0.78);
      ctx.lineTo(r * 0.6, -r * 0.88);
      ctx.lineTo(r * 1.0, -r * 0.3);
      ctx.lineTo(r * 1.0, r * 0.3);
      ctx.lineTo(r * 0.6, r * 0.88);
      ctx.lineTo(-r * 0.72, r * 0.78);
      ctx.lineTo(-r * 0.9, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = coreCol;
      ctx.fillRect(-r * 0.45, -r * 0.18, r * 0.88, r * 0.36);
      break;
    }

    case 'bomber': {
      // Heavy swept twin-wing missile bomber
      ctx.beginPath();
      ctx.moveTo(-r * 1.05, 0);
      ctx.lineTo(-r * 0.25, -r * 0.38);
      ctx.lineTo(r * 0.35, -r * 1.12);
      ctx.lineTo(r * 0.85, -r * 0.88);
      ctx.lineTo(r * 0.62, -r * 0.28);
      ctx.lineTo(r * 1.0, 0);
      ctx.lineTo(r * 0.62, r * 0.28);
      ctx.lineTo(r * 0.85, r * 0.88);
      ctx.lineTo(r * 0.35, r * 1.12);
      ctx.lineTo(-r * 0.25, r * 0.38);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Twin missile bay pods glowing orange
      ctx.fillStyle = '#FB923C';
      ctx.fillRect(-r * 0.15, -r * 0.7, r * 0.55, r * 0.24);
      ctx.fillRect(-r * 0.15, r * 0.46, r * 0.55, r * 0.24);
      ctx.fillStyle = coreCol;
      ctx.beginPath();
      ctx.arc(-r * 0.38, 0, r * 0.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'heavy':
    default: {
      // Armored dreadnought with twin forward shields
      ctx.beginPath();
      ctx.moveTo(-r * 1.02, -r * 0.4);
      ctx.lineTo(-r * 0.55, -r * 0.92);
      ctx.lineTo(r * 0.95, -r * 0.72);
      ctx.lineTo(r * 1.05, -r * 0.26);
      ctx.lineTo(r * 0.82, 0);
      ctx.lineTo(r * 1.05, r * 0.26);
      ctx.lineTo(r * 0.95, r * 0.72);
      ctx.lineTo(-r * 0.55, r * 0.92);
      ctx.lineTo(-r * 1.02, r * 0.4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Shield bars & glowing core
      ctx.strokeStyle = coreCol;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-r * 1.12, -r * 0.34);
      ctx.lineTo(-r * 1.12, r * 0.34);
      ctx.stroke();

      ctx.fillStyle = coreCol;
      ctx.beginPath();
      ctx.arc(-r * 0.16, 0, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  // Threat Tier / Elite visual escalation: rotating energy shield halo & overdrive corona!
  if (en.isElite || en.tier >= 3) {
    ctx.save();
    ctx.rotate(-en.spinAngle * 0.75);
    const haloColor = en.tier >= 4 ? '#FDE047' : en.isElite ? '#FB7185' : en.accent;
    ctx.strokeStyle = `${haloColor}${en.isElite ? 'AA' : '66'}`;
    ctx.lineWidth = en.isElite ? 2 : 1.4;
    ctx.setLineDash(en.tier >= 4 ? [8, 5] : [10, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, r + (en.isElite ? 9 : 6), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Cyber warp-in ring flash when materializing directly onto the field
  if (en.warpTimer > 0) {
    const wt = Math.min(1, en.warpTimer / 0.55);
    ctx.strokeStyle = `rgba(255,255,255,${wt * 0.85})`;
    ctx.lineWidth = 3 * wt;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * (1.1 + wt * 1.2), r * (0.4 + wt * 1.6), 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Tiny subtle HP bar for tough or elite enemies once damaged
  if (
    (en.isElite ||
      en.kind === 'heavy' ||
      en.kind === 'carrier' ||
      en.kind === 'laser_frigate' ||
      en.kind === 'swarm_hive' ||
      en.kind === 'shield_aegis' ||
      en.kind === 'bomber' ||
      en.kind === 'heli' ||
      en.kind === 'sniper') &&
    en.hp < en.maxHp &&
    en.hp > 0
  ) {
    const bw = Math.max(28, r * 1.35);
    const ratio = Math.max(0, Math.min(1, en.hp / Math.max(1, en.maxHp)));
    ctx.fillStyle = 'rgba(5,8,17,0.78)';
    ctx.fillRect(-bw * 0.5, -r - 11, bw, 3.5);
    ctx.fillStyle = en.tier >= 4 ? '#FDE047' : en.isElite ? '#FB7185' : en.color;
    ctx.fillRect(-bw * 0.5, -r - 11, bw * ratio, 3.5);
  }

  ctx.restore();
}

export const AutoBattleCanvas: React.FC<AutoBattleCanvasProps> = ({
  gameState,
  patternId,
  courseId,
  totalCorrect,
  shield,
  settings,
  isDemo = false,
  demoLevel = 22,
  revengeMode = false,
  endingActive = false,
  combatTopFraction = 0,
  onTelemetry,
  onFatalDestroyed,
  onPierceImpact,
  battleRef,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({
    gameState,
    patternId,
    courseId,
    totalCorrect,
    shield,
    settings,
    isDemo,
    demoLevel,
    revengeMode,
    endingActive,
    combatTopFraction,
    onTelemetry,
    onFatalDestroyed,
    onPierceImpact,
  });
  propsRef.current = {
    gameState,
    patternId,
    courseId,
    totalCorrect,
    shield,
    settings,
    isDemo,
    demoLevel,
    revengeMode,
    endingActive,
    combatTopFraction,
    onTelemetry,
    onFatalDestroyed,
    onPierceImpact,
  };

  const simRef = useRef({
    nextId: 1,
    time: 0,
    bgOffset: 0,
    score: 0,
    questionCombatScore: 0,
    combo: 0,
    comboTimer: 0,
    enemiesDefeated: 0,
    spawnTimer: 0.4,
    waveIndex: 0,
    lastBossCorrect: 0,
    bossCount: 0,
    bossCooldownTimer: 0,
    pendingBossSpawn: false,
    directorTimer: 0,
    directorHpMult: 1.0,
    directorSpawnMult: 1.0,
    directorDamageMult: 1.0,
    damageWindowAccum: 0,
    damageWindowTimer: 0,
    measuredDps: 0,
    measuredDpsConf: 0,
    killTimestamps: [] as number[],
    shakeTimer: 0,
    shakeIntensity: 0,
    redFlashTimer: 0,
    whiteFlashTimer: 0,
    invulnTimer: 0,
    playerDyingTimer: 0,
    playerDeadBurstAccum: 0,
    playerHullDestroyed: false,
    missSequenceActive: false,
    piercePendingWarnTimer: 0,
    autoTargetX: 220,
    autoTargetY: BATTLE_H / 2,
    smoothPrimaryY: BATTLE_H / 2,
    smoothedTopFraction: -1,
    endingMode: false,
    endingTime: 0,
    endingClearDone: false,
    endingWaveTimer: 0,
    portraitBelowMode: null as boolean | null,
    portraitLastW: 0,
    portraitLastH: 0,
    portraitLastIsPortrait: null as boolean | null,
    smoothedOffsetY: null as number | null,
    smoothedYSpread: null as number | null,
    units: [makeUnitRuntime(0, 220, BATTLE_H / 2)] as UnitRuntime[],
    playerBullets: [] as PlayerBullet[],
    enemyBullets: [] as EnemyBullet[],
    enemies: [] as Enemy[],
    boss: null as Boss | null,
    particles: [] as Particle[],
    callouts: [] as FloatingCallout[],
    stars: Array.from({length: 72}, () => ({
      x: Math.random() * BATTLE_W,
      y: Math.random() * BATTLE_H,
      speed: 30 + Math.random() * 110,
      size: 1 + Math.random() * 1.9,
      alpha: 0.25 + Math.random() * 0.65,
    })),
    buildingsFar: Array.from({length: 18}, (_, i) => ({
      x: i * 92,
      w: 58 + ((i * 37) % 44),
      h: 120 + ((i * 73) % 190),
    })),
    buildingsNear: Array.from({length: 14}, (_, i) => ({
      x: i * 118,
      w: 72 + ((i * 29) % 52),
      h: 82 + ((i * 53) % 140),
    })),
  });

  const resetSimulation = (nextPatternId: UpgradePatternId, nextCourseId: CourseId) => {
    const s = simRef.current;
    s.nextId = 1;
    s.time = 0;
    s.score = 0;
    s.questionCombatScore = 0;
    s.combo = 0;
    s.comboTimer = 0;
    s.enemiesDefeated = 0;
    s.spawnTimer = 1.9;
    s.waveIndex = 0;
    s.lastBossCorrect = 0;
    s.bossCount = 0;
    s.bossCooldownTimer = 0;
    s.pendingBossSpawn = false;
    s.directorTimer = 0;
    s.directorHpMult = 1.0;
    s.directorSpawnMult = 1.0;
    s.directorDamageMult = 1.0;
    s.damageWindowAccum = 0;
    s.damageWindowTimer = 0;
    s.measuredDps = 0;
    s.measuredDpsConf = 0;
    s.killTimestamps = [];
    s.shakeTimer = 0;
    s.shakeIntensity = 0;
    s.redFlashTimer = 0;
    s.whiteFlashTimer = 0;
    s.invulnTimer = 0;
    s.playerDyingTimer = 0;
    s.playerDeadBurstAccum = 0;
    s.playerHullDestroyed = false;
    s.missSequenceActive = false;
    s.piercePendingWarnTimer = 0;
    s.autoTargetX = 220;
    s.autoTargetY = BATTLE_H / 2;
    s.smoothPrimaryY = BATTLE_H / 2;
    s.endingMode = false;
    s.endingTime = 0;
    s.endingClearDone = false;
    s.endingWaveTimer = 0;
    s.units = [makeUnitRuntime(0, 220, BATTLE_H / 2)];
    s.playerBullets = [];
    s.enemyBullets = [];
    s.enemies = [];
    s.boss = null;
    s.particles = [];
    s.callouts = [];
    const course = COURSES[nextCourseId];
    const startType: EnemyTypeId = course.enemyPool[0] ?? 'drone';
    const startTpl = ENEMIES[startType];
    for (let i = 0; i < 2; i++) {
      const yPos = i === 0 ? BATTLE_H * 0.36 : BATTLE_H * 0.64;
      s.enemies.push({
        id: s.nextId++,
        type: startType,
        kind: startType,
        movePattern: 'sine',
        x: BATTLE_W - 140 + i * 110,
        y: yPos,
        baseY: yPos,
        vx: -135,
        vy: 0,
        hp: 24,
        maxHp: 24,
        radius: startTpl.radius,
        age: i * 0.45,
        fireTimer: 2.3 + i * 0.65,
        flashTimer: 0,
        color: startTpl.color,
        accent: startTpl.accent,
        scoreValue: startTpl.scoreValue,
        amp: 34,
        freq: 1.9,
        phase: i * 1.1,
        stopX: BATTLE_W - 260,
        aimAngle: Math.PI,
        chargeTimer: 0,
        beamTimer: 0,
        spinAngle: 0,
        specialTimer: 3.5,
        splitCount: 0,
        tier: 0,
        isElite: false,
        warpTimer: 0,
      });
    }
    propsRef.current.onTelemetry({
      score: 0,
      enemiesDefeated: 0,
      combo: 0,
      bossActive: false,
      bossName: '',
      bossHp: 0,
      bossMaxHp: 1,
    });
    void nextPatternId;
  };

  useImperativeHandle(battleRef, () => ({
    resetRun: (nextPatternId: UpgradePatternId, nextCourseId: CourseId) => {
      resetSimulation(nextPatternId, nextCourseId);
    },
    notifyQuestionStart: () => {
      simRef.current.questionCombatScore = 0;
    },
    startEndingSequence: () => {
      const s = simRef.current;
      s.endingMode = true;
      s.endingTime = 0;
      s.endingClearDone = false;
      s.endingWaveTimer = 0.25;
      s.missSequenceActive = false;
      s.invulnTimer = 20;
      s.whiteFlashTimer = 0.55;
      if (propsRef.current.settings.screenShake) {
        s.shakeTimer = 0.35;
        s.shakeIntensity = 8;
      }
      synthAudio.playLevelUp();
    },
    finishEndingSequence: () => {
      const s = simRef.current;
      s.endingMode = false;
      s.endingTime = 0;
      s.endingClearDone = false;
      s.pendingBossSpawn = false;
      s.bossCooldownTimer = 0;
      s.invulnTimer = 2.0;
      s.spawnTimer = 1.6;
      s.whiteFlashTimer = 0.25;
      s.directorHpMult = 1.0;
    },
    applyCorrectUpgrade: (
      newTotalCorrect: number,
      remainingSec = 0,
      timeLimitSec = 60,
    ) => {
      const s = simRef.current;
      const p = propsRef.current;
      const squad = computeSquadSnapshot(p.patternId, newTotalCorrect);
      const evt = describeAchievedUpgrade(p.patternId, newTotalCorrect);

      // Compute speed bonus guaranteed to exceed stalling for enemy kills
      const safeLimit = Math.max(1, timeLimitSec);
      const safeRemain = Math.max(0, Math.min(safeLimit, remainingSec));
      const elapsedSec = Math.max(1.5, safeLimit - safeRemain);
      const timeRatio = safeRemain / safeLimit;
      const levelScale =
        1 +
        newTotalCorrect * 0.14 +
        Math.pow(Math.max(0, newTotalCorrect - 15) * 0.05, 1.35);
      const comboMult = 1 + Math.min(s.combo * 0.08, 4.0);
      const waveBasePtsPerSec = 180 * levelScale * Math.max(1.2, comboMult * 0.9);
      const observedPtsPerSec = Math.min(
        waveBasePtsPerSec * 3.5,
        s.questionCombatScore / elapsedSec,
      );
      const effectivePtsPerSec = Math.max(waveBasePtsPerSec, observedPtsPerSec * 1.45);
      const speedBonus =
        safeRemain > 0
          ? Math.round((safeRemain * effectivePtsPerSec * (1.25 + timeRatio * 0.55)) / 10) * 10
          : 0;
      const baseAnswerBonus = 500 + newTotalCorrect * 120;
      s.score += baseAnswerBonus + speedBonus;
      s.questionCombatScore = 0;

      // Ensure unit runtimes exist for newly unlocked wingmen
      while (s.units.length < squad.units.length) {
        const slot = s.units.length;
        const off = getFormationOffset(slot);
        const anchor = s.units[0] ?? {x: 220, y: BATTLE_H / 2};
        const unit = makeUnitRuntime(slot, anchor.x + off.dx, anchor.y + off.dy, true);
        s.units.push(unit);
        synthAudio.playBoost();
      }

      // Highlight upgrading unit with expanding shockwave + crisp callout
      const targetUnit = s.units[Math.min(evt.slotIndex, s.units.length - 1)] ?? s.units[0];
      targetUnit.pulseTimer = evt.isNewWingman || evt.isLoopTierUp ? 1.5 : 0.85;
      const col = evt.isLoopTierUp
        ? '#FDE047'
        : evt.isNewWingman
          ? PATTERN_META[evt.patternId].accent
          : PATTERN_META[evt.patternId].accent;

      // Spawn celebratory ring burst
      s.particles.push({
        x: targetUnit.x,
        y: targetUnit.y,
        vx: 0,
        vy: 0,
        life: 0.45,
        maxLife: 0.45,
        size: 16,
        color: col,
        ring: true,
      });
      for (let i = 0; i < (evt.isNewWingman || evt.isLoopTierUp ? 28 : 14); i++) {
        const ang = (i / (evt.isNewWingman || evt.isLoopTierUp ? 28 : 14)) * Math.PI * 2;
        const spd = 90 + Math.random() * 190;
        s.particles.push({
          x: targetUnit.x,
          y: targetUnit.y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          life: 0.35 + Math.random() * 0.25,
          maxLife: 0.6,
          size: 2.5 + Math.random() * 3,
          color: i % 2 === 0 ? '#FFFFFF' : col,
        });
      }

      const calloutX = Math.max(180, Math.min(BATTLE_W - 220, targetUnit.x + 28));
      const calloutY = Math.max(82, targetUnit.y - 46);
      s.callouts.push({
        x: calloutX,
        y: calloutY,
        text: evt.shortTag,
        sub: evt.label,
        color: col,
        life: evt.isNewWingman || evt.isLoopTierUp ? 2.4 : 1.75,
        maxLife: evt.isNewWingman || evt.isLoopTierUp ? 2.4 : 1.75,
        big: evt.isNewWingman || evt.isLoopTierUp,
      });

      if (evt.isNewWingman || evt.isLoopTierUp || evt.isUnitMaxed) {
        s.whiteFlashTimer = 0.22;
        if (p.settings.screenShake) {
          s.shakeTimer = 0.26;
          s.shakeIntensity = 7;
        }
        synthAudio.playLevelUp();
      }

      // Queue an escalating boss encounter every 10 correct answers
      if (newTotalCorrect > 0 && newTotalCorrect % 10 === 0 && s.lastBossCorrect < newTotalCorrect) {
        s.lastBossCorrect = newTotalCorrect;
        s.pendingBossSpawn = true;
        if (!s.boss && s.bossCooldownTimer > 0) {
          s.bossCooldownTimer = 0;
        }
      }
      return speedBonus;
    },
    triggerMissAttack: (remainingShieldAfterHit: number) => {
      const s = simRef.current;
      const mainUnit = s.units[0];
      if (!mainUnit || s.playerHullDestroyed) return;

      s.missSequenceActive = true;

      // Clear any previous promoted hit bullet so each miss maps to one clean natural hit
      for (const b of s.enemyBullets) {
        if (b.isPiercing) {
          b.isPiercing = false;
          b.targetShieldAfter = undefined;
        }
      }

      // Prefer promoting an existing natural enemy orb bullet already heading toward the player
      let chosen: EnemyBullet | null = null;
      let bestScore = Infinity;
      for (const eb of s.enemyBullets) {
        if (eb.kind !== 'beam' && eb.kind !== 'ring' && eb.x > mainUnit.x + 80 && eb.x < BATTLE_W + 20) {
          const dist = Math.hypot(eb.x - mainUnit.x, eb.y - mainUnit.y);
          if (dist < bestScore) {
            bestScore = dist;
            chosen = eb;
          }
        }
      }

      if (chosen) {
        chosen.isPiercing = true;
        chosen.targetShieldAfter = remainingShieldAfterHit;
        chosen.hp = 999999;
        chosen.radius = Math.max(chosen.radius, 7.5);
        chosen.color = '#FB7185';
        return;
      }

      // Otherwise have the nearest visible enemy or boss fire a natural-looking shot
      const shooter = s.boss
        ? {x: s.boss.x - 52, y: s.boss.y}
        : s.enemies
            .filter((en) => en.x > mainUnit.x + 120 && en.x < BATTLE_W + 40)
            .sort((a, b) => a.x - b.x)[0];

      const startX = shooter ? shooter.x : BATTLE_W - 24;
      const startY = shooter
        ? Math.max(90, Math.min(BATTLE_H - 90, shooter.y))
        : Math.max(100, Math.min(BATTLE_H - 100, mainUnit.y + (Math.random() - 0.5) * 140));

      const dx = mainUnit.x - startX;
      const dy = mainUnit.y - startY;
      const dist = Math.max(120, Math.hypot(dx, dy));
      const speed = 460;

      s.enemyBullets.push({
        x: startX,
        y: startY,
        vx: (dx / dist) * speed,
        vy: (dy / dist) * speed,
        radius: 7.5,
        hp: 999999,
        isPiercing: true,
        targetShieldAfter: remainingShieldAfterHit,
        age: 0,
        color: '#FB7185',
      });
    },
  }));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();
    let telemetryAccum = 0;

    let cachedSquadKey = '';
    let cachedSquadVal: ReturnType<typeof computeSquadSnapshot> | null = null;
    const getCachedSquad = (patternId: UpgradePatternId, effectiveCorrect: number) => {
      const key = `${patternId}:${effectiveCorrect}`;
      if (key !== cachedSquadKey || !cachedSquadVal) {
        cachedSquadKey = key;
        cachedSquadVal = computeSquadSnapshot(patternId, effectiveCorrect);
      }
      return cachedSquadVal;
    };

    let cachedBgKey = '';
    let cachedSkyGrad: CanvasGradient | null = null;
    let cachedHGlowGrad: CanvasGradient | null = null;

    const pushParticle = (pt: Particle) => {
      const arr = simRef.current.particles;
      if (arr.length < MAX_PARTICLES) {
        arr.push(pt);
      }
    };

    const spawnExplosion = (x: number, y: number, color: string, count: number, ringSize = 14, heavy = false) => {
      const arr = simRef.current.particles;
      const room = Math.max(0, MAX_PARTICLES - arr.length);
      if (room <= 0 && !heavy) return;
      pushParticle({
        x,
        y,
        vx: 0,
        vy: 0,
        life: heavy ? 0.5 : 0.34,
        maxLife: heavy ? 0.5 : 0.34,
        size: ringSize,
        color,
        ring: true,
        grow: heavy ? 280 : 210,
      });
      if (heavy) {
        pushParticle({
          x,
          y,
          vx: 0,
          vy: 0,
          life: 0.36,
          maxLife: 0.36,
          size: ringSize * 0.55,
          color: '#FFFFFF',
          ring: true,
          grow: 340,
        });
      }
      const pressureScale = arr.length > MAX_PARTICLES * 0.65 ? 0.45 : arr.length > MAX_PARTICLES * 0.4 ? 0.72 : 1;
      const effectiveCount = Math.min(room, Math.max(heavy ? 6 : 2, Math.round(count * pressureScale)));
      for (let i = 0; i < effectiveCount; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (heavy ? 85 : 60) + Math.random() * (heavy ? 280 : 210);
        const isShard = heavy && i % 3 === 0;
        pushParticle({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          life: (heavy ? 0.3 : 0.2) + Math.random() * (heavy ? 0.38 : 0.28),
          maxLife: heavy ? 0.68 : 0.48,
          size: isShard ? 5 + Math.random() * 6 : 2 + Math.random() * (heavy ? 4.4 : 3.4),
          color: i % 3 === 0 ? '#FFFFFF' : color,
          shard: isShard,
          rot: ang,
          vrot: (Math.random() - 0.5) * 14,
        });
      }
    };

    const addPlayerBullet = (b: PlayerBullet) => {
      const arr = simRef.current.playerBullets;
      const isSignature = b.kind === 'cross' || b.kind === 'laser' || b.kind === 'ripple';
      if (arr.length >= MAX_PLAYER_BULLETS) {
        // Evict oldest low-priority filler bullet first so signature beams stay unbroken
        let dropIdx = -1;
        for (let i = 0; i < arr.length; i++) {
          const k = arr[i].kind;
          if (k !== 'cross' && k !== 'laser' && k !== 'ripple') {
            dropIdx = i;
            break;
          }
        }
        if (dropIdx >= 0) {
          arr.splice(dropIdx, 1);
        } else if (isSignature) {
          arr.shift();
        } else {
          return;
        }
      }
      arr.push(b);
    };

    const createEnemy = (
      kind: BattleEnemyKind,
      x: number,
      y: number,
      movePattern: EnemyMovePattern,
      effectiveCorrect: number,
      dps: number,
      opts?: {
        vx?: number;
        amp?: number;
        freq?: number;
        phase?: number;
        stopX?: number;
        fireDelay?: number;
        hpMult?: number;
        radiusOverride?: number;
        isElite?: boolean;
        warp?: boolean;
      },
    ): Enemy => {
      const s = simRef.current;
      const tier = getThreatTier(effectiveCorrect);
      const isElite = Boolean(opts?.isElite);
      const baseType: EnemyTypeId =
        kind === 'spinner' || kind === 'shield_aegis'
          ? 'turret'
          : kind === 'sniper' || kind === 'laser_frigate'
            ? 'interceptor'
            : kind === 'splitter' || kind === 'swarm_hive'
              ? 'insect'
              : kind === 'carrier' || kind === 'bomber'
                ? 'heavy'
                : kind;
      const tpl = ENEMIES[baseType];
      const visualPalette: Record<BattleEnemyKind, {color: string; accent: string; r: number; hp: number; spd: number; score: number}> = {
        drone: {color: tpl.color, accent: tpl.accent, r: tpl.radius, hp: 24, spd: tpl.speed, score: tpl.scoreValue},
        interceptor: {color: tpl.color, accent: tpl.accent, r: tpl.radius, hp: 34, spd: tpl.speed, score: tpl.scoreValue},
        heli: {color: tpl.color, accent: tpl.accent, r: tpl.radius, hp: 64, spd: tpl.speed, score: tpl.scoreValue},
        turret: {color: tpl.color, accent: tpl.accent, r: tpl.radius, hp: 56, spd: tpl.speed, score: tpl.scoreValue},
        insect: {color: tpl.color, accent: tpl.accent, r: tpl.radius, hp: 30, spd: tpl.speed, score: tpl.scoreValue},
        heavy: {color: tpl.color, accent: tpl.accent, r: tpl.radius, hp: 160, spd: tpl.speed, score: tpl.scoreValue},
        spinner: {color: '#F472B6', accent: '#FBCFE8', r: 22, hp: 52, spd: 145, score: 310},
        sniper: {color: '#FB7185', accent: '#FFE4E6', r: 21, hp: 48, spd: 210, score: 340},
        splitter: {color: '#34D399', accent: '#A7F3D0', r: 22, hp: 40, spd: 175, score: 260},
        carrier: {color: '#FBBF24', accent: '#FEF08A', r: 34, hp: 150, spd: 92, score: 680},
        laser_frigate: {color: '#38BDF8', accent: '#E0F2FE', r: 28, hp: 118, spd: 120, score: 560},
        swarm_hive: {color: '#2DD4BF', accent: '#CCFBF1', r: 30, hp: 128, spd: 102, score: 600},
        shield_aegis: {color: '#818CF8', accent: '#E0E7FF', r: 31, hp: 170, spd: 96, score: 640},
        bomber: {color: '#FB923C', accent: '#FFEDD5', r: 27, hp: 96, spd: 148, score: 480},
      };
      const cfg = visualPalette[kind];
      // Escalate colors noticeably at higher threat tiers (Apex Crimson / OMEGA Gold!)
      const color =
        isElite && tier >= 3
          ? '#F43F5E'
          : tier >= 4
            ? '#FDE047'
            : tier >= 3 && Math.random() < 0.35
              ? '#FB7185'
              : cfg.color;
      const accent = tier >= 4 ? '#FFFFFF' : isElite ? '#FFE4E6' : cfg.accent;

      // Pure DPS-driven dynamic HP: scales strictly from the player squad's actual
      // effective firepower and the live director's density multiplier so enemies
      // stay punchy and exhilarating instead of turning into unbeatable walls.
      const ttkSec =
        kind === 'heavy' || kind === 'carrier' || kind === 'shield_aegis'
          ? 1.18
          : kind === 'laser_frigate' || kind === 'swarm_hive' || kind === 'bomber'
            ? 0.78
            : kind === 'heli' || kind === 'spinner' || kind === 'sniper' || kind === 'turret'
              ? 0.46
              : kind === 'splitter' || kind === 'interceptor'
                ? 0.28
                : 0.2;
      const densityDivisor =
        effectiveCorrect < 8 ? 1 : 1 + Math.min(0.65, (effectiveCorrect - 8) * 0.008);
      const dynamicHp =
        ((dps * ttkSec) / densityDivisor) *
        (opts?.hpMult ?? 1) *
        (isElite ? 1.52 : 1) *
        s.directorHpMult;
      const earlyFloor =
        effectiveCorrect < 6
          ? cfg.hp * 0.65
          : Math.max(12, cfg.hp * 0.35);
      const hp = Math.max(10, Math.round(Math.max(earlyFloor, dynamicHp)));
      const baseSpeed = -(cfg.spd * (0.8 + Math.random() * 0.2) + Math.min(110, effectiveCorrect * 0.65));
      const rad = (opts?.radiusOverride ?? cfg.r) * (isElite ? 1.16 : 1 + tier * 0.025);
      const earlyCooldownBonus = effectiveCorrect < 6 ? 0.95 : effectiveCorrect < 12 ? 0.45 : 0;

      return {
        id: s.nextId++,
        type: baseType,
        kind,
        movePattern,
        x,
        y,
        baseY: y,
        vx: opts?.vx ?? baseSpeed,
        vy: 0,
        hp,
        maxHp: hp,
        radius: rad,
        age: 0,
        fireTimer:
          (opts?.fireDelay ??
            Math.max(0.65, tpl.fireCooldown * (0.68 + Math.random() * 0.36) - Math.min(0.95, effectiveCorrect * 0.01))) +
          earlyCooldownBonus,
        flashTimer: 0,
        color,
        accent,
        scoreValue: Math.round(cfg.score * (1 + effectiveCorrect * 0.1) * (isElite ? 2 : 1)),
        amp: opts?.amp ?? 42,
        freq: opts?.freq ?? 2.2,
        phase: opts?.phase ?? Math.random() * Math.PI * 2,
        stopX: opts?.stopX ?? BATTLE_W - 220 - Math.random() * 170,
        aimAngle: Math.PI,
        chargeTimer: 0,
        beamTimer: 0,
        spinAngle: Math.random() * Math.PI * 2,
        specialTimer: kind === 'carrier' || kind === 'swarm_hive' ? 2.6 : 1.9 + Math.random() * 1.3,
        splitCount: kind === 'splitter' ? 2 : 0,
        tier,
        isElite,
        warpTimer: opts?.warp ? 0.55 : 0,
      };
    };

    const getEffectiveDps = (patternIdNow: UpgradePatternId, effectiveCorrect: number): number => {
      const s = simRef.current;
      const priorDps = estimateSquadDps(patternIdNow, effectiveCorrect);
      if (s.measuredDpsConf <= 0.05 || s.measuredDps <= 0) {
        return priorDps;
      }
      const blended = priorDps * (1 - s.measuredDpsConf * 0.62) + s.measuredDps * (s.measuredDpsConf * 0.62);
      return Math.max(priorDps * 0.28, Math.min(priorDps * 1.65, blended));
    };

    const spawnEnemyWave = (courseIdNow: CourseId, effectiveCorrect: number) => {
      const s = simRef.current;
      const band = getEnemyBand(effectiveCorrect);
      const maxLive = Math.min(MAX_ENEMIES, band.max);
      const openSlots = maxLive - s.enemies.length;
      if (openSlots <= 0) return;

      // Dynamically trim wave size when crowding, or add a small boost when clearing too fast
      const pressureQuota =
        s.enemies.length >= band.ideal + 1.5
          ? Math.max(1, Math.min(openSlots, Math.ceil(openSlots * 0.55)))
          : openSlots;
      let spawnedThisWave = 0;
      const pushEnemy = (en: Enemy) => {
        if (s.enemies.length < maxLive && spawnedThisWave < pressureQuota) {
          s.enemies.push(en);
          spawnedThisWave++;
        }
      };

      const course = COURSES[courseIdNow];
      const pool = course.enemyPool;
      const dps = getEffectiveDps(propsRef.current.patternId, effectiveCorrect);
      const tier = getThreatTier(effectiveCorrect);

      const waveNum = s.waveIndex++;
      // Gate enemy formations progressively so weak ships get calm, satisfying squads
      // while upgraded fleets unleash fireworks against varied multi-archetype formations.
      const allowedFormations: number[] =
        effectiveCorrect < 3
          ? [0]
          : effectiveCorrect < 6
            ? [0, 1]
            : effectiveCorrect < 10
              ? [0, 1, 2, 5]
              : effectiveCorrect < 15
                ? [0, 1, 2, 3, 4, 5]
                : effectiveCorrect < 25
                  ? [0, 1, 2, 3, 4, 5, 6, 7]
                  : effectiveCorrect < 45
                    ? [0, 1, 2, 3, 4, 5, 6, 7, 8]
                    : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
      const formationId = allowedFormations[waveNum % allowedFormations.length];
      const spawnBonus =
        s.directorSpawnMult > 1.35 ? 1 : s.directorSpawnMult < 0.72 ? -1 : 0;
      const densityBonus = Math.max(
        0,
        (effectiveCorrect < 6
          ? 0
          : effectiveCorrect < 14
            ? 1
            : effectiveCorrect < 28
              ? 2
              : 3) + spawnBonus,
      );
      const eliteChance = Math.min(0.42, Math.max(0, (tier - 1) * 0.12 + Math.max(0, effectiveCorrect - 55) * 0.0025));

      switch (formationId) {
        case 0: {
          // Ribbon Snake Train (starts calm at 2 ships, grows up to 8!)
          const count = effectiveCorrect < 3 ? 2 : effectiveCorrect < 6 ? 3 : Math.min(8, 3 + densityBonus);
          const centerY = 175 + Math.random() * (BATTLE_H - 350);
          const kind: BattleEnemyKind =
            effectiveCorrect >= 28 && Math.random() < 0.4
              ? 'splitter'
              : effectiveCorrect >= 3 && Math.random() < 0.45
                ? 'insect'
                : 'drone';
          for (let i = 0; i < count; i++) {
            pushEnemy(
              createEnemy(kind, BATTLE_W + 46 + i * 68, centerY, 'ribbon', effectiveCorrect, dps, {
                vx: -175 - Math.min(130, effectiveCorrect * 1.15),
                amp: effectiveCorrect < 6 ? 56 : 94,
                freq: effectiveCorrect < 6 ? 2.1 : 2.9,
                phase: -i * 0.48,
                fireDelay: 1.45 + i * 0.36,
                isElite: i === 0 && Math.random() < eliteChance,
              }),
            );
          }
          break;
        }
        case 1: {
          // Arrowhead V-Squad (starts at 2-3 light ships, adds Dash/Bomber leader once upgraded)
          const count = effectiveCorrect < 6 ? 2 : effectiveCorrect < 12 ? 3 : Math.min(6, 3 + Math.floor(densityBonus * 0.75));
          const centerY = 180 + Math.random() * (BATTLE_H - 360);
          const half = Math.floor(count / 2);
          for (let i = 0; i < count; i++) {
            const offset = i - half;
            const kind: BattleEnemyKind =
              i === half && effectiveCorrect >= 15
                ? 'bomber'
                : effectiveCorrect < 6 && i !== half
                  ? 'drone'
                  : 'interceptor';
            pushEnemy(
              createEnemy(
                kind,
                BATTLE_W + 52 + Math.abs(offset) * 72,
                Math.max(92, Math.min(BATTLE_H - 92, centerY + offset * 68)),
                i === half && effectiveCorrect >= 10 ? 'dash_burst' : 'swoop_dive',
                effectiveCorrect,
                dps,
                {amp: 34, fireDelay: 1.25 + Math.abs(offset) * 0.28, isElite: i === half && Math.random() < eliteChance},
              ),
            );
          }
          break;
        }
        case 2: {
          // Pincer Top & Bottom sweeping curves (1 pair early, up to 3 pairs late!)
          const pairs = effectiveCorrect < 12 ? 1 : Math.min(3, 1 + Math.floor(densityBonus * 0.65));
          for (let i = 0; i < pairs; i++) {
            const kindTop: BattleEnemyKind = i === 0 && effectiveCorrect >= 18 ? 'bomber' : 'interceptor';
            pushEnemy(
              createEnemy(kindTop, BATTLE_W + 48 + i * 78, 136 + i * 24, 'loop_arc', effectiveCorrect, dps, {
                amp: 155,
                freq: 1.5,
                phase: 0,
                fireDelay: 1.15 + i * 0.3,
              }),
            );
            pushEnemy(
              createEnemy(kindTop, BATTLE_W + 48 + i * 78, BATTLE_H - 136 - i * 24, 'loop_arc', effectiveCorrect, dps, {
                amp: -155,
                freq: 1.5,
                phase: 0,
                fireDelay: 1.25 + i * 0.3,
              }),
            );
          }
          break;
        }
        case 3: {
          // Gunship Escort (Heavy/Carrier guarded by turrets/spinners)
          const centerY = 200 + Math.random() * (BATTLE_H - 400);
          const bossKind: BattleEnemyKind = effectiveCorrect >= 25 && Math.random() < 0.55 ? 'carrier' : 'heavy';
          const warp = tier >= 2;
          pushEnemy(
            createEnemy(bossKind, warp ? BATTLE_W - 220 : BATTLE_W + 76, centerY, 'hover_strafe', effectiveCorrect, dps, {
              stopX: BATTLE_W - 220,
              fireDelay: 1.25,
              isElite: Math.random() < eliteChance,
              warp,
            }),
          );
          const escorts = effectiveCorrect < 16 ? 1 : Math.min(3, 1 + Math.floor(densityBonus / 2));
          for (let i = 0; i < escorts; i++) {
            const oy = escorts === 1 ? 0 : (i - (escorts - 1) / 2) * 116;
            const kind: BattleEnemyKind = i % 2 === 0 ? 'turret' : 'spinner';
            pushEnemy(
              createEnemy(
                kind,
                warp ? BATTLE_W - 325 : BATTLE_W + 135,
                Math.max(100, Math.min(BATTLE_H - 100, centerY + oy)),
                'hover_strafe',
                effectiveCorrect,
                dps,
                {stopX: BATTLE_W - 325, fireDelay: 1.2 + i * 0.3, warp},
              ),
            );
          }
          break;
        }
        case 4: {
          // Sniper Wall behind Spinners
          const snipers = effectiveCorrect < 18 ? 2 : Math.min(4, 2 + Math.floor(densityBonus / 2));
          for (let i = 0; i < snipers; i++) {
            const y = 135 + ((i + 0.5) / snipers) * (BATTLE_H - 270);
            pushEnemy(
              createEnemy('sniper', BATTLE_W + 64 + i * 42, y, 'hover_strafe', effectiveCorrect, dps, {
                stopX: BATTLE_W - 185 - i * 44,
                fireDelay: 1.25 + i * 0.45,
                isElite: i === 0 && tier >= 2,
              }),
            );
          }
          if (effectiveCorrect >= 14) {
            pushEnemy(
              createEnemy('spinner', BATTLE_W + 40, BATTLE_H * 0.5, 'sine', effectiveCorrect, dps, {
                amp: 145,
                freq: 2.0,
                fireDelay: 1.2,
              }),
            );
          }
          break;
        }
        case 5: {
          // Splitter Crystal Cluster (2 early, up to 6 late!)
          const count = effectiveCorrect < 10 ? 2 : effectiveCorrect < 18 ? 3 : Math.min(6, 2 + densityBonus);
          for (let i = 0; i < count; i++) {
            const y = 125 + ((i + 0.5) / count) * (BATTLE_H - 250);
            pushEnemy(
              createEnemy('splitter', BATTLE_W + 56 + i * 70, y, 'sine', effectiveCorrect, dps, {
                amp: 68,
                freq: 2.0,
                phase: i * 1.1,
                fireDelay: 1.45 + i * 0.28,
                isElite: i === 1 && Math.random() < eliteChance,
              }),
            );
          }
          break;
        }
        case 6: {
          // Laser Frigate Armada (telegraphed thick enemy plasma beams!)
          const count = effectiveCorrect < 26 ? 1 : Math.min(3, 1 + Math.floor(tier / 2));
          for (let i = 0; i < count; i++) {
            const y = 160 + ((i + 0.5) / count) * (BATTLE_H - 320);
            const warp = tier >= 2;
            pushEnemy(
              createEnemy('laser_frigate', warp ? BATTLE_W - 220 - i * 48 : BATTLE_W + 76, y, 'hover_strafe', effectiveCorrect, dps, {
                stopX: BATTLE_W - 220 - i * 48,
                fireDelay: 1.25 + i * 0.55,
                isElite: i === 0 && tier >= 3,
                warp,
              }),
            );
          }
          pushEnemy(
            createEnemy('drone', BATTLE_W + 44, BATTLE_H * 0.28, 'ribbon', effectiveCorrect, dps, {amp: 50, phase: 0}),
          );
          if (effectiveCorrect >= 20) {
            pushEnemy(
              createEnemy('drone', BATTLE_W + 44, BATTLE_H * 0.72, 'ribbon', effectiveCorrect, dps, {amp: -50, phase: 1.2}),
            );
          }
          break;
        }
        case 7: {
          // Missile Bomber Wing (launches curved homing rockets!)
          const count = effectiveCorrect < 22 ? 2 : Math.min(4, 1 + densityBonus);
          for (let i = 0; i < count; i++) {
            const y = 140 + ((i + 0.5) / count) * (BATTLE_H - 280);
            pushEnemy(
              createEnemy('bomber', BATTLE_W + 64 + i * 72, y, 'hover_strafe', effectiveCorrect, dps, {
                stopX: BATTLE_W - 260 - (i % 2) * 75,
                fireDelay: 1.15 + i * 0.35,
                isElite: i === 0 && Math.random() < eliteChance,
              }),
            );
          }
          break;
        }
        case 8: {
          // Aegis Shield Phalanx + Swarm Hive (dramatic barrier + spore missile storm!)
          const warp = tier >= 1;
          pushEnemy(
            createEnemy('shield_aegis', warp ? BATTLE_W - 330 : BATTLE_W + 70, BATTLE_H * 0.5, 'hover_strafe', effectiveCorrect, dps, {
              stopX: BATTLE_W - 330,
              fireDelay: 1.35,
              isElite: tier >= 2,
              warp,
            }),
          );
          const hives = Math.min(2, 1 + Math.floor(tier / 2));
          for (let i = 0; i < hives; i++) {
            const y = hives === 1 ? BATTLE_H * 0.5 : i === 0 ? BATTLE_H * 0.28 : BATTLE_H * 0.72;
            pushEnemy(
              createEnemy('swarm_hive', warp ? BATTLE_W - 190 : BATTLE_W + 130, y, 'hover_strafe', effectiveCorrect, dps, {
                stopX: BATTLE_W - 190,
                fireDelay: 1.1 + i * 0.4,
                warp,
              }),
            );
          }
          break;
        }
        default: {
          // OVERLOAD Mixed Blitz drawing across ALL 14 enemy archetypes!
          const extraPool: BattleEnemyKind[] = [
            ...pool,
            'spinner',
            'sniper',
            'splitter',
            'carrier',
            'laser_frigate',
            'swarm_hive',
            'shield_aegis',
            'bomber',
          ];
          const count = Math.min(8, 4 + densityBonus);
          for (let i = 0; i < count; i++) {
            const kind = extraPool[Math.floor(Math.random() * extraPool.length)] ?? 'drone';
            const move: EnemyMovePattern = (['sine', 'swoop_dive', 'dash_burst', 'hover_strafe'] as const)[i % 4];
            const y = 104 + Math.random() * (BATTLE_H - 208);
            const warp = tier >= 3 && (i === 0 || i === 2);
            pushEnemy(
              createEnemy(kind, warp ? BATTLE_W - 220 - i * 40 : BATTLE_W + 50 + i * 60, y, move, effectiveCorrect, dps, {
                amp: 48 + Math.random() * 44,
                freq: 1.8 + Math.random() * 1.4,
                fireDelay: 0.95 + i * 0.22,
                isElite: i === 0 && Math.random() < eliteChance + 0.15,
                warp,
              }),
            );
          }
          break;
        }
      }
    };

    const fireUnitWeapons = (unit: UnitRuntime, loadout: UnitLoadout, dt: number, isDemoMode: boolean) => {
      const s = simRef.current;
      if (s.playerHullDestroyed || s.playerDyingTimer > 0) return;

      const scale = getWingmanScale(unit.slotIndex);
      const dmgMult = loadout.globalDamageMult * (unit.slotIndex === 0 ? 1 : 0.72);
      const spdMult = loadout.globalSpeedMult;
      const playFx = unit.slotIndex === 0 && !isDemoMode;

      // 1. Normal forward plasma (consolidates barrel count under heavy load without losing DPS)
      if (loadout.normalEnabled) {
        unit.timers.normal -= dt;
        if (unit.timers.normal <= 0) {
          const denseLoad = s.playerBullets.length >= 132;
          unit.timers.normal = (denseLoad ? 1.25 : 1) / (loadout.normalRate * Math.min(1.8, spdMult));
          const col = shiftColorForEnergy('#22D3EE', loadout.energyShift);
          const rawN = loadout.normalBarrels;
          const n = denseLoad && rawN > 2 ? 2 : rawN;
          const dmgConsolidate = (rawN / n) * (denseLoad ? 1.25 : 1);
          const gap = 10 * scale;
          for (let i = 0; i < n; i++) {
            const offY = (i - (n - 1) / 2) * gap;
            addPlayerBullet({
              x: unit.x + 26 * scale,
              y: unit.y + offY,
              vx: loadout.normalSpeed * spdMult,
              vy: 0,
              originY: unit.y + offY,
              radius: loadout.normalSize * scale,
              damage: loadout.normalDamage * dmgMult * dmgConsolidate,
              color: col,
              kind: 'normal',
              age: 0,
              maxAge: 2.0,
              pierce: loadout.normalPierce,
              hitIds: new Set(),
              trail: loadout.normalTrail,
            });
          }
          if (playFx) synthAudio.playShoot('normal');
        }
      }

      // 2. Spread angled fan (separate upper & lower!)
      if (loadout.spreadUpCount > 0 || loadout.spreadDownCount > 0) {
        unit.timers.spread -= dt;
        if (unit.timers.spread <= 0) {
          unit.timers.spread = 1 / (loadout.spreadRate * Math.min(1.6, spdMult));
          const col = shiftColorForEnergy('#818CF8', loadout.energyShift);
          const baseRad = (loadout.spreadAngleDeg * Math.PI) / 180;
          const spd = loadout.spreadSpeed * spdMult;
          for (let i = 1; i <= loadout.spreadUpCount; i++) {
            const ang = -baseRad * (0.65 + (i - 1) * 0.52);
            addPlayerBullet({
              x: unit.x + 20 * scale,
              y: unit.y - 6 * scale,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              originY: unit.y,
              radius: loadout.spreadSize * scale,
              damage: loadout.spreadDamage * dmgMult,
              color: col,
              kind: 'spread',
              age: 0,
              maxAge: 2.0,
              pierce: loadout.normalPierce,
              hitIds: new Set(),
              trail: loadout.normalTrail,
            });
          }
          for (let i = 1; i <= loadout.spreadDownCount; i++) {
            const ang = baseRad * (0.65 + (i - 1) * 0.52);
            addPlayerBullet({
              x: unit.x + 20 * scale,
              y: unit.y + 6 * scale,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              originY: unit.y,
              radius: loadout.spreadSize * scale,
              damage: loadout.spreadDamage * dmgMult,
              color: col,
              kind: 'spread',
              age: 0,
              maxAge: 2.0,
              pierce: loadout.normalPierce,
              hitIds: new Set(),
              trail: loadout.normalTrail,
            });
          }
        }
      }

      // 3. Twin parallel bolts
      if (loadout.twinPairs > 0) {
        unit.timers.twin -= dt;
        if (unit.timers.twin <= 0) {
          unit.timers.twin = 1 / (loadout.twinRate * Math.min(1.6, spdMult));
          const col = shiftColorForEnergy('#38BDF8', loadout.energyShift);
          for (let pair = 0; pair < loadout.twinPairs; pair++) {
            const gap = (loadout.twinGap + pair * 14) * scale;
            for (const sign of [-1, 1]) {
              addPlayerBullet({
                x: unit.x + 20 * scale,
                y: unit.y + sign * gap,
                vx: loadout.twinSpeed * spdMult,
                vy: 0,
                originY: unit.y + sign * gap,
                radius: loadout.twinSize * scale,
                damage: loadout.twinDamage * dmgMult,
                color: col,
                kind: 'twin',
                age: 0,
                maxAge: 1.9,
                pierce: loadout.normalPierce > 0 ? 1 : 0,
                hitIds: new Set(),
                trail: true,
              });
            }
          }
        }
      }

      // 4. Missiles (separate bottom & top counts)
      if (loadout.missileBottom > 0 || loadout.missileTop > 0) {
        unit.timers.missile -= dt;
        if (unit.timers.missile <= 0) {
          unit.timers.missile = 1 / loadout.missileRate;
          const col = shiftColorForEnergy('#F59E0B', loadout.energyShift);
          for (let i = 0; i < loadout.missileBottom; i++) {
            addPlayerBullet({
              x: unit.x + (i * 8 - 4) * scale,
              y: unit.y + (16 + i * 5) * scale,
              vx: (180 + i * 30) * spdMult,
              vy: (155 + i * 36),
              originY: unit.y,
              radius: 7.5 * scale,
              damage: loadout.missileDamage * dmgMult,
              color: col,
              kind: 'missile',
              age: 0,
              maxAge: 3.0,
              pierce: 0,
              hitIds: new Set(),
              homing: loadout.missileHoming,
              burstRadius: loadout.missileBurst,
            });
          }
          for (let i = 0; i < loadout.missileTop; i++) {
            addPlayerBullet({
              x: unit.x + (i * 8 - 4) * scale,
              y: unit.y - (16 + i * 5) * scale,
              vx: (180 + i * 30) * spdMult,
              vy: -(155 + i * 36),
              originY: unit.y,
              radius: 7.5 * scale,
              damage: loadout.missileDamage * dmgMult,
              color: col,
              kind: 'missile',
              age: 0,
              maxAge: 3.0,
              pierce: 0,
              hitIds: new Set(),
              homing: loadout.missileHoming,
              burstRadius: loadout.missileBurst,
            });
          }
          if (playFx) synthAudio.playShoot('missile');
        }
      }

      // 5. Cross sine laser (always a crisp, clean 1-pair / 2-strand double-helix!)
      if (loadout.crossPairs > 0) {
        unit.timers.cross -= dt;
        if (unit.timers.cross <= 0) {
          unit.timers.cross = 1 / loadout.crossRate;
          const col = shiftColorForEnergy('#A78BFA', loadout.energyShift);
          const signs = loadout.crossSingleMode ? [1] : [1, -1];
          const pairDmgScale = loadout.crossPairs > 1 ? loadout.crossPairs : 1;
          const tailSec =
            loadout.crossWidth >= 6.5
              ? Math.min(0.42, Math.max(0.32, (1 / Math.max(1.2, loadout.crossRate)) * 1.18))
              : 0.25;
          for (const sg of signs) {
            addPlayerBullet({
              x: unit.x + 22 * scale,
              y: unit.y,
              vx: loadout.crossSpeed * spdMult,
              vy: 0,
              originY: unit.y,
              radius: Math.max(4, loadout.crossWidth * 1.15) * scale,
              damage: loadout.crossDamage * dmgMult * pairDmgScale,
              color: col,
              kind: 'cross',
              age: 0,
              maxAge: 2.7,
              pierce: 4,
              hitIds: new Set(),
              crossAmp: loadout.crossAmp * scale,
              crossSign: sg,
              beamWidth: loadout.crossWidth * scale,
              phase: 0,
              crossTailSec: tailSec,
            });
          }
        }
      }

      // 6. Ripple expanding rings
      if (loadout.rippleCount > 0) {
        unit.timers.ripple -= dt;
        if (unit.timers.ripple <= 0) {
          unit.timers.ripple = 1 / loadout.rippleRate;
          const col = shiftColorForEnergy('#10B981', loadout.energyShift);
          for (let i = 0; i < loadout.rippleCount; i++) {
            addPlayerBullet({
              x: unit.x + (24 + i * 26) * scale,
              y: unit.y,
              vx: loadout.rippleSpeed * spdMult,
              vy: 0,
              originY: unit.y,
              radius: (13 + i * 6) * scale,
              damage: loadout.rippleDamage * dmgMult,
              color: col,
              kind: 'ripple',
              age: 0,
              maxAge: 2.3,
              pierce: 8,
              hitIds: new Set(),
              growRate: loadout.rippleGrowRate * 54,
              beamWidth: loadout.rippleThickness,
            });
          }
          if (playFx) synthAudio.playShoot('ripple');
        }
      }

      // 7. Heavy piercing beam laser
      if (loadout.laserBeams > 0) {
        unit.timers.laser -= dt;
        if (unit.timers.laser <= 0) {
          unit.timers.laser = 1 / (loadout.laserRate * Math.min(1.5, spdMult));
          const col = loadout.laserColor;
          const n = loadout.laserBeams;
          const gap = (loadout.laserWidth * 1.5 + 14) * scale;
          for (let i = 0; i < n; i++) {
            const offY = (i - (n - 1) / 2) * gap;
            addPlayerBullet({
              x: unit.x + 28 * scale,
              y: unit.y + offY,
              vx: loadout.laserSpeed * spdMult,
              vy: 0,
              originY: unit.y + offY,
              radius: Math.max(5, loadout.laserWidth * 0.6) * scale,
              damage: loadout.laserDamage * dmgMult,
              color: col,
              kind: 'laser',
              age: 0,
              maxAge: 1.5,
              pierce: 12,
              hitIds: new Set(),
              beamLen: loadout.laserLen * scale,
              beamWidth: loadout.laserWidth * scale,
              trail: loadout.laserTrailGlow,
            });
          }
          if (playFx) synthAudio.playShoot('laser');
        }
      }

      // 8. Rear defense shots
      if (loadout.backCenter || loadout.backUpCount > 0 || loadout.backDownCount > 0) {
        unit.timers.back -= dt;
        if (unit.timers.back <= 0) {
          unit.timers.back = 1 / loadout.backRate;
          const col = shiftColorForEnergy('#FB7185', loadout.energyShift);
          const spd = loadout.backSpeed * spdMult;
          if (loadout.backCenter) {
            addPlayerBullet({
              x: unit.x - 18 * scale,
              y: unit.y,
              vx: -spd,
              vy: 0,
              originY: unit.y,
              radius: loadout.backSize * scale,
              damage: loadout.backDamage * dmgMult,
              color: col,
              kind: 'back',
              age: 0,
              maxAge: 1.7,
              pierce: 1,
              hitIds: new Set(),
            });
          }
          for (let i = 1; i <= loadout.backUpCount; i++) {
            const ang = Math.PI - 0.28 * i;
            addPlayerBullet({
              x: unit.x - 16 * scale,
              y: unit.y - 4 * scale,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              originY: unit.y,
              radius: loadout.backSize * scale,
              damage: loadout.backDamage * dmgMult,
              color: col,
              kind: 'back',
              age: 0,
              maxAge: 1.7,
              pierce: 1,
              hitIds: new Set(),
            });
          }
          for (let i = 1; i <= loadout.backDownCount; i++) {
            const ang = Math.PI + 0.28 * i;
            addPlayerBullet({
              x: unit.x - 16 * scale,
              y: unit.y + 4 * scale,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              originY: unit.y,
              radius: loadout.backSize * scale,
              damage: loadout.backDamage * dmgMult,
              color: col,
              kind: 'back',
              age: 0,
              maxAge: 1.7,
              pierce: 1,
              hitIds: new Set(),
            });
          }
        }
      }

      // 9. Orbit interceptor firing
      if (loadout.orbitCount > 0 && loadout.orbitFireEnabled) {
        unit.timers.orbit -= dt;
        if (unit.timers.orbit <= 0) {
          unit.timers.orbit = 1 / loadout.orbitFireRate;
          const col = shiftColorForEnergy('#FB923C', loadout.energyShift);
          for (let i = 0; i < loadout.orbitCount; i++) {
            const ang = unit.orbitAngle + (i * Math.PI * 2) / loadout.orbitCount;
            const ox = unit.x + Math.cos(ang) * loadout.orbitRadius * scale;
            const oy = unit.y + Math.sin(ang) * loadout.orbitRadius * scale;
            addPlayerBullet({
              x: ox + 6,
              y: oy,
              vx: 760 * spdMult,
              vy: 0,
              originY: oy,
              radius: 4.5 * scale,
              damage: loadout.orbitDamage * dmgMult,
              color: col,
              kind: 'drone',
              age: 0,
              maxAge: 1.6,
              pierce: 0,
              hitIds: new Set(),
            });
          }
        }
      }

      // 10. Escort drones (consolidates visual shot count under heavy load without losing DPS)
      if (loadout.droneCount > 0) {
        unit.timers.drone -= dt;
        if (unit.timers.drone <= 0) {
          const denseLoad = s.playerBullets.length >= 132;
          unit.timers.drone = (denseLoad ? 1.25 : 1) / loadout.droneFireRate;
          const dmgConsolidate = denseLoad ? 1.25 : 1;
          const col = shiftColorForEnergy('#67E8F9', loadout.energyShift);
          for (let i = 0; i < loadout.droneCount; i++) {
            const dp = unit.dronePos[i] ?? {x: unit.x - 36, y: unit.y};
            if (loadout.droneLaserSync) {
              addPlayerBullet({
                x: dp.x + 14,
                y: dp.y,
                vx: 1120 * spdMult,
                vy: 0,
                originY: dp.y,
                radius: 4.5 * scale,
                damage: loadout.droneDamage * 1.4 * dmgMult * dmgConsolidate,
                color: loadout.laserColor || col,
                kind: 'laser',
                age: 0,
                maxAge: 1.3,
                pierce: 4,
                hitIds: new Set(),
                beamLen: 52 * scale,
                beamWidth: 5 * scale,
              });
            } else {
              addPlayerBullet({
                x: dp.x + 10,
                y: dp.y,
                vx: 840 * spdMult,
                vy: 0,
                originY: dp.y,
                radius: loadout.droneBulletSize * scale,
                damage: loadout.droneDamage * dmgMult * dmgConsolidate,
                color: col,
                kind: 'drone',
                age: 0,
                maxAge: 1.8,
                pierce: 0,
                hitIds: new Set(),
              });
            }
            if (loadout.droneMissileSync && i < 2) {
              addPlayerBullet({
                x: dp.x,
                y: dp.y,
                vx: 260 * spdMult,
                vy: i === 0 ? -90 : 90,
                originY: dp.y,
                radius: 5.5 * scale,
                damage: loadout.missileDamage * 0.6 * dmgMult,
                color: '#FBBF24',
                kind: 'missile',
                age: 0,
                maxAge: 2.2,
                pierce: 0,
                hitIds: new Set(),
                homing: true,
                burstRadius: 20,
              });
            }
          }
        }
      }
    };

    const updateSimulation = (dt: number) => {
      const s = simRef.current;
      const p = propsRef.current;
      const playing = p.gameState === 'PLAYING' || p.isDemo;
      if (!playing) return;

      const course = COURSES[p.courseId];
      const effectiveCorrect = p.isDemo ? p.demoLevel : p.totalCorrect;
      const squad = getCachedSquad(p.patternId, effectiveCorrect);

      s.time += dt;
      s.bgOffset += course.scrollSpeed * dt;
      if (s.shakeTimer > 0) s.shakeTimer = Math.max(0, s.shakeTimer - dt);
      if (s.redFlashTimer > 0) s.redFlashTimer = Math.max(0, s.redFlashTimer - dt);
      if (s.whiteFlashTimer > 0) s.whiteFlashTimer = Math.max(0, s.whiteFlashTimer - dt);
      if (s.invulnTimer > 0) s.invulnTimer = Math.max(0, s.invulnTimer - dt);
      if (s.piercePendingWarnTimer > 0) s.piercePendingWarnTimer = Math.max(0, s.piercePendingWarnTimer - dt);
      if (s.comboTimer > 0) {
        s.comboTimer -= dt;
        if (s.comboTimer <= 0) s.combo = 0;
      }

      // Background parallax
      for (const st of s.stars) {
        st.x -= st.speed * dt;
        if (st.x < 0) {
          st.x = BATTLE_W + 4;
          st.y = Math.random() * BATTLE_H;
        }
      }
      for (const b of s.buildingsFar) {
        b.x -= course.scrollSpeed * 0.25 * dt;
        if (b.x + b.w < 0) b.x += 18 * 92;
      }
      for (const b of s.buildingsNear) {
        b.x -= course.scrollSpeed * 0.52 * dt;
        if (b.x + b.w < 0) b.x += 14 * 118;
      }

      // Sync squad units array length (for demo or direct reset jumps)
      while (s.units.length < squad.units.length) {
        const slot = s.units.length;
        const off = getFormationOffset(slot);
        const anchor = s.units[0] ?? {x: 220, y: BATTLE_H / 2};
        s.units.push(makeUnitRuntime(slot, anchor.x + off.dx, anchor.y + off.dy, !p.isDemo));
      }
      if (s.units.length > squad.units.length) {
        s.units.length = squad.units.length;
      }

      // === CINEMATIC 15-SECOND ENDING CHOREOGRAPHY (Q100 CLEAR) ===
      if (s.endingMode) {
        s.endingTime = Math.min(15, s.endingTime + dt);
        const et = s.endingTime;

        // Clear all active threats in one celebratory chain burst on frame 1
        if (!s.endingClearDone) {
          s.endingClearDone = true;
          for (const en of s.enemies) {
            spawnExplosion(en.x, en.y, '#FDE047', 10, Math.max(16, en.radius), en.isElite);
          }
          s.enemies = [];
          if (s.boss) {
            spawnExplosion(s.boss.x, s.boss.y, '#FDE047', 28, 72, true);
            spawnExplosion(s.boss.x - 36, s.boss.y - 24, '#22D3EE', 16, 48, true);
            s.boss = null;
          }
          for (let i = 0; i < s.enemyBullets.length; i += 2) {
            const eb = s.enemyBullets[i];
            pushParticle({
              x: eb.x,
              y: eb.y,
              vx: 0,
              vy: 0,
              life: 0.38,
              maxLife: 0.38,
              size: 10,
              color: '#FDE047',
              ring: true,
              grow: 95,
            });
          }
          s.enemyBullets = [];
          s.playerBullets = [];
          if (!p.isDemo) synthAudio.playExplosion(true);
        }

        // Accelerate starfield into golden/crimson hyperspace warp streaks
        const warpRamp =
          et < 2.2
            ? 1 + (et / 2.2) * 1.8
            : et < 11.2
              ? 2.8 + Math.min(7.8, ((et - 2.2) / 5.5) * 7.8)
              : 10.6 - ((et - 11.2) / 3.8) * 6.5;
        s.bgOffset += course.scrollSpeed * warpRamp * dt;
        for (const st of s.stars) {
          st.x -= st.speed * warpRamp * 1.35 * dt;
          if (st.x < -80) {
            st.x = BATTLE_W + 40;
            st.y = Math.random() * BATTLE_H;
          }
        }

        // Celebratory shockwave pulses + sound cues across the 3 phases
        s.endingWaveTimer -= dt;
        if (s.endingWaveTimer <= 0 && s.units[0]) {
          const isClimax = et >= 11.0;
          s.endingWaveTimer = isClimax ? 0.65 : 1.35;
          pushParticle({
            x: s.units[0].x,
            y: s.units[0].y,
            vx: 0,
            vy: 0,
            life: 0.9,
            maxLife: 0.9,
            size: 24,
            color: isClimax ? '#FB7185' : '#FDE047',
            ring: true,
            grow: 520,
          });
          if (et > 3.2 && et < 3.9 && !p.isDemo) {
            synthAudio.playLevelUp();
          } else if (et > 11.0 && et < 11.6 && !p.isDemo) {
            synthAudio.playWarning();
            s.whiteFlashTimer = 0.45;
          }
        }

        // Glide the 4 maxed fighters smoothly into a majestic V-formation
        const vOffsets = [
          {dx: 0, dy: 0},
          {dx: -86, dy: -98},
          {dx: -86, dy: 98},
          {dx: -178, dy: 0},
        ];
        const centerTargetX =
          et < 2.5 ? BATTLE_W * 0.42 : et < 11.2 ? BATTLE_W * 0.5 + Math.sin(et * 0.7) * 32 : BATTLE_W * 0.52;
        const centerTargetY = BATTLE_H * 0.5 + Math.sin(et * 1.15) * 18;
        for (let i = 0; i < s.units.length; i++) {
          const u = s.units[i];
          const uState = squad.units[i];
          const vo = vOffsets[i] ?? {dx: -120, dy: (i % 2 === 0 ? 1 : -1) * 80};
          const tx = centerTargetX + vo.dx;
          const ty = centerTargetY + vo.dy + Math.sin(et * 2.0 + i * 0.8) * 6;
          u.x += (tx - u.x) * Math.min(1, 2.4 * dt);
          u.y += (ty - u.y) * Math.min(1, 2.4 * dt);
          u.vx = (tx - u.x) * 2.2;
          u.vy = (ty - u.y) * 2.2;
          u.tilt += (Math.max(-0.16, Math.min(0.16, u.vy * 0.001)) - u.tilt) * Math.min(1, 6 * dt);
          if (uState) {
            u.orbitAngle += (uState.loadout.orbitSpinSpeed + 1.8) * dt;
            for (let d = 0; d < uState.loadout.droneCount; d++) {
              const dtgtX = u.x - 38 - d * 18;
              const dtgtY = u.y + Math.sin(et * 3.6 + d * 1.6) * (24 + d * 10);
              if (!u.dronePos[d]) u.dronePos[d] = {x: dtgtX, y: dtgtY};
              u.dronePos[d].x += (dtgtX - u.dronePos[d].x) * Math.min(1, 7 * dt);
              u.dronePos[d].y += (dtgtY - u.dronePos[d].y) * Math.min(1, 7 * dt);
            }
          }
          if (u.pulseTimer > 0) u.pulseTimer = Math.max(0, u.pulseTimer - dt);
        }

        // Update particles & callouts during ending
        for (let i = s.particles.length - 1; i >= 0; i--) {
          const pt = s.particles[i];
          pt.life -= dt;
          if (pt.life <= 0) {
            s.particles.splice(i, 1);
            continue;
          }
          pt.x += pt.vx * dt;
          pt.y += pt.vy * dt;
          if (pt.ring && pt.grow) pt.size += pt.grow * dt;
          if (pt.shard && pt.rot !== undefined && pt.vrot !== undefined) pt.rot += pt.vrot * dt;
        }
        for (let i = s.callouts.length - 1; i >= 0; i--) {
          const c = s.callouts[i];
          c.life -= dt;
          c.y -= 24 * dt;
          if (c.life <= 0) s.callouts.splice(i, 1);
        }
        return;
      }

      // Player fatal destruction burst
      if (s.playerDyingTimer > 0) {
        s.playerDyingTimer -= dt;
        s.playerDeadBurstAccum -= dt;
        const main = s.units[0];
        if (s.playerDeadBurstAccum <= 0 && main) {
          s.playerDeadBurstAccum = 0.14;
          spawnExplosion(
            main.x + (Math.random() - 0.5) * 90,
            main.y + (Math.random() - 0.5) * 70,
            Math.random() > 0.4 ? '#F43F5E' : '#FBBF24',
            18,
            26,
          );
          if (p.settings.screenShake) {
            s.shakeTimer = 0.18;
            s.shakeIntensity = 9;
          }
          synthAudio.playExplosion(true);
        }
        if (s.playerDyingTimer <= 0) {
          s.playerHullDestroyed = true;
          p.onFatalDestroyed();
        }
      }

      // Evasion-First Ace-Pilot Autopilot AI:
      // 1) Predict bullet/missile/beam/hull trajectories AND check the transit path
      //    so the ship never charges through a bullet to reach a "safe" lane.
      // 2) Only chase offensive alignment when the corridor is genuinely clear!
      const mainUnit = s.units[0];
      if (mainUnit && !s.playerHullDestroyed && s.playerDyingTimer <= 0) {
        let inDanger = false;

        if (s.missSequenceActive) {
          // On a quiz miss/timeout, smoothly ease into the incoming bullet's path
          const hitBullet = s.enemyBullets.find((b) => b.isPiercing);
          if (hitBullet) {
            s.autoTargetY += (Math.max(88, Math.min(BATTLE_H - 88, hitBullet.y)) - s.autoTargetY) * Math.min(1, 3.6 * dt);
          }
        } else {
          // Helper: instantaneous + predictive hazard at point (px, py) at future time tOffset
          const pointHazardAt = (px: number, py: number, tOffset: number): number => {
            let hazard = 0;

            for (const eb of s.enemyBullets) {
              if (eb.isPiercing) continue;
              const bx = eb.x + eb.vx * tOffset;
              const by = eb.y + eb.vy * tOffset;
              const dist = Math.hypot(bx - px, by - py);
              const extra = eb.kind === 'missile' ? 28 : eb.kind === 'ring' ? 16 : 0;
              const hardR = PLAYER_HIT_RADIUS + eb.radius + 18 + extra;
              const safeR = PLAYER_HIT_RADIUS + eb.radius + 64 + extra;
              const urgency = 1 / (0.22 + tOffset * 0.75);

              if (dist < hardR) {
                hazard += 40000 * urgency + (hardR - dist) * 420;
              } else if (dist < safeR) {
                const u = 1 - (dist - hardR) / (safeR - hardR);
                hazard += u * u * 3800 * urgency;
              }
            }

            // Active & charging enemy laser beam corridors + enemy hull collision avoidance
            for (const en of s.enemies) {
              if (en.kind === 'laser_frigate' && (en.chargeTimer > 0 || en.beamTimer > 0) && en.x > px - 40) {
                const dyBeam = Math.abs(py - en.y);
                if (dyBeam < PLAYER_HIT_RADIUS + 62) {
                  hazard += en.beamTimer > 0 ? 50000 : 28000;
                }
              }
              const predX =
                en.movePattern === 'hover_strafe' && en.age < (en.kind === 'carrier' ? 11.0 : en.kind === 'sniper' ? 8.5 : 6.5)
                  ? en.x + (en.stopX - en.x) * Math.min(1, 2.2 * tOffset)
                  : en.x + en.vx * tOffset;
              const predY = en.y + en.vy * tOffset;
              const eDist = Math.hypot(predX - px, predY - py);
              const hullHard = en.radius + PLAYER_HIT_RADIUS + 26;
              const hullSafe = en.radius + PLAYER_HIT_RADIUS + 82;
              const urgency = 1 / (0.24 + tOffset * 0.72);
              if (eDist < hullHard) {
                hazard += 75000 * urgency + (hullHard - eDist) * 800;
              } else if (eDist < hullSafe) {
                const u = 1 - (eDist - hullHard) / (hullSafe - hullHard);
                hazard += u * u * 18000 * urgency;
              }
            }

            if (s.boss && s.boss.dyingTimer <= 0) {
              if ((s.boss.chargeTimer > 0 || s.boss.beamTimer > 0) && s.boss.x > px - 40) {
                const beamHalf = PLAYER_HIT_RADIUS + (s.boss.tier >= 4 ? 108 : 82);
                const dyBossBeam = Math.abs(py - s.boss.y);
                if (dyBossBeam < beamHalf) {
                  hazard += s.boss.beamTimer > 0 ? 60000 : 32000;
                }
                // Strongly discourage crossing directly through the boss beam line
                if ((mainUnit.y - s.boss.y) * (py - s.boss.y) < 0 && Math.abs(mainUnit.y - s.boss.y) < beamHalf + 40) {
                  hazard += 26000;
                }
              }
            }

            return hazard;
          };

          // Helper: check safety of staying at current spot OR flying to (cx, cy)
          const evalSpot = (cx: number, cy: number): {hazard: number; pathHazard: number; stayHazard: number} => {
            let spotHazard = 0;
            // Sample destination over next 1.35s so we choose a lane that STAYS safe
            const destTimes = [0, 0.22, 0.45, 0.72, 1.0, 1.32];
            for (let k = 0; k < destTimes.length; k++) {
              spotHazard += pointHazardAt(cx, cy, destTimes[k]);
            }

            // Sample transit path from current ship position -> (cx, cy)
            // so the ship NEVER flies straight through a bullet to reach a distant gap!
            let pathHazard = 0;
            const travelDist = Math.hypot(cx - mainUnit.x, cy - mainUnit.y);
            if (travelDist > 18) {
              const transitDur = Math.min(0.85, travelDist / 520);
              const fracs = [0.25, 0.5, 0.75];
              for (let k = 0; k < fracs.length; k++) {
                const f = fracs[k];
                const sx = mainUnit.x + (cx - mainUnit.x) * f;
                const sy = mainUnit.y + (cy - mainUnit.y) * f;
                pathHazard += pointHazardAt(sx, sy, transitDur * f) * 1.15;
              }
            }

            // Also penalize staying where a bullet is approaching on the exact same line
            const stayHazard = Math.max(
              pointHazardAt(cx, cy, 0),
              pointHazardAt(cx, cy, 0.28),
              pointHazardAt(cx, cy, 0.56),
            );

            return {hazard: spotHazard + pathHazard, pathHazard, stayHazard};
          };

          // Pick primary offensive target (boss > high-threat/close enemies) and smooth transitions
          let rawPrimaryY = s.smoothPrimaryY;
          if (s.boss && s.boss.dyingTimer <= 0) {
            if (s.boss.chargeTimer > 0 || s.boss.beamTimer > 0) {
              // Hold a clean flank position during beam fire instead of darting back into it
              const flankSign = mainUnit.y >= s.boss.y ? 1 : -1;
              rawPrimaryY = Math.max(96, Math.min(BATTLE_H - 96, s.boss.y + flankSign * 145));
            } else {
              rawPrimaryY = s.boss.y;
            }
          } else if (s.enemies.length > 0) {
            let bestPri = -Infinity;
            for (const en of s.enemies) {
              if (en.x < 120 || en.x > BATTLE_W + 20) continue;
              const threatBonus =
                en.kind === 'laser_frigate' || en.kind === 'bomber' || en.kind === 'sniper'
                  ? 180
                  : en.kind === 'heavy' || en.kind === 'carrier' || en.kind === 'shield_aegis' || en.kind === 'swarm_hive'
                    ? 140
                    : en.isElite
                      ? 120
                      : 0;
              const proximity = (BATTLE_W - en.x) * 0.4;
              const alignment = -Math.abs(en.y - mainUnit.y) * 0.25;
              const pri = threatBonus + proximity + alignment;
              if (pri > bestPri) {
                bestPri = pri;
                rawPrimaryY = Math.max(90, Math.min(BATTLE_H - 90, en.y));
              }
            }
          } else {
            // Gently glide near current lane instead of snapping back to center
            rawPrimaryY = mainUnit.y * 0.65 + (BATTLE_H / 2) * 0.35;
          }
          s.smoothPrimaryY += (rawPrimaryY - s.smoothPrimaryY) * Math.min(1, 3.8 * dt);
          const primaryY = s.smoothPrimaryY;

          // Check whether current position is threatened anywhere over next 0.9s
          const curCheck = evalSpot(mainUnit.x, mainUnit.y);
          inDanger = curCheck.stayHazard > 180 || curCheck.hazard > 650;

          // Evaluate 16 vertical lanes x 4 horizontal depth columns = 64 candidates
          const xCols = [115, 175, 240, 305];
          const ySteps = 16;
          let bestX = mainUnit.x;
          let bestY = mainUnit.y;
          let bestScore = -Infinity;

          for (let xi = 0; xi < xCols.length; xi++) {
            const cx = xCols[xi];
            for (let yi = 0; yi < ySteps; yi++) {
              const cy = 78 + (yi / (ySteps - 1)) * (BATTLE_H - 156);
              const safety = evalSpot(cx, cy);

              // Offensive alignment: full weight when safe, near-zero when dodging!
              let offense = -Math.abs(cy - primaryY) * 1.4;
              if (s.enemies.length > 0) {
                let laneHits = 0;
                for (const en of s.enemies) {
                  if (en.x > cx + 40 && en.x < BATTLE_W - 10) {
                    const dy = Math.abs(en.y - cy);
                    if (dy < 38) laneHits += 1.0;
                    else if (dy < 74) laneHits += 0.35;
                  }
                }
                offense += Math.min(260, laneHits * 78);
              }
              const offenseWeight = inDanger ? 0.12 : 1.0;

              const wallPad = Math.min(cy - 76, BATTLE_H - 76 - cy);
              const wallPenalty = wallPad < 38 ? (38 - wallPad) * 2.5 : 0;
              const depthPref = -Math.abs(cx - 215) * (inDanger ? 0.25 : 0.65);
              const moveDist = Math.hypot(cx - mainUnit.x, cy - mainUnit.y);
              const moveCost = moveDist * (inDanger ? 1.35 : 0.45);
              const commitBonus =
                Math.hypot(cx - s.autoTargetX, cy - s.autoTargetY) < 48
                  ? inDanger
                    ? 240
                    : 95
                  : 0;

              const score =
                offense * offenseWeight +
                depthPref +
                commitBonus -
                safety.hazard -
                wallPenalty -
                moveCost;

              if (score > bestScore) {
                bestScore = score;
                bestX = cx;
                bestY = cy;
              }
            }
          }

          // Smooth rate-limited target tracking so the ship NEVER teleports/warps across the screen
          const blend = inDanger ? 7.5 : 3.8;
          const desiredStepX = (bestX - s.autoTargetX) * Math.min(1, blend * dt);
          const desiredStepY = (bestY - s.autoTargetY) * Math.min(1, blend * dt);
          const maxStepX = 240 * dt;
          const maxStepY = 380 * dt;
          s.autoTargetX += Math.max(-maxStepX, Math.min(maxStepX, desiredStepX));
          s.autoTargetY += Math.max(-maxStepY, Math.min(maxStepY, desiredStepY));
        }

        // Silky fighter inertia with bounded speed: agile dodges without any unnatural snapping
        const springK = s.missSequenceActive ? 10 : inDanger ? 22 : 14;
        const damping = s.missSequenceActive ? 5.2 : inDanger ? 7.4 : 6.0;
        const ax = (s.autoTargetX - mainUnit.x) * springK - mainUnit.vx * damping;
        const ay = (s.autoTargetY - mainUnit.y) * springK - mainUnit.vy * damping;
        mainUnit.vx += ax * dt;
        mainUnit.vy += ay * dt;

        const maxVx = inDanger ? 250 : 175;
        const maxVy = inDanger ? 385 : 275;
        mainUnit.vx = Math.max(-maxVx, Math.min(maxVx, mainUnit.vx));
        mainUnit.vy = Math.max(-maxVy, Math.min(maxVy, mainUnit.vy));

        mainUnit.x = Math.max(96, Math.min(355, mainUnit.x + mainUnit.vx * dt));
        mainUnit.y = Math.max(76, Math.min(BATTLE_H - 76, mainUnit.y + mainUnit.vy * dt));

        // Natural aircraft bank angle proportional to vertical speed
        const targetTilt = Math.max(-0.32, Math.min(0.32, mainUnit.vy * 0.00072));
        mainUnit.tilt += (targetTilt - mainUnit.tilt) * Math.min(1, 10 * dt);
      }

      // Move wingmen smoothly into escort formation with soft spring lag
      for (let i = 0; i < s.units.length; i++) {
        const u = s.units[i];
        const unitState = squad.units[i];
        if (!unitState) continue;
        if (u.warpTimer > 0) u.warpTimer = Math.max(0, u.warpTimer - dt);
        if (u.pulseTimer > 0) u.pulseTimer = Math.max(0, u.pulseTimer - dt);
        u.orbitAngle += unitState.loadout.orbitSpinSpeed * dt;

        if (i > 0 && mainUnit) {
          const off = getFormationOffset(i);
          const wx = Math.max(66, mainUnit.x + off.dx + Math.sin(s.time * 1.1 + i * 2.1) * 10);
          const wy = Math.max(64, Math.min(BATTLE_H - 64, mainUnit.y + off.dy + Math.sin(s.time * 1.65 + i * 1.7) * 16));
          const k = u.warpTimer > 0 ? 11 : 16;
          const d = u.warpTimer > 0 ? 5.2 : 6.2;
          u.vx += ((wx - u.x) * k - u.vx * d) * dt;
          u.vy += ((wy - u.y) * k - u.vy * d) * dt;
          u.x += u.vx * dt;
          u.y += u.vy * dt;
          const targetTilt = Math.max(-0.28, Math.min(0.28, u.vy * 0.00075));
          u.tilt += (targetTilt - u.tilt) * Math.min(1, 8 * dt);
        }

        // Smooth escort drone positions
        for (let d = 0; d < unitState.loadout.droneCount; d++) {
          const scale = getWingmanScale(i);
          const form = [
            {dx: -16, dy: -46},
            {dx: -16, dy: 46},
            {dx: -44, dy: -78},
            {dx: -44, dy: 78},
          ][d] ?? {dx: -36, dy: 0};
          const tx = u.x + form.dx * scale;
          const ty = u.y + form.dy * scale + Math.sin(s.time * 3.4 + d * 1.5) * 6;
          if (!u.dronePos[d]) u.dronePos[d] = {x: tx, y: ty};
          u.dronePos[d].x += (tx - u.dronePos[d].x) * Math.min(1, 10 * dt);
          u.dronePos[d].y += (ty - u.dronePos[d].y) * Math.min(1, 10 * dt);
        }

        fireUnitWeapons(u, unitState.loadout, dt, p.isDemo);
      }

      // Closed-loop Dynamic Combat Director:
      // Continuously measures real player DPS, live enemy crowding, and kill tempo,
      // dynamically tuning enemy HP, incoming damage relief, and wave pacing so the
      // battlefield stays brisk, readable, and exhilarating from Q1 through OVERDRIVE.
      const band = getEnemyBand(effectiveCorrect);
      const maxLive = Math.min(MAX_ENEMIES, band.max);
      const hasTargets = s.enemies.length > 0 || (s.boss !== null && s.boss.dyingTimer <= 0);
      if (hasTargets) {
        s.damageWindowTimer += dt;
        if (s.damageWindowTimer >= 0.45) {
          const sampleDps = s.damageWindowAccum / Math.max(0.25, s.damageWindowTimer);
          const prior = estimateSquadDps(p.patternId, effectiveCorrect);
          if (sampleDps > prior * 0.08) {
            const clampedSample = Math.max(prior * 0.25, Math.min(prior * 1.85, sampleDps));
            const alpha = s.measuredDpsConf < 0.2 ? 0.55 : 0.26;
            s.measuredDps = s.measuredDps <= 0 ? clampedSample : s.measuredDps * (1 - alpha) + clampedSample * alpha;
            s.measuredDpsConf = Math.min(1, s.measuredDpsConf + 0.16);
          }
          s.damageWindowAccum = 0;
          s.damageWindowTimer = 0;
        }
      }

      s.directorTimer += dt;
      if (s.directorTimer >= 0.25) {
        const dStep = s.directorTimer;
        s.directorTimer = 0;
        // Prune kill timestamps to rolling 3.2s window
        const cutoff = s.time - 3.2;
        while (s.killTimestamps.length > 0 && s.killTimestamps[0] < cutoff) {
          s.killTimestamps.shift();
        }
        const liveCount = s.enemies.length;
        const avgAge =
          liveCount > 0
            ? s.enemies.reduce((acc, en) => acc + en.age, 0) / liveCount
            : 0;
        const crowdErr = (liveCount - band.ideal) / Math.max(1.5, band.max - band.ideal);
        // Positive = overwhelmed / too spongy; Negative = clearing too fast / empty
        const ageErr = liveCount > 0 ? (avgAge - 2.8) / 3.2 : -0.45;

        let targetHpMult = s.directorHpMult;
        if (crowdErr > 0.2 || avgAge > 4.2) {
          // Crowding or lingering enemies -> aggressively soften upcoming enemy HP
          const drop = Math.max(0, crowdErr * 0.48) + Math.max(0, ageErr * 0.32);
          targetHpMult -= drop * dStep * 1.45;
        } else if (liveCount <= band.min && s.killTimestamps.length >= Math.max(2, Math.round(band.min))) {
          // Shredding waves effortlessly with empty space -> modestly lift HP so shots feel juicy
          targetHpMult += 0.28 * dStep;
        } else {
          // Gently relax toward neutral baseline
          targetHpMult += (1.0 - targetHpMult) * 0.18 * dStep;
        }
        s.directorHpMult = Math.max(0.24, Math.min(1.75, targetHpMult));

        // Dynamic spawn rate multiplier: faster when sparse, calmer when crowded
        const desiredSpawnMult = Math.max(
          0.42,
          Math.min(2.25, 1.0 - crowdErr * 0.95 + (liveCount <= band.min - 1 ? 0.55 : 0)),
        );
        s.directorSpawnMult += (desiredSpawnMult - s.directorSpawnMult) * Math.min(1, dStep * 3.0);

        // Live damage relief: if already crowded, help player carve through cleanly with juicy pops
        const desiredDmgRelief =
          liveCount >= band.max - 1
            ? 2.25
            : crowdErr > 0.35
              ? 1.0 + crowdErr * 1.25
              : avgAge > 5.0
                ? 1.0 + Math.min(0.85, (avgAge - 5.0) * 0.28)
                : 1.0;
        s.directorDamageMult += (desiredDmgRelief - s.directorDamageMult) * Math.min(1, dStep * 3.2);
      }

      // Enemy wave spawning (driven by dynamic density band & kill tempo)
      if (!s.boss) {
        s.spawnTimer -= dt;
        const underMin = s.enemies.length < band.min;
        const criticallyEmpty = s.enemies.length === 0;
        if (
          s.enemies.length < maxLive &&
          (criticallyEmpty || (underMin && s.spawnTimer <= 0.35) || s.spawnTimer <= 0)
        ) {
          spawnEnemyWave(p.courseId, effectiveCorrect);
          const baseInterval = getBaseWaveInterval(effectiveCorrect);
          s.spawnTimer = Math.max(0.45, Math.min(3.4, baseInterval / Math.max(0.42, s.directorSpawnMult)));
        }
      }

      // Pre-scan once per tick so bullet-vs-bullet interception is skipped when no enemy missiles exist
      let hasEnemyMissiles = false;
      for (let j = 0; j < s.enemyBullets.length; j++) {
        const eb = s.enemyBullets[j];
        if (!eb.isPiercing && eb.kind === 'missile') {
          hasEnemyMissiles = true;
          break;
        }
      }

      // Update player bullets
      for (let i = s.playerBullets.length - 1; i >= 0; i--) {
        const b = s.playerBullets[i];
        b.age += dt;
        if (b.kind === 'missile') {
          if (b.age < 0.28) {
            b.vy *= 1 - 1.9 * dt;
            b.vx += 460 * dt;
          } else {
            b.vx = Math.min(920, b.vx + 560 * dt);
            let target: {x: number; y: number} | null = null;
            if (b.homing) {
              if (s.boss && s.boss.dyingTimer <= 0) {
                target = s.boss;
              } else {
                let bestD = Infinity;
                for (const en of s.enemies) {
                  if (en.x > b.x - 30) {
                    const d = Math.hypot(en.x - b.x, en.y - b.y);
                    if (d < bestD) {
                      bestD = d;
                      target = en;
                    }
                  }
                }
              }
            }
            if (target) {
              const desiredVy = ((target.y - b.y) / Math.max(80, target.x - b.x)) * b.vx;
              b.vy += (Math.max(-460, Math.min(460, desiredVy)) - b.vy) * Math.min(1, 6.5 * dt);
            } else {
              b.vy *= 1 - 4.2 * dt;
            }
          }
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          if (s.particles.length < MAX_PARTICLES * 0.7 && Math.random() < 0.22) {
            pushParticle({
              x: b.x - 6,
              y: b.y,
              vx: -40,
              vy: (Math.random() - 0.5) * 18,
              life: 0.16,
              maxLife: 0.16,
              size: 2.2,
              color: '#FDE68A',
            });
          }
        } else if (b.kind === 'cross') {
          b.x += b.vx * dt;
          const amp = b.crossAmp ?? 24;
          const sg = b.crossSign ?? 1;
          b.y = b.originY + Math.sin(b.age * 13 + (b.phase ?? 0)) * amp * sg;
        } else if (b.kind === 'ripple') {
          b.x += b.vx * dt;
          b.radius += (b.growRate ?? 60) * dt;
        } else {
          b.x += b.vx * dt;
          b.y += b.vy * dt;
        }

        const rightExit = b.kind === 'cross' ? BATTLE_W + 120 + Math.abs(b.vx) * (b.crossTailSec ?? 0.28) : BATTLE_W + 120;
        let remove = b.age >= b.maxAge || b.x > rightExit || b.x < -120 || b.y < -120 || b.y > BATTLE_H + 120;

        // Intercept destructible enemy bullets! (Skipped completely when no enemy missiles exist)
        if (!remove && hasEnemyMissiles) {
          for (let j = s.enemyBullets.length - 1; j >= 0; j--) {
            const eb = s.enemyBullets[j];
            // Enemy attacks are basically piercing bullets: only homing missiles can be shot down
            if (eb.isPiercing || eb.kind !== 'missile') {
              continue;
            }
            const hitR = b.radius + eb.radius + (b.kind === 'laser' ? 10 : 6);
            if (Math.hypot(b.x - eb.x, b.y - eb.y) < hitR) {
              eb.hp -= b.damage;
              if (eb.hp <= 0) {
                spawnExplosion(eb.x, eb.y, '#38BDF8', 4, 8);
                s.enemyBullets.splice(j, 1);
                s.score += 40;
                s.questionCombatScore += 40;
              }
              if (b.pierce <= 0 && b.kind !== 'ripple' && b.kind !== 'laser') {
                remove = true;
                break;
              }
            }
          }
        }

        // Helper to process enemy destruction cleanly (used by direct hits AND missile splash)
        const destroyEnemyAt = (idx: number) => {
          const dead = s.enemies[idx];
          if (!dead) return;
          s.enemiesDefeated += 1;
          s.killTimestamps.push(s.time);
          s.combo += 1;
          s.comboTimer = 3.2;
          const killPts = Math.round(dead.scoreValue * (1 + Math.min(s.combo * 0.08, 4.0)));
          s.score += killPts;
          s.questionCombatScore += killPts;
          const big =
            dead.isElite ||
            dead.kind === 'heavy' ||
            dead.kind === 'carrier' ||
            dead.kind === 'laser_frigate' ||
            dead.kind === 'swarm_hive' ||
            dead.kind === 'shield_aegis';
          spawnExplosion(dead.x, dead.y, dead.accent, big ? 26 : 12, dead.radius * (big ? 1.15 : 0.9), big);
          if (big && p.settings.screenShake) {
            s.shakeTimer = Math.max(s.shakeTimer, 0.14);
            s.shakeIntensity = Math.max(s.shakeIntensity, dead.isElite ? 6 : 4);
          }
          if (!p.isDemo) synthAudio.playExplosion(big);

          // Splitter crystals burst into 2 fast mini-drones (paused while a boss is active)
          const splitCap = Math.min(MAX_ENEMIES, getEnemyBand(effectiveCorrect).max);
          if (!s.boss && dead.splitCount > 0 && s.enemies.length < splitCap) {
            const dpsNow = getEffectiveDps(p.patternId, effectiveCorrect);
            for (const sg of [-1, 1]) {
              if (s.enemies.length >= splitCap) break;
              s.enemies.push(
                createEnemy('drone', dead.x + 8, Math.max(82, Math.min(BATTLE_H - 82, dead.y + sg * 24)), 'swoop_dive', effectiveCorrect, dpsNow, {
                  vx: -200,
                  amp: 48 * sg,
                  hpMult: 0.65,
                  radiusOverride: 13,
                  fireDelay: 1.0 + Math.random() * 0.4,
                }),
              );
            }
          }
          s.enemies.splice(idx, 1);
        };

        // Hit enemies
        if (!remove) {
          for (let j = s.enemies.length - 1; j >= 0; j--) {
            const en = s.enemies[j];
            if (!en || b.hitIds.has(en.id)) continue;
            const halfLen = b.kind === 'laser' ? (b.beamLen ?? 40) * 0.5 : 0;
            const dx = Math.abs(b.x - en.x);
            const dy = Math.abs(b.y - en.y);
            let hit = false;
            if (b.kind === 'laser') {
              hit = dx < en.radius + halfLen && dy < en.radius + (b.beamWidth ?? 4) * 0.75 + 4;
            } else if (b.kind === 'cross') {
              const maxBack = Math.min(b.crossTailSec ?? 0.25, b.age);
              const tBack = Math.max(0, Math.min(maxBack, (b.x - en.x) / Math.max(1, b.vx)));
              const cx = b.x - b.vx * tBack;
              const cy = b.originY + Math.sin((b.age - tBack) * 13 + (b.phase ?? 0)) * (b.crossAmp ?? 24) * (b.crossSign ?? 1);
              hit = Math.hypot(cx - en.x, cy - en.y) < b.radius + en.radius + 3;
            } else {
              hit = Math.hypot(b.x - en.x, b.y - en.y) < b.radius + en.radius + 3;
            }
            if (hit) {
              b.hitIds.add(en.id);
              // Track raw player DPS before director relief so measuredDps reflects true firepower
              s.damageWindowAccum += b.damage;
              const ageRelief = en.age > 6.5 ? 1 + Math.min(1.1, (en.age - 6.5) * 0.25) : 1;
              en.hp -= b.damage * s.directorDamageMult * ageRelief;
              en.flashTimer = 0.06;
              if (b.kind === 'missile' && b.burstRadius) {
                spawnExplosion(b.x, b.y, '#FB923C', 8, b.burstRadius * 0.55);
                const splashKilledIds: number[] = [];
                for (const other of s.enemies) {
                  if (other.id !== en.id && Math.hypot(other.x - b.x, other.y - b.y) < b.burstRadius + other.radius) {
                    const splashDmg = b.damage * 0.45;
                    s.damageWindowAccum += splashDmg;
                    other.hp -= splashDmg * s.directorDamageMult;
                    other.flashTimer = 0.05;
                    if (other.hp <= 0) splashKilledIds.push(other.id);
                  }
                }
                if (en.hp <= 0) {
                  destroyEnemyAt(j);
                }
                for (let k = s.enemies.length - 1; k >= 0; k--) {
                  if (splashKilledIds.includes(s.enemies[k].id)) {
                    destroyEnemyAt(k);
                  }
                }
              } else {
                if (s.particles.length < MAX_PARTICLES * 0.65) {
                  pushParticle({
                    x: en.x - 6,
                    y: en.y + (Math.random() - 0.5) * 16,
                    vx: -90 - Math.random() * 80,
                    vy: (Math.random() - 0.5) * 110,
                    life: 0.13,
                    maxLife: 0.13,
                    size: 2.3,
                    color: b.color,
                  });
                }
                if (en.hp <= 0) {
                  destroyEnemyAt(j);
                }
              }
              if (b.hitIds.size > b.pierce) {
                remove = true;
                break;
              }
            }
          }
        }

        // Hit boss
        if (!remove && s.boss && s.boss.dyingTimer <= 0 && !b.hitIds.has(s.boss.id)) {
          const boss = s.boss;
          const halfLen = b.kind === 'laser' ? (b.beamLen ?? 40) * 0.5 : 0;
          let hit = false;
          let hitX = b.x;
          let hitY = b.y;
          if (b.kind === 'laser') {
            hit = Math.abs(b.x - boss.x) < boss.radius + halfLen && Math.abs(b.y - boss.y) < boss.radius + (b.beamWidth ?? 4) * 0.7;
          } else if (b.kind === 'cross') {
            const maxBack = Math.min(b.crossTailSec ?? 0.25, b.age);
            const tBack = Math.max(0, Math.min(maxBack, (b.x - boss.x) / Math.max(1, b.vx)));
            hitX = b.x - b.vx * tBack;
            hitY = b.originY + Math.sin((b.age - tBack) * 13 + (b.phase ?? 0)) * (b.crossAmp ?? 24) * (b.crossSign ?? 1);
            hit = Math.hypot(hitX - boss.x, hitY - boss.y) < boss.radius + b.radius;
          } else {
            hit = Math.hypot(b.x - boss.x, b.y - boss.y) < boss.radius + b.radius;
          }
          if (hit) {
            b.hitIds.add(boss.id);
            s.damageWindowAccum += b.damage;
            boss.hp -= b.damage;
            boss.flashTimer = 0.05;
            pushParticle({
              x: hitX,
              y: hitY,
              vx: -100,
              vy: (Math.random() - 0.5) * 140,
              life: 0.15,
              maxLife: 0.15,
              size: 3,
              color: '#FFFFFF',
            });
            if (boss.hp <= 0) {
              boss.hp = 0;
              boss.dyingTimer = 1.45;
              s.enemyBullets = s.enemyBullets.filter((eb) => eb.isPiercing);
              s.score += 5000 * boss.tier;
              s.enemiesDefeated += 1;
              if (!p.isDemo) synthAudio.playExplosion(true);
            }
            if (b.kind === 'missile' || b.pierce === 0) {
              remove = true;
            }
          }
        }

        if (remove) s.playerBullets.splice(i, 1);
      }

      // Orbit interceptor body bullet-clearing & contact damage
      for (let uIdx = 0; uIdx < s.units.length; uIdx++) {
        const u = s.units[uIdx];
        const unitState = squad.units[uIdx];
        if (!unitState || unitState.loadout.orbitCount <= 0) continue;
        const scale = getWingmanScale(uIdx);
        for (let k = 0; k < unitState.loadout.orbitCount; k++) {
          const ang = u.orbitAngle + (k * Math.PI * 2) / unitState.loadout.orbitCount;
          const ox = u.x + Math.cos(ang) * unitState.loadout.orbitRadius * scale;
          const oy = u.y + Math.sin(ang) * unitState.loadout.orbitRadius * scale;
          for (let j = s.enemyBullets.length - 1; j >= 0; j--) {
            const eb = s.enemyBullets[j];
            // Orbit interceptors only destroy enemy homing missiles; standard enemy bullets pierce through
            if (!eb.isPiercing && eb.kind === 'missile' && Math.hypot(eb.x - ox, eb.y - oy) < eb.radius + 14 * scale) {
              spawnExplosion(eb.x, eb.y, '#FB923C', 5, 8);
              s.enemyBullets.splice(j, 1);
            }
          }
        }
      }

      // Update enemies (distinct movements, warp-ins, animated parts, & archetype-specific attacks)
      for (let i = s.enemies.length - 1; i >= 0; i--) {
        const en = s.enemies[i];
        en.age += dt;
        if (en.flashTimer > 0) en.flashTimer -= dt;
        if (en.warpTimer > 0) en.warpTimer = Math.max(0, en.warpTimer - dt);
        if (en.beamTimer > 0) en.beamTimer = Math.max(0, en.beamTimer - dt);
        en.spinAngle += dt * (en.kind === 'heli' ? 24 : 3.4);

        const aim = mainUnit ?? {x: 220, y: BATTLE_H / 2};
        const dxToPlayer = aim.x - en.x;
        const dyToPlayer = aim.y - en.y;
        const distToPlayer = Math.max(90, Math.hypot(dxToPlayer, dyToPlayer));
        en.aimAngle = Math.atan2(dyToPlayer, dxToPlayer);

        // Movement behaviors
        switch (en.movePattern) {
          case 'ribbon': {
            en.x += en.vx * dt;
            en.y = Math.max(76, Math.min(BATTLE_H - 76, en.baseY + Math.sin(en.age * en.freq + en.phase) * en.amp));
            break;
          }
          case 'swoop_dive': {
            en.x += en.vx * dt;
            if (en.x < BATTLE_W * 0.82 && en.x > BATTLE_W * 0.28) {
              en.y += Math.sign(aim.y - en.y) * Math.min(115, Math.abs(aim.y - en.y) * 1.4) * dt;
            } else {
              en.y += Math.sin(en.age * 3.2 + en.phase) * en.amp * dt;
            }
            en.y = Math.max(76, Math.min(BATTLE_H - 76, en.y));
            break;
          }
          case 'hover_strafe': {
            const stayDuration = en.kind === 'carrier' ? 11.0 : en.kind === 'sniper' ? 8.5 : 6.5;
            if (en.age < stayDuration) {
              en.x += (en.stopX - en.x) * Math.min(1, 2.2 * dt);
              const paceY = en.baseY + Math.sin(en.age * 1.4 + en.phase) * 58;
              en.y += (Math.max(92, Math.min(BATTLE_H - 92, paceY)) - en.y) * Math.min(1, 2.6 * dt);
            } else {
              en.x += en.vx * 1.05 * dt;
            }
            break;
          }
          case 'loop_arc': {
            en.x += en.vx * (en.age > 1.3 && en.age < 2.2 ? 0.45 : 1.0) * dt;
            en.y = Math.max(76, Math.min(BATTLE_H - 76, en.baseY + Math.sin(Math.min(Math.PI, en.age * en.freq)) * en.amp));
            break;
          }
          case 'dash_burst': {
            if (!en.dashed && en.x < BATTLE_W * 0.72) {
              en.dashed = true;
              en.vx *= 2.0;
              pushParticle({
                x: en.x + en.radius,
                y: en.y,
                vx: 140,
                vy: 0,
                life: 0.25,
                maxLife: 0.25,
                size: 10,
                color: en.accent,
                ring: true,
              });
            }
            en.x += en.vx * dt;
            en.y = Math.max(76, Math.min(BATTLE_H - 76, en.baseY + Math.sin(en.age * 2.4 + en.phase) * 28));
            break;
          }
          case 'sine':
          default: {
            en.x += en.vx * dt;
            en.y = Math.max(76, Math.min(BATTLE_H - 76, en.baseY + Math.sin(en.age * en.freq + en.phase) * en.amp));
            break;
          }
        }

        // Natural fly-by peel: advancing enemies bank away from the player's lane
        // instead of flying straight through the player hull.
        if (mainUnit && !s.playerHullDestroyed && en.x < mainUnit.x + 240 && en.x > mainUnit.x - 110) {
          const dyFromPlayer = en.y - mainUnit.y;
          const safeVert = en.radius + PLAYER_HIT_RADIUS + 54;
          if (Math.abs(dyFromPlayer) < safeVert) {
            const steerDir = dyFromPlayer >= 0 ? 1 : -1;
            const push = (safeVert - Math.abs(dyFromPlayer)) * 5.2;
            en.y = Math.max(70, Math.min(BATTLE_H - 70, en.y + steerDir * push * dt));
            en.baseY = Math.max(76, Math.min(BATTLE_H - 76, en.baseY + steerDir * push * 0.65 * dt));
          }
        }

        // Soft separation between nearby enemies so formations stay clean & readable
        for (let k = i - 1; k >= 0; k--) {
          const other = s.enemies[k];
          const sdx = en.x - other.x;
          const sdy = en.y - other.y;
          const minSep = en.radius + other.radius + 14;
          const dSq = sdx * sdx + sdy * sdy;
          if (dSq > 0.01 && dSq < minSep * minSep) {
            const d = Math.sqrt(dSq);
            const overlap = (minSep - d) * 0.5;
            const nx = sdx / d;
            const ny = sdy / d;
            en.x += nx * overlap * Math.min(1, 5.5 * dt);
            en.y = Math.max(72, Math.min(BATTLE_H - 72, en.y + ny * overlap * Math.min(1, 5.5 * dt)));
            other.x -= nx * overlap * Math.min(1, 5.5 * dt);
            other.y = Math.max(72, Math.min(BATTLE_H - 72, other.y - ny * overlap * Math.min(1, 5.5 * dt)));
          }
        }

        // Final hard anti-overlap guarantee during normal flight
        if (mainUnit && !s.missSequenceActive && !s.playerHullDestroyed) {
          const hdx = en.x - mainUnit.x;
          const hdy = en.y - mainUnit.y;
          const hardMin = en.radius + PLAYER_HIT_RADIUS + 20;
          const hDist = Math.hypot(hdx, hdy);
          if (hDist < hardMin) {
            const ang = hDist > 0.1 ? Math.atan2(hdy, hdx) : (en.id % 2 === 0 ? -Math.PI * 0.35 : Math.PI * 0.35);
            en.x = mainUnit.x + Math.cos(ang) * hardMin;
            en.y = Math.max(70, Math.min(BATTLE_H - 70, mainUnit.y + Math.sin(ang) * hardMin));
          }
        }

        // Carrier deploys fresh mini-drones from its launch bay (paused while a boss is active)
        const liveCapNow = Math.min(MAX_ENEMIES, getEnemyBand(effectiveCorrect).max);
        if (!s.boss && en.kind === 'carrier' && en.x < BATTLE_W - 60 && en.x > 380 && s.enemies.length < liveCapNow) {
          en.specialTimer -= dt;
          if (en.specialTimer <= 0) {
            en.specialTimer = Math.max(2.9, 4.1 - effectiveCorrect * 0.012);
            const dpsNow = getEffectiveDps(p.patternId, effectiveCorrect);
            for (const sg of [-1, 1]) {
              if (s.enemies.length >= liveCapNow) break;
              s.enemies.push(
                createEnemy('drone', en.x - 24, en.y + sg * 18, 'swoop_dive', effectiveCorrect, dpsNow, {
                  vx: -235,
                  amp: 42,
                  hpMult: 0.6,
                  radiusOverride: 13,
                  fireDelay: 1.0 + Math.random() * 0.5,
                }),
              );
            }
          }
        }

        // Swarm Hive emits micro-insects & homing spore rockets!
        if (en.kind === 'swarm_hive' && en.x < BATTLE_W - 60 && en.x > 380) {
          en.specialTimer -= dt;
          if (en.specialTimer <= 0) {
            en.specialTimer = Math.max(2.5, 3.5 - en.tier * 0.22);
            if (s.enemyBullets.length < MAX_ENEMY_BULLETS - 2) {
              for (const sg of [-1, 1]) {
                s.enemyBullets.push({
                  x: en.x - 16,
                  y: en.y + sg * 14,
                  vx: -180,
                  vy: sg * 140,
                  radius: 6.5,
                  hp: 8,
                  isPiercing: false,
                  age: 0,
                  color: '#2DD4BF',
                  kind: 'missile',
                  homing: true,
                });
              }
            }
            if (!s.boss && s.enemies.length < liveCapNow) {
              const dpsNow = getEffectiveDps(p.patternId, effectiveCorrect);
              s.enemies.push(
                createEnemy('insect', en.x - 18, en.y, 'swoop_dive', effectiveCorrect, dpsNow, {
                  vx: -235,
                  amp: 64,
                  hpMult: 0.6,
                  radiusOverride: 14,
                  fireDelay: 1.0,
                }),
              );
            }
          }
        }

        // Archetype-specific attack patterns
        if ((en.kind === 'sniper' || en.kind === 'laser_frigate') && en.chargeTimer > 0) {
          en.chargeTimer -= dt;
          if (en.chargeTimer <= 0) {
            if (en.kind === 'laser_frigate') {
              // Fire massive glowing visual plasma beam across the sky!
              en.beamTimer = 0.85;
              en.fireTimer = Math.max(2.8, 4.0 - en.tier * 0.22);
              if (p.settings.screenShake) {
                s.shakeTimer = Math.max(s.shakeTimer, 0.14);
                s.shakeIntensity = Math.max(s.shakeIntensity, 4);
              }
              pushParticle({
                x: en.x - en.radius * 1.15,
                y: en.y,
                vx: 0,
                vy: 0,
                life: 0.3,
                maxLife: 0.3,
                size: 16,
                color: en.color,
                ring: true,
              });
            } else if (s.enemyBullets.length < MAX_ENEMY_BULLETS) {
              const spd = 490 + Math.min(140, effectiveCorrect * 0.85);
              s.enemyBullets.push({
                x: en.x - en.radius,
                y: en.y,
                vx: Math.cos(en.aimAngle) * spd,
                vy: Math.sin(en.aimAngle) * spd,
                radius: 7.5,
                hp: 14,
                isPiercing: false,
                age: 0,
                color: '#FB7185',
              });
              en.fireTimer = Math.max(2.1, 3.2 - effectiveCorrect * 0.009);
            }
          }
        } else {
          en.fireTimer -= dt;
          if (
            en.fireTimer <= 0 &&
            en.x < BATTLE_W - 36 &&
            en.x > (mainUnit?.x ?? 220) + 190 &&
            s.enemyBullets.length < MAX_ENEMY_BULLETS
          ) {
            const spd = 235 + Math.min(145, effectiveCorrect * 1.0);
            if (en.kind === 'sniper') {
              en.chargeTimer = 0.85;
            } else if (en.kind === 'laser_frigate') {
              en.chargeTimer = 0.9;
            } else if (en.kind === 'bomber') {
              // Launches curved homing enemy missile salvo!
              en.fireTimer = Math.max(1.5, 2.5 - en.tier * 0.18);
              const salvos = en.isElite || en.tier >= 3 ? 3 : 2;
              for (let k = 0; k < salvos; k++) {
                const spreadY = (k - (salvos - 1) / 2) * 145;
                s.enemyBullets.push({
                  x: en.x - en.radius * 0.5,
                  y: en.y + (k - (salvos - 1) / 2) * 16,
                  vx: -175,
                  vy: spreadY,
                  radius: 7,
                  hp: 10,
                  isPiercing: false,
                  age: 0,
                  color: '#FB923C',
                  kind: 'missile',
                  homing: true,
                });
              }
            } else if (en.kind === 'shield_aegis') {
              // Twin plasma waves protecting the formation
              en.fireTimer = Math.max(1.6, 2.6 - en.tier * 0.16);
              s.enemyBullets.push({
                x: en.x - en.radius * 1.2,
                y: en.y,
                vx: -230,
                vy: 0,
                radius: 16,
                hp: 14,
                isPiercing: false,
                age: 0,
                color: '#818CF8',
                kind: 'ring',
                growRate: 24,
              });
            } else if (en.kind === 'spinner') {
              // Rotating radial burst + shock ring at higher tiers!
              en.fireTimer = Math.max(1.35, 2.4 - effectiveCorrect * 0.008);
              const ways = en.tier >= 2 ? 6 : 4;
              for (let k = 0; k < ways; k++) {
                const a = en.spinAngle + (k * Math.PI * 2) / ways;
                s.enemyBullets.push({
                  x: en.x + Math.cos(a) * 14,
                  y: en.y + Math.sin(a) * 14,
                  vx: Math.cos(a) * (spd * 0.88),
                  vy: Math.sin(a) * (spd * 0.88),
                  radius: 5.5,
                  hp: 8,
                  isPiercing: false,
                  age: 0,
                  color: '#F472B6',
                });
              }
              if (en.tier >= 3 || en.isElite) {
                s.enemyBullets.push({
                  x: en.x,
                  y: en.y,
                  vx: -210,
                  vy: 0,
                  radius: 12,
                  hp: 10,
                  isPiercing: false,
                  age: 0,
                  color: '#F472B6',
                  kind: 'ring',
                  growRate: 28,
                });
              }
            } else if (en.kind === 'heli') {
              // 3-way (or 5-way elite) aimed fan with clean dodgeable gaps
              en.fireTimer = Math.max(1.35, 2.4 - effectiveCorrect * 0.007);
              const offs = en.isElite || en.tier >= 3 ? [-0.46, -0.23, 0, 0.23, 0.46] : [-0.28, 0, 0.28];
              for (const off of offs) {
                const a = en.aimAngle + off;
                s.enemyBullets.push({
                  x: en.x - en.radius * 0.6,
                  y: en.y + 6,
                  vx: Math.cos(a) * spd,
                  vy: Math.sin(a) * spd,
                  radius: 6,
                  hp: 10,
                  isPiercing: false,
                  age: 0,
                  color: '#FBBF24',
                });
              }
            } else if (en.kind === 'heavy') {
              // Wide plasma curtain with readable dodge corridors (+ twin missiles at Tier 2+)
              en.fireTimer = Math.max(1.5, 2.7 - effectiveCorrect * 0.008);
              const offs = en.tier >= 3 ? [-0.52, -0.31, -0.1, 0.1, 0.31, 0.52] : [-0.44, -0.22, 0, 0.22, 0.44];
              for (const off of offs) {
                const a = Math.PI + off;
                s.enemyBullets.push({
                  x: en.x - en.radius * 0.8,
                  y: en.y,
                  vx: Math.cos(a) * (spd * 0.72),
                  vy: Math.sin(a) * (spd * 0.72),
                  radius: 7.5,
                  hp: 15,
                  isPiercing: false,
                  age: 0,
                  color: '#A78BFA',
                });
              }
              if (en.tier >= 2) {
                for (const sg of [-1, 1]) {
                  s.enemyBullets.push({
                    x: en.x - 16,
                    y: en.y + sg * 24,
                    vx: -160,
                    vy: sg * 120,
                    radius: 6.5,
                    hp: 9,
                    isPiercing: false,
                    age: 0,
                    color: '#FB923C',
                    kind: 'missile',
                    homing: true,
                  });
                }
              }
            } else if (en.kind === 'turret') {
              // Twin tight aimed burst (triple on elite!)
              en.fireTimer = Math.max(1.2, 2.1 - effectiveCorrect * 0.007);
              const seps = en.isElite ? [-0.14, 0, 0.14] : [-0.08, 0.08];
              for (const sep of seps) {
                const a = en.aimAngle + sep;
                s.enemyBullets.push({
                  x: en.x + Math.cos(en.aimAngle) * en.radius,
                  y: en.y + Math.sin(en.aimAngle) * en.radius,
                  vx: Math.cos(a) * (spd * 1.12),
                  vy: Math.sin(a) * (spd * 1.12),
                  radius: 5.5,
                  hp: 9,
                  isPiercing: false,
                  age: 0,
                  color: '#C084FC',
                });
              }
            } else {
              // Standard single aimed orb
              en.fireTimer = Math.max(1.15, 2.5 - effectiveCorrect * 0.008);
              s.enemyBullets.push({
                x: en.x - en.radius,
                y: en.y,
                vx: (dxToPlayer / distToPlayer) * spd,
                vy: (dyToPlayer / distToPlayer) * spd,
                radius: 6,
                hp: 10,
                isPiercing: false,
                age: 0,
                color: en.tier >= 4 ? '#FDE047' : '#F472B6',
              });
            }
          }
        }

        if (en.x < -100) s.enemies.splice(i, 1);
      }

      // Recurring escalating boss encounters (quiz milestones + combat timer)
      if (!s.boss && !s.playerHullDestroyed && !s.missSequenceActive) {
        if (s.bossCooldownTimer > 0) {
          s.bossCooldownTimer -= dt;
        }
        const shouldSpawn =
          s.bossCooldownTimer <= 0 &&
          (p.isDemo ? s.time > 28 : s.pendingBossSpawn);
        if (shouldSpawn) {
          s.pendingBossSpawn = false;
          s.bossCount += 1;
          const tier = s.bossCount;
          const effectiveDps = getEffectiveDps(p.patternId, effectiveCorrect);
          const bossHpMult = Math.max(0.65, Math.min(1.25, s.directorHpMult));
          const bossHp = Math.round(
            Math.max(420, effectiveDps * (7.2 + Math.min(4.8, tier * 0.45)) * bossHpMult),
          );
          s.boss = {
            id: s.nextId++,
            name: `${course.bossName} MK-${tier}`,
            shape: course.bossShape,
            tier,
            x: BATTLE_W + 140,
            y: BATTLE_H / 2,
            targetX: BATTLE_W - 220,
            hp: bossHp,
            maxHp: bossHp,
            radius: 66 + Math.min(14, (tier - 1) * 3),
            age: 0,
            fireTimer: 1.5,
            flashTimer: 0,
            accent: course.accentColor,
            dyingTimer: 0,
            burstAccum: 0,
            phaseTimer: 4.0,
            patternIdx: 0,
            spiralAngle: 0,
            chargeTimer: 0,
            beamTimer: 0,
            bobPhase: 0,
            bobSpeed: 0.95,
          };
          if (!p.isDemo) synthAudio.playWarning();
          s.callouts.push({
            x: BATTLE_W / 2,
            y: 120,
            text: `WARNING · ${course.bossName} MK-${tier}`,
            color: tier >= 5 ? '#FDE047' : '#FB7185',
            life: 2.3,
            maxLife: 2.3,
            big: true,
          });
        }
      }

      // Update boss (multi-phase rotating attack patterns with escalating MK armaments!)
      if (s.boss) {
        const boss = s.boss;
        boss.age += dt;
        if (boss.flashTimer > 0) boss.flashTimer -= dt;
        if (boss.dyingTimer > 0) {
          boss.dyingTimer -= dt;
          boss.burstAccum -= dt;
          if (boss.burstAccum <= 0) {
            boss.burstAccum = 0.14;
            spawnExplosion(
              boss.x + (Math.random() - 0.5) * 120,
              boss.y + (Math.random() - 0.5) * 90,
              Math.random() > 0.4 ? boss.accent : '#FDE047',
              16,
              28,
            );
            if (!p.isDemo) synthAudio.playExplosion(true);
            if (p.settings.screenShake) {
              s.shakeTimer = 0.15;
              s.shakeIntensity = 6;
            }
          }
          if (boss.dyingTimer <= 0) {
            s.callouts.push({
              x: boss.x - 40,
              y: boss.y,
              text: 'BOSS DESTROYED!',
              sub: `+${(5000 * boss.tier).toLocaleString()} PTS`,
              color: '#FDE047',
              life: 2.0,
              maxLife: 2.0,
              big: true,
            });
            s.boss = null;
            s.bossCooldownTimer = p.isDemo ? 38 : s.pendingBossSpawn ? 10 : 0;
            // Seamlessly resume regular waves after a brief celebratory breather
            s.spawnTimer = 1.5;
            s.directorHpMult = s.directorHpMult * 0.65 + 0.35;
          }
        } else {
          const enraged = boss.hp < boss.maxHp * 0.55;
          boss.x += (boss.targetX - boss.x) * Math.min(1, 2.2 * dt);
          // Smoothly hold position while charging/firing the Hyper Beam so dodge lanes never flip abruptly
          const targetBobSpeed =
            boss.chargeTimer > 0 || boss.beamTimer > 0
              ? 0
              : enraged
                ? 1.28
                : 0.92;
          boss.bobSpeed += (targetBobSpeed - boss.bobSpeed) * Math.min(1, 5.2 * dt);
          boss.bobPhase += boss.bobSpeed * dt;
          boss.y = BATTLE_H / 2 + Math.sin(boss.bobPhase) * 168;
          if (boss.beamTimer > 0) boss.beamTimer = Math.max(0, boss.beamTimer - dt);

          boss.phaseTimer -= dt;
          if (boss.phaseTimer <= 0) {
            boss.phaseTimer = enraged ? 3.2 : 4.4;
            boss.patternIdx = (boss.patternIdx + 1) % 4;
            if (boss.patternIdx === 3) {
              boss.chargeTimer = 1.0;
            }
          }

          if (boss.chargeTimer > 0) {
            boss.chargeTimer -= dt;
            if (boss.chargeTimer <= 0) {
              boss.beamTimer = 1.25;
              if (p.settings.screenShake) {
                s.shakeTimer = 0.25;
                s.shakeIntensity = 6;
              }
            }
          }

          boss.fireTimer -= dt;
          boss.spiralAngle += dt * (enraged ? 3.6 : 2.5);

          if (boss.fireTimer <= 0 && boss.chargeTimer <= 0 && s.enemyBullets.length < MAX_ENEMY_BULLETS) {
            const aim = mainUnit ?? {x: 220, y: BATTLE_H / 2};
            const aimAng = Math.atan2(aim.y - boss.y, aim.x - boss.x);
            const tierColor = boss.tier >= 5 ? '#FDE047' : boss.tier >= 4 ? '#FB7185' : boss.accent;
            if (boss.patternIdx === 0) {
              // Pattern 1: Fierce aimed fan volley (+ MK-2+ side railgun bolts!)
              boss.fireTimer = Math.max(0.72, 1.22 - Math.min(0.42, boss.tier * 0.04));
              const shots = Math.min(7, (enraged ? 5 : 3) + Math.floor(boss.tier / 3));
              for (let k = 0; k < shots; k++) {
                const ang = aimAng + (k - (shots - 1) / 2) * 0.22;
                s.enemyBullets.push({
                  x: boss.x - 56,
                  y: boss.y,
                  vx: Math.cos(ang) * (enraged ? 310 : 265),
                  vy: Math.sin(ang) * (enraged ? 310 : 265),
                  radius: 7,
                  hp: 15,
                  isPiercing: false,
                  age: 0,
                  color: boss.tier >= 5 && k % 2 === 1 ? '#FDE047' : '#FB7185',
                });
              }
              if (boss.tier >= 2) {
                for (const sg of [-1, 1]) {
                  s.enemyBullets.push({
                    x: boss.x - 82,
                    y: boss.y + sg * 32,
                    vx: -345,
                    vy: sg * 18,
                    radius: 6,
                    hp: 12,
                    isPiercing: false,
                    age: 0,
                    color: tierColor,
                  });
                }
              }
            } else if (boss.patternIdx === 1) {
              // Pattern 2: Counter-rotating spiral barrage with weaveable corridors
              boss.fireTimer = enraged ? 0.36 : 0.48;
              const spokes = enraged ? 4 : 3;
              for (let k = 0; k < spokes; k++) {
                const ang = boss.spiralAngle + (k * Math.PI * 2) / spokes;
                s.enemyBullets.push({
                  x: boss.x - 18,
                  y: boss.y,
                  vx: Math.cos(ang) * 245,
                  vy: Math.sin(ang) * 245,
                  radius: 6.5,
                  hp: 12,
                  isPiercing: false,
                  age: 0,
                  color: k % 2 === 0 ? tierColor : '#F472B6',
                });
              }
            } else if (boss.patternIdx === 2) {
              // Pattern 3: Homing enemy missile salvo (+ MK-3+ shoulder pod extra!)
              boss.fireTimer = Math.max(0.8, 1.28 - Math.min(0.4, boss.tier * 0.03));
              const missiles = Math.min(5, (enraged ? 3 : 2) + (boss.tier >= 3 ? 1 : 0));
              for (let k = 0; k < missiles; k++) {
                const spreadY = (k - (missiles - 1) / 2) * 145;
                s.enemyBullets.push({
                  x: boss.x - (boss.tier >= 3 ? 18 : 42),
                  y: boss.y + (k - (missiles - 1) / 2) * (boss.tier >= 3 ? 38 : 26),
                  vx: -195,
                  vy: spreadY,
                  radius: 7.5,
                  hp: 12,
                  isPiercing: false,
                  age: 0,
                  color: boss.tier >= 5 ? '#FDE047' : '#FB923C',
                  kind: 'missile',
                  homing: true,
                });
              }
            } else {
              // Pattern 4: Hyper Beam Cannon accompanied by flank rings!
              boss.fireTimer = 0.85;
              s.enemyBullets.push({
                x: boss.x - 56,
                y: boss.y,
                vx: -260,
                vy: 0,
                radius: 16,
                hp: 16,
                isPiercing: false,
                age: 0,
                color: tierColor,
                kind: 'ring',
                growRate: 30,
              });
            }
          }
        }
      }

      // Update enemy bullets (piercing miss bullets vs normal interceptable ones)
      for (let i = s.enemyBullets.length - 1; i >= 0; i--) {
        const eb = s.enemyBullets[i];
        if (!eb) continue;
        eb.age += dt;
        if (eb.isPiercing && mainUnit) {
          // Smooth natural bullet trajectory closing cleanly onto the player ship
          const dx = mainUnit.x - eb.x;
          const dy = mainUnit.y - eb.y;
          const d = Math.max(10, Math.hypot(dx, dy));
          const spd = 480;
          const blend = Math.min(1, 5.5 * dt);
          eb.vx += ((dx / d) * spd - eb.vx) * blend;
          eb.vy += ((dy / d) * spd - eb.vy) * blend;
          eb.x += eb.vx * dt;
          eb.y += eb.vy * dt;

          if (Math.hypot(eb.x - mainUnit.x, eb.y - mainUnit.y) < eb.radius + PLAYER_HIT_RADIUS) {
            const rem = eb.targetShieldAfter ?? Math.max(0, p.shield - 1);
            s.missSequenceActive = false;
            s.redFlashTimer = 0.36;
            if (p.settings.screenShake) {
              s.shakeTimer = 0.3;
              s.shakeIntensity = rem <= 0 ? 11 : 7;
            }
            if (!p.isDemo) synthAudio.playHit();
            spawnExplosion(mainUnit.x, mainUnit.y, '#FB7185', rem <= 0 ? 32 : 18, rem <= 0 ? 34 : 24);

            // Clear only nearby bullets as a brief shield-break pulse
            s.enemyBullets = s.enemyBullets.filter(
              (other) => other !== eb && Math.hypot(other.x - mainUnit.x, other.y - mainUnit.y) > 190,
            );
            s.invulnTimer = 1.3;
            p.onPierceImpact?.(rem);

            if (rem <= 0) {
              s.playerDyingTimer = 1.15;
              s.playerDeadBurstAccum = 0.05;
              s.callouts.push({
                x: mainUnit.x,
                y: mainUnit.y - 44,
                text: '機体撃墜！',
                color: '#FF4D6D',
                life: 1.6,
                maxLife: 1.6,
                big: true,
              });
            } else {
              s.callouts.push({
                x: mainUnit.x + 18,
                y: mainUnit.y - 42,
                text: 'SHIELD BREAK',
                sub: `残り ${rem}`,
                color: '#FB7185',
                life: 1.4,
                maxLife: 1.4,
                big: true,
              });
            }
            break;
          }
        } else {
          // Enemy homing missile steering & smoke trail
          if (eb.kind === 'missile' && eb.homing && mainUnit && eb.age < 2.2) {
            const dx = mainUnit.x - eb.x;
            const dy = mainUnit.y - eb.y;
            const d = Math.max(20, Math.hypot(dx, dy));
            const targetSpd = 295 + Math.min(120, effectiveCorrect * 0.7);
            eb.vx += ((dx / d) * targetSpd - eb.vx) * Math.min(1, 2.2 * dt);
            eb.vy += ((dy / d) * targetSpd - eb.vy) * Math.min(1, 2.2 * dt);
            if (Math.random() < 0.45) {
              pushParticle({
                x: eb.x + 6,
                y: eb.y,
                vx: 40,
                vy: (Math.random() - 0.5) * 24,
                life: 0.22,
                maxLife: 0.22,
                size: 2.6,
                color: eb.color,
              });
            }
          } else if (eb.kind === 'ring' && eb.growRate) {
            eb.radius = Math.min(48, eb.radius + eb.growRate * dt);
          }
          eb.x += eb.vx * dt;
          eb.y += eb.vy * dt;

          // Keep normal (non-miss) play completely safe: deflect any bullet that clips the expanded hull
          if (
            mainUnit &&
            !s.missSequenceActive &&
            !s.playerHullDestroyed &&
            s.playerDyingTimer <= 0 &&
            Math.hypot(eb.x - mainUnit.x, eb.y - mainUnit.y) < eb.radius + PLAYER_HIT_RADIUS + 4
          ) {
            pushParticle({
              x: eb.x,
              y: eb.y,
              vx: 0,
              vy: 0,
              life: 0.22,
              maxLife: 0.22,
              size: eb.radius + 6,
              color: '#38BDF8',
              ring: true,
              grow: 90,
            });
            s.enemyBullets.splice(i, 1);
            continue;
          }
        }
        if (eb.x < -80 || eb.x > BATTLE_W + 80 || eb.y < -80 || eb.y > BATTLE_H + 80) {
          s.enemyBullets.splice(i, 1);
        }
      }

      // Particles (rings + rotating hull debris shards!)
      for (let i = s.particles.length - 1; i >= 0; i--) {
        const pt = s.particles[i];
        pt.life -= dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        if (pt.ring) pt.size += (pt.grow ?? 210) * dt;
        if (pt.shard && pt.rot !== undefined && pt.vrot !== undefined) {
          pt.rot += pt.vrot * dt;
          pt.vx *= 1 - 1.4 * dt;
          pt.vy *= 1 - 1.4 * dt;
        }
        if (pt.life <= 0) s.particles.splice(i, 1);
      }

      // Callouts
      for (let i = s.callouts.length - 1; i >= 0; i--) {
        const c = s.callouts[i];
        c.life -= dt;
        c.y -= 24 * dt;
        if (c.life <= 0) s.callouts.splice(i, 1);
      }

      telemetryAccum += dt;
      if (!p.isDemo && telemetryAccum >= 0.1) {
        telemetryAccum = 0;
        p.onTelemetry({
          score: s.score,
          enemiesDefeated: s.enemiesDefeated,
          combo: s.combo,
          bossActive: Boolean(s.boss),
          bossName: s.boss?.name ?? '',
          bossHp: s.boss?.hp ?? 0,
          bossMaxHp: s.boss?.maxHp ?? 1,
        });
      }
    };

    const render = () => {
      const s = simRef.current;
      const p = propsRef.current;
      const course = COURSES[p.courseId];
      const effectiveCorrect = p.isDemo ? p.demoLevel : p.totalCorrect;
      const squad = getCachedSquad(p.patternId, effectiveCorrect);

      // Sync backing buffer cleanly to full CSS viewport size with capped DPR for crisp full-bleed graphics
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(320, Math.round(rect.width || window.innerWidth || BATTLE_W));
      const cssH = Math.max(240, Math.round(rect.height || window.innerHeight || BATTLE_H));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 1. Full-bleed edge-to-edge sky gradient (dramatically shifted for REVENGE MODE & ending climax!)
      const isEndingClimax = s.endingMode && s.endingTime >= 10.8;
      const isRevengeTheme = Boolean(p.revengeMode) || isEndingClimax;
      const palSkyTop = isRevengeTheme ? '#1B030A' : course.skyTop;
      const palSkyBottom = isRevengeTheme ? '#4E071B' : course.skyBottom;
      const palHorizon = isRevengeTheme ? '#F43F5E' : course.horizonColor;
      const palBuilding = isRevengeTheme ? '#21040D' : course.buildingColor;
      const palAccent = isRevengeTheme ? '#FB7185' : course.accentColor;

      const glowH = Math.min(cssH * 0.48, 320);
      const bgKey = `${p.courseId}:${cssH}:${isRevengeTheme ? 'rev' : 'std'}`;
      if (bgKey !== cachedBgKey || !cachedSkyGrad || !cachedHGlowGrad) {
        cachedBgKey = bgKey;
        cachedSkyGrad = ctx.createLinearGradient(0, 0, 0, cssH);
        cachedSkyGrad.addColorStop(0, palSkyTop);
        cachedSkyGrad.addColorStop(1, palSkyBottom);
        cachedHGlowGrad = ctx.createLinearGradient(0, cssH - glowH, 0, cssH);
        cachedHGlowGrad.addColorStop(0, 'rgba(0,0,0,0)');
        cachedHGlowGrad.addColorStop(1, isRevengeTheme ? `${palHorizon}75` : `${palHorizon}3A`);
      }
      ctx.fillStyle = cachedSkyGrad;
      ctx.fillRect(0, 0, cssW, cssH);

      // 2. Full-bleed stars (stretch into glowing hyperspace streaks during the 15s ending!)
      if (s.endingMode && s.endingTime >= 2.0) {
        const streakLen = Math.min(
          150,
          14 + ((s.endingTime - 2.0) / 5.0) * 110,
        );
        const streakColor =
          s.endingTime >= 10.8
            ? 'rgba(251,113,133,'
            : s.endingTime >= 6.8
              ? 'rgba(253,224,71,'
              : 'rgba(103,232,249,';
        for (const st of s.stars) {
          const sx = (st.x / BATTLE_W) * cssW;
          const sy = (st.y / BATTLE_H) * cssH;
          ctx.fillStyle = `${streakColor}${Math.min(0.95, st.alpha + 0.15)})`;
          ctx.fillRect(sx, sy, streakLen * (st.speed / 85), Math.max(1.2, st.size * 0.72));
        }
      } else {
        for (const st of s.stars) {
          ctx.fillStyle = isRevengeTheme
            ? `rgba(254,205,211,${st.alpha})`
            : `rgba(226,232,240,${st.alpha})`;
          ctx.fillRect((st.x / BATTLE_W) * cssW, (st.y / BATTLE_H) * cssH, st.size, st.size);
        }
      }

      // 3. Full-bleed horizon glow anchored to viewport bottom (gentle crimson pulse in REVENGE MODE)
      if (isRevengeTheme) {
        ctx.globalAlpha = 0.78 + Math.sin(s.time * 2.1) * 0.2;
      }
      ctx.fillStyle = cachedHGlowGrad;
      ctx.fillRect(0, cssH - glowH, cssW, glowH);
      if (isRevengeTheme) ctx.globalAlpha = 1;

      // 4. Full-bleed parallax skyline anchored cleanly to bottom edge
      const farScaleX = cssW / (18 * 92);
      ctx.fillStyle = `${palBuilding}BB`;
      for (const b of s.buildingsFar) {
        const bw = b.w * Math.max(1, farScaleX * 1.18);
        const bx = (b.x / (18 * 92)) * cssW;
        const bh = b.h * (cssH < 560 ? 0.65 : 0.92);
        ctx.fillRect(bx, cssH - bh, bw, bh);
        if (bx + bw > cssW) ctx.fillRect(bx - cssW, cssH - bh, bw, bh);
      }
      ctx.fillStyle = palBuilding;
      for (const b of s.buildingsNear) {
        const bw = b.w * Math.max(1, (cssW / (14 * 118)) * 1.18);
        const bx = (b.x / (14 * 118)) * cssW;
        const bh = b.h * (cssH < 560 ? 0.62 : 0.9);
        ctx.fillRect(bx, cssH - bh, bw, bh);
        ctx.fillStyle = isRevengeTheme ? 'rgba(251,113,133,0.34)' : `${palAccent}26`;
        ctx.fillRect(bx + 8, cssH - bh + 12, Math.max(8, bw - 16), 3);
        ctx.fillStyle = palBuilding;
      }

      // Subtle tactical speed grid lines across full width (intensifies with threat tier / REVENGE!)
      const threatTier = getThreatTier(effectiveCorrect);
      ctx.strokeStyle = isRevengeTheme
        ? 'rgba(251,113,133,0.34)'
        : threatTier >= 4
          ? 'rgba(253,224,71,0.22)'
          : threatTier >= 3
            ? 'rgba(244,63,94,0.2)'
            : `${palAccent}18`;
      ctx.lineWidth = isRevengeTheme || threatTier >= 3 ? 1.4 : 1;
      for (let gx = -((s.bgOffset * (0.8 + threatTier * 0.14)) % 128); gx < cssW + 128; gx += 128) {
        ctx.beginPath();
        ctx.moveTo(gx, cssH - 52);
        ctx.lineTo(gx - 38, cssH);
        ctx.stroke();
      }
      // Ambient horizontal energy wind streaks / crimson embers in REVENGE MODE or Threat Tier 2+
      if (isRevengeTheme || threatTier >= 2) {
        ctx.strokeStyle = isRevengeTheme
          ? 'rgba(253,164,175,0.26)'
          : threatTier >= 4
            ? 'rgba(253,224,71,0.16)'
            : 'rgba(251,113,133,0.13)';
        ctx.lineWidth = isRevengeTheme ? 1.6 : 1.2;
        const streakCount = isRevengeTheme ? 14 : threatTier * 3;
        for (let k = 0; k < streakCount; k++) {
          const sx = cssW - (((s.time * (520 + k * 70) + k * 213) % (cssW + 240)) - 120);
          const sy = (k * 137 + 40) % cssH;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + 80 + (isRevengeTheme ? 65 : threatTier * 18), sy);
          ctx.stroke();
        }
      }

      // 5. Compute transform for the 1280x720 combat plane.
      // On narrow portrait phones, expand vertical combat spacing and uniformly scale
      // ships, enemies, bosses, bullets, and effects so readability matches PC without cropping.
      // Lock the "below choices" vs "centered behind quiz" placement per viewport size so boss
      // transitions or wrapping question text never snap the battlefield upward into the choices.
      const isNarrowPortrait = cssW < cssH * 0.9;
      const finalScale = isNarrowPortrait
        ? cssW / BATTLE_W
        : Math.max(cssW / BATTLE_W, cssH / BATTLE_H);
      const targetVisualScale = isNarrowPortrait
        ? Math.min(0.66, Math.max(finalScale, 0.56))
        : finalScale;
      const entityScale = isNarrowPortrait
        ? Math.min(1.95, Math.max(1.0, targetVisualScale / finalScale))
        : 1;

      const rawTopFrac = Math.max(0.24, Math.min(0.68, p.combatTopFraction ?? 0.42));
      if (s.smoothedTopFraction < 0) {
        s.smoothedTopFraction = rawTopFrac;
      } else {
        s.smoothedTopFraction += (rawTopFrac - s.smoothedTopFraction) * 0.14;
      }
      const overlayBottomPx =
        isNarrowPortrait && !p.isDemo
          ? cssH * s.smoothedTopFraction
          : 0;
      const bottomSafePx = 30;
      const playableSpanPx = 560 * finalScale; // logical y range [80 .. 640]
      const freeBelowPx = cssH - overlayBottomPx - bottomSafePx;

      const viewportChanged =
        s.portraitLastIsPortrait !== isNarrowPortrait ||
        Math.abs(cssW - s.portraitLastW) > 32 ||
        Math.abs(cssH - s.portraitLastH) > 80;
      const minBelowPx = Math.max(150, playableSpanPx * 0.92);
      if (viewportChanged || s.portraitBelowMode === null) {
        s.portraitLastIsPortrait = isNarrowPortrait;
        s.portraitLastW = cssW;
        s.portraitLastH = cssH;
        s.portraitBelowMode = isNarrowPortrait && !p.isDemo && freeBelowPx >= minBelowPx;
        if (viewportChanged) {
          s.smoothedOffsetY = null;
          s.smoothedYSpread = null;
        }
      } else if (s.portraitBelowMode && freeBelowPx < 110) {
        s.portraitBelowMode = false;
      }
      const placeBelowChoices = Boolean(
        isNarrowPortrait && !p.isDemo && !s.endingMode && s.portraitBelowMode,
      );

      const safeFreeBelowPx = Math.max(120, freeBelowPx);
      const targetYSpread = isNarrowPortrait
        ? placeBelowChoices
          ? Math.min(2.2, Math.max(1.0, (safeFreeBelowPx * 0.88) / playableSpanPx))
          : Math.min(1.65, Math.max(1.0, ((cssH - bottomSafePx) * 0.62) / playableSpanPx))
        : 1;
      const targetOffsetY = isNarrowPortrait
        ? placeBelowChoices
          ? overlayBottomPx + safeFreeBelowPx * 0.5 - BATTLE_H * 0.5 * finalScale
          : p.isDemo
            ? (cssH - BATTLE_H * finalScale) * 0.5
            : (cssH - bottomSafePx) * 0.5 - BATTLE_H * 0.5 * finalScale
        : (cssH - BATTLE_H * finalScale) * 0.5;

      if (s.smoothedYSpread === null || s.smoothedOffsetY === null) {
        s.smoothedYSpread = targetYSpread;
        s.smoothedOffsetY = targetOffsetY;
      } else {
        s.smoothedYSpread += (targetYSpread - s.smoothedYSpread) * 0.16;
        s.smoothedOffsetY += (targetOffsetY - s.smoothedOffsetY) * 0.16;
      }

      const ySpread = isNarrowPortrait ? s.smoothedYSpread : 1;
      const mapY = (y: number) =>
        isNarrowPortrait ? (y - BATTLE_H * 0.5) * ySpread + BATTLE_H * 0.5 : y;
      const offsetX = (cssW - BATTLE_W * finalScale) * 0.5;
      const offsetY = isNarrowPortrait ? s.smoothedOffsetY : targetOffsetY;

      ctx.save();
      ctx.translate(offsetX, offsetY);
      ctx.scale(finalScale, finalScale);
      if (s.shakeTimer > 0) {
        const amt = s.shakeIntensity * (s.shakeTimer / 0.35);
        ctx.translate((Math.random() - 0.5) * amt * 2, (Math.random() - 0.5) * amt * 2);
      }

      // Player bullets (adaptive detail trims subtle filler trails under heavy late-game load)
      const bulletAlpha = p.settings.transparentBullets ? 0.56 : 1;
      const highBulletLoad = s.playerBullets.length > 125;
      ctx.globalAlpha = bulletAlpha;
      for (const b of s.playerBullets) {
        const by = mapY(b.y);
        if (b.kind === 'laser') {
          const half = (b.beamLen ?? 70) * 0.5 * entityScale;
          const bw = (b.beamWidth ?? 4) * entityScale;
          ctx.fillStyle = `${b.color}55`;
          ctx.fillRect(b.x - half - 4, by - bw * 1.15, half * 2 + 8, bw * 2.3);
          ctx.fillStyle = b.color;
          ctx.fillRect(b.x - half, by - bw * 0.65, half * 2, bw * 1.3);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(b.x - half + 2, by - Math.max(1.2, bw * 0.25), half * 2 - 4, Math.max(2.4, bw * 0.5));
        } else if (b.kind === 'ripple') {
          const rr = b.radius * entityScale;
          ctx.strokeStyle = b.color;
          ctx.lineWidth = (b.beamWidth ?? 3) * entityScale;
          ctx.beginPath();
          ctx.ellipse(b.x, by, rr * 0.45, rr, 0, 0, Math.PI * 2);
          ctx.stroke();
          if (!highBulletLoad || rr >= 22 * entityScale) {
            ctx.strokeStyle = 'rgba(255,255,255,0.65)';
            ctx.lineWidth = 1.4 * entityScale;
            ctx.beginPath();
            ctx.ellipse(b.x, by, rr * 0.4, rr * 0.9, 0, -1.1, 1.1);
            ctx.stroke();
          }
        } else if (b.kind === 'cross') {
          const amp = b.crossAmp ?? 24;
          const sg = b.crossSign ?? 1;
          const phase = b.phase ?? 0;
          const bw = (b.beamWidth ?? 4) * entityScale;
          const tailSec = b.crossTailSec ?? (bw >= 6.5 * entityScale ? 0.35 : 0.25);
          const maxBack = Math.min(tailSec, b.age);
          const segments = Math.max(4, Math.round((maxBack / 0.25) * (highBulletLoad ? 8 : 11)));
          const dtStep = maxBack / segments;
          const drawWavePath = () => {
            ctx.beginPath();
            for (let sIdx = 0; sIdx <= segments; sIdx++) {
              const tBack = sIdx * dtStep;
              const tSample = b.age - tBack;
              const sx = b.x - b.vx * tBack;
              const sy = mapY(b.originY + Math.sin(tSample * 13 + phase) * amp * sg);
              if (sIdx === 0) ctx.moveTo(sx, sy);
              else ctx.lineTo(sx, sy);
            }
            ctx.stroke();
          };
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          // Outer soft energy halo
          ctx.globalAlpha = bulletAlpha * (tailSec > 0.3 ? 0.42 : 0.3);
          ctx.strokeStyle = b.color;
          ctx.lineWidth = Math.max(10 * entityScale, bw * 2.45);
          drawWavePath();
          // Crisp colored ribbon body
          ctx.globalAlpha = bulletAlpha;
          ctx.strokeStyle = b.color;
          ctx.lineWidth = Math.max(4.6 * entityScale, bw * 1.15);
          drawWavePath();
          // Razor-white plasma core
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = Math.max(2.0 * entityScale, bw * 0.48);
          drawWavePath();
          // Glowing crossing-node flare diamonds along the centerline (drawn once on +1 strand)
          if (sg === 1 && bw >= 5.2 * entityScale && maxBack > 0.02) {
            const firstK = Math.ceil(((b.age - maxBack) * 13 + phase) / Math.PI);
            const lastK = Math.floor((b.age * 13 + phase) / Math.PI);
            const cy = mapY(b.originY);
            const flareR = Math.min(11 * entityScale, bw * 0.95);
            for (let k = firstK; k <= lastK; k++) {
              const tCross = (k * Math.PI - phase) / 13;
              const tBack = b.age - tCross;
              if (tBack < 0 || tBack > maxBack) continue;
              const nx = b.x - b.vx * tBack;
              ctx.fillStyle = b.color;
              ctx.beginPath();
              ctx.moveTo(nx, cy - flareR * 1.2);
              ctx.lineTo(nx + flareR * 0.72, cy);
              ctx.lineTo(nx, cy + flareR * 1.2);
              ctx.lineTo(nx - flareR * 0.72, cy);
              ctx.closePath();
              ctx.fill();
              ctx.fillStyle = '#FFFFFF';
              ctx.beginPath();
              ctx.arc(nx, cy, Math.max(2.2 * entityScale, flareR * 0.42), 0, Math.PI * 2);
              ctx.fill();
            }
          }
          // Glowing head orb
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(b.x, by, Math.max(3.4 * entityScale, bw * 0.58), 0, Math.PI * 2);
          ctx.fill();
        } else if (b.kind === 'missile') {
          const ang = Math.atan2(b.vy * ySpread, b.vx);
          ctx.save();
          ctx.translate(b.x, by);
          ctx.rotate(ang);
          ctx.scale(entityScale, entityScale);
          ctx.fillStyle = b.color;
          ctx.beginPath();
          ctx.moveTo(10, 0);
          ctx.lineTo(-7, -4.5);
          ctx.lineTo(-7, 4.5);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(-10, -2, 5, 4);
          ctx.restore();
        } else {
          const br = b.radius * entityScale;
          if (b.trail && !highBulletLoad) {
            ctx.fillStyle = `${b.color}44`;
            ctx.fillRect(b.x - br * 4.5, by - br * 0.55, br * 4.5, br * 1.1);
          }
          ctx.fillStyle = b.color;
          ctx.beginPath();
          ctx.ellipse(b.x, by, br * 1.75, br * 0.88, 0, 0, Math.PI * 2);
          ctx.fill();
          if (!highBulletLoad || br >= 3.8 * entityScale) {
            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.ellipse(b.x + 1, by, br * 0.9, br * 0.45, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.globalAlpha = 1;

      // Enemies (14 distinct animated silhouettes!)
      for (const en of s.enemies) {
        ctx.save();
        ctx.translate(en.x, mapY(en.y));
        ctx.scale(entityScale, entityScale);
        ctx.translate(-en.x, -en.y);
        drawEnemy(ctx, en, s.time);
        ctx.restore();
      }

      // Boss
      if (s.boss) {
        const b = s.boss;
        ctx.save();
        ctx.translate(b.x, mapY(b.y));
        ctx.scale(entityScale, entityScale);
        ctx.translate(-b.x, -b.y);
        drawBossShape(ctx, b);
        ctx.restore();
      }

      // Player Squad (Wingmen first so Main sits on top!)
      if (!s.playerHullDestroyed) {
        for (let i = s.units.length - 1; i >= 0; i--) {
          const u = s.units[i];
          const uState = squad.units[i];
          if (!uState) continue;
          const meta = PATTERN_META[uState.patternId];
          const sc = getWingmanScale(i) * entityScale;
          const uy = mapY(u.y);

          // Orbiting interceptors
          if (uState.loadout.orbitCount > 0) {
            ctx.strokeStyle = `${uState.loadout.accentColor}30`;
            ctx.lineWidth = 1.2 * entityScale;
            ctx.beginPath();
            ctx.arc(u.x, uy, uState.loadout.orbitRadius * sc, 0, Math.PI * 2);
            ctx.stroke();
            for (let k = 0; k < uState.loadout.orbitCount; k++) {
              const ang = u.orbitAngle + (k * Math.PI * 2) / uState.loadout.orbitCount;
              const ox = u.x + Math.cos(ang) * uState.loadout.orbitRadius * sc;
              const oy = uy + Math.sin(ang) * uState.loadout.orbitRadius * sc;
              ctx.fillStyle = '#FB923C';
              ctx.beginPath();
              ctx.arc(ox, oy, uState.loadout.orbitSize * sc, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#FFFFFF';
              ctx.beginPath();
              ctx.arc(ox, oy, uState.loadout.orbitSize * 0.45 * sc, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          // Escort drones
          for (let d = 0; d < uState.loadout.droneCount; d++) {
            const dp = u.dronePos[d];
            if (!dp) continue;
            ctx.save();
            ctx.translate(dp.x, mapY(dp.y));
            ctx.fillStyle = '#0F172A';
            ctx.strokeStyle = '#67E8F9';
            ctx.lineWidth = 1.6 * entityScale;
            ctx.beginPath();
            ctx.moveTo(10 * sc, 0);
            ctx.lineTo(-7 * sc, -6 * sc);
            ctx.lineTo(-7 * sc, 6 * sc);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }

          // Upgrade pulse ring
          if (u.pulseTimer > 0) {
            ctx.strokeStyle = `${uState.loadout.accentColor}${Math.round(Math.min(1, u.pulseTimer) * 200).toString(16).padStart(2, '0')}`;
            ctx.lineWidth = 3 * entityScale;
            ctx.beginPath();
            ctx.arc(u.x, uy, (26 + (1.2 - Math.min(1.2, u.pulseTimer)) * 64) * entityScale, 0, Math.PI * 2);
            ctx.stroke();
          }

          // Ship body
          ctx.save();
          ctx.translate(u.x, uy);
          ctx.rotate(u.tilt);
          const blinkOff = i === 0 && s.invulnTimer > 0 && Math.floor(s.invulnTimer * 16) % 2 === 0;
          if (!blinkOff) {
            drawShipHull(
              ctx,
              meta.shipHull,
              uState.loadout.accentColor,
              meta.secondary,
              sc,
              uState.loadout.auraLevel,
              uState.loadout.plumeScale,
              s.time,
              u.pulseTimer > 0.68,
              i > 0,
            );
          }
          ctx.restore();
        }
      }

      // Enemy bullets (orbs, homing missiles, expanding shock rings!)
      for (const eb of s.enemyBullets) {
        const ey = mapY(eb.y);
        const er = eb.radius * entityScale;
        if (eb.kind === 'missile') {
          const ang = Math.atan2(eb.vy * ySpread, eb.vx);
          ctx.save();
          ctx.translate(eb.x, ey);
          ctx.rotate(ang);
          ctx.scale(entityScale, entityScale);
          ctx.fillStyle = `${eb.color}55`;
          ctx.fillRect(-16, -4, 14, 8);
          ctx.fillStyle = eb.color;
          ctx.beginPath();
          ctx.moveTo(10, 0);
          ctx.lineTo(-7, -5.5);
          ctx.lineTo(-4, 0);
          ctx.lineTo(-7, 5.5);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(2, 0, 2.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (eb.kind === 'ring') {
          ctx.strokeStyle = eb.color;
          ctx.lineWidth = 3.2 * entityScale;
          ctx.beginPath();
          ctx.ellipse(eb.x, ey, er * 0.45, er, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = 'rgba(255,255,255,0.75)';
          ctx.lineWidth = 1.4 * entityScale;
          ctx.beginPath();
          ctx.ellipse(eb.x, ey, er * 0.35, er * 0.85, 0, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.fillStyle = eb.isPiercing ? 'rgba(251,113,133,0.42)' : `${eb.color}55`;
          ctx.beginPath();
          ctx.arc(eb.x, ey, er * (eb.isPiercing ? 1.95 : 1.65), 0, Math.PI * 2);
          ctx.fill();
          if (eb.isPiercing) {
            ctx.strokeStyle = 'rgba(255,255,255,0.65)';
            ctx.lineWidth = 1.4 * entityScale;
            ctx.beginPath();
            ctx.arc(eb.x, ey, er * 1.18, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.fillStyle = eb.color;
          ctx.beginPath();
          ctx.arc(eb.x, ey, er, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(eb.x, ey, er * 0.45, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Particles (batched without per-particle save/restore for smooth mobile frame rates)
      for (const pt of s.particles) {
        const a = Math.max(0, pt.life / Math.max(0.001, pt.maxLife));
        const py = mapY(pt.y);
        const ps = pt.size * entityScale;
        ctx.globalAlpha = a;
        if (pt.ring) {
          ctx.strokeStyle = pt.color;
          ctx.lineWidth = (3 * a + 1) * entityScale;
          ctx.beginPath();
          ctx.arc(pt.x, py, Math.max(0.5, ps), 0, Math.PI * 2);
          ctx.stroke();
        } else if (pt.shard) {
          ctx.save();
          ctx.translate(pt.x, py);
          ctx.rotate(pt.rot ?? 0);
          ctx.fillStyle = pt.color;
          ctx.fillRect(-ps, -ps * 0.3, ps * 2, ps * 0.6);
          ctx.restore();
        } else {
          ctx.fillStyle = pt.color;
          ctx.beginPath();
          ctx.arc(pt.x, py, Math.max(0.5, ps), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      // Callouts (trimmed to MAX_CALLOUTS so late-game events never pile up text draws)
      if (s.callouts.length > MAX_CALLOUTS) {
        s.callouts.splice(0, s.callouts.length - MAX_CALLOUTS);
      }
      for (const c of s.callouts) {
        const a = Math.min(1, (c.life / c.maxLife) * 1.5);
        const cy = mapY(c.y);
        ctx.save();
        ctx.translate(c.x, cy);
        ctx.scale(entityScale, entityScale);
        ctx.globalAlpha = a;
        ctx.textAlign = 'center';
        ctx.font = c.big
          ? '800 22px "Outfit", "Plus Jakarta Sans", sans-serif'
          : '700 17px "JetBrains Mono", monospace';
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(5,8,17,0.88)';
        ctx.strokeText(c.text, 0, 0);
        ctx.fillStyle = c.color;
        ctx.fillText(c.text, 0, 0);
        if (c.sub) {
          ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
          ctx.lineWidth = 4;
          ctx.strokeText(c.sub, 0, 20);
          ctx.fillStyle = '#E2E8F0';
          ctx.fillText(c.sub, 0, 20);
        }
        ctx.restore();
      }

      // Pop combat stage transform so impact flashes fill 100% of the viewport edge-to-edge
      ctx.restore();

      if (s.redFlashTimer > 0) {
        ctx.fillStyle = `rgba(244,63,94,${Math.min(0.32, s.redFlashTimer * 0.72)})`;
        ctx.fillRect(0, 0, cssW, cssH);
      }
      if (s.whiteFlashTimer > 0) {
        ctx.fillStyle = `rgba(255,255,255,${Math.min(0.26, s.whiteFlashTimer * 1.05)})`;
        ctx.fillRect(0, 0, cssW, cssH);
      }

      ctx.restore();
    };

    let active = true;
    const tick = (now: number) => {
      if (!active) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      try {
        updateSimulation(dt);
        render();
      } catch (err) {
        console.error('AutoBattle loop error:', err);
      } finally {
        if (active) rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      active = false;
      cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={BATTLE_W}
      height={BATTLE_H}
      className="w-full h-full block bg-[#050811]"
    />
  );
};

function estimateSquadDps(patternId: UpgradePatternId, totalCorrect: number): number {
  const squad = computeSquadSnapshot(patternId, totalCorrect);
  let total = 0;
  for (const u of squad.units) {
    const l = u.loadout;
    const scale = u.slotIndex === 0 ? 1 : 0.72;
    const speedFactor = Math.min(1.65, Math.max(1, l.globalSpeedMult));
    const pierceFactor = 1 + Math.min(2, l.normalPierce) * 0.16;
    let dps = 0;
    if (l.normalEnabled) {
      dps += l.normalBarrels * l.normalDamage * l.normalRate * speedFactor * pierceFactor * 0.85;
    }
    dps += (l.spreadUpCount + l.spreadDownCount) * l.spreadDamage * l.spreadRate * speedFactor * 0.52;
    dps += l.twinPairs * 2 * l.twinDamage * l.twinRate * speedFactor * 0.82;
    dps += (l.missileBottom + l.missileTop) * l.missileDamage * l.missileRate * 1.02;
    dps += l.crossPairs * (l.crossSingleMode ? 1 : 2) * l.crossDamage * l.crossRate * 1.05;
    dps += l.rippleCount * l.rippleDamage * l.rippleRate * 1.25;
    dps += l.laserBeams * l.laserDamage * l.laserRate * 1.45;
    dps +=
      l.droneCount *
      l.droneDamage *
      l.droneFireRate *
      (l.droneLaserSync ? 1.35 : 0.88) *
      (l.droneMissileSync ? 1.15 : 1);
    total += dps * l.globalDamageMult * scale;
  }
  return Math.max(40, total);
}
