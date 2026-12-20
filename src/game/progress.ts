import {UpgradePatternId} from './types';

export interface PlayerProgress {
  totalPlays: number;
  highestClearedStage: number;
  tutorialCompleted: boolean;
  clearedStage8: boolean;
  enteredEndless: boolean;
  revengeUnlocked: boolean;
  solvedTermIds: number[];
  solvedTermCounts: Record<number, number>;
  wrongTermCounts: Record<number, number>;
}

const PROGRESS_KEY = 'arrow01_progress_v1';

const DEFAULT_PROGRESS: PlayerProgress = {
  totalPlays: 0,
  highestClearedStage: 0,
  tutorialCompleted: false,
  clearedStage8: false,
  enteredEndless: false,
  revengeUnlocked: false,
  solvedTermIds: [],
  solvedTermCounts: {},
  wrongTermCounts: {},
};

export function readProgress(): PlayerProgress {
  try {
    const raw = window.localStorage.getItem(PROGRESS_KEY);
    if (!raw) {
      return {
        ...DEFAULT_PROGRESS,
        solvedTermIds: [],
        solvedTermCounts: {},
        wrongTermCounts: {},
      };
    }
    const parsed = JSON.parse(raw) as Partial<PlayerProgress>;
    const counts: Record<number, number> = {};
    const wrongCounts: Record<number, number> = {};

    if (
      parsed.solvedTermCounts &&
      typeof parsed.solvedTermCounts === 'object'
    ) {
      for (const [key, val] of Object.entries(parsed.solvedTermCounts)) {
        const id = Number(key);
        if (
          Number.isInteger(id) &&
          id > 0 &&
          typeof val === 'number' &&
          Number.isFinite(val) &&
          val >= 1
        ) {
          counts[id] = Math.floor(val);
        }
      }
    }

    if (
      parsed.wrongTermCounts &&
      typeof parsed.wrongTermCounts === 'object'
    ) {
      for (const [key, val] of Object.entries(parsed.wrongTermCounts)) {
        const id = Number(key);
        if (
          Number.isInteger(id) &&
          id > 0 &&
          typeof val === 'number' &&
          Number.isFinite(val) &&
          val >= 1
        ) {
          wrongCounts[id] = Math.floor(val);
        }
      }
    }

    if (Array.isArray(parsed.solvedTermIds)) {
      for (const id of parsed.solvedTermIds) {
        if (typeof id === 'number' && Number.isInteger(id) && id > 0) {
          counts[id] = Math.max(1, counts[id] ?? 0);
        }
      }
    }

    const solvedTermIds = Object.keys(counts)
      .map(Number)
      .sort((a, b) => a - b);

    const parsedTotalPlays =
      typeof parsed.totalPlays === 'number' && Number.isFinite(parsed.totalPlays)
        ? Math.max(0, Math.floor(parsed.totalPlays))
        : 0;
    const parsedHighestStage =
      typeof parsed.highestClearedStage === 'number' &&
      Number.isFinite(parsed.highestClearedStage)
        ? Math.max(0, Math.floor(parsed.highestClearedStage))
        : 0;
    const clearedStage8 = Boolean(parsed.clearedStage8);
    const enteredEndless = Boolean(parsed.enteredEndless);
    const revengeUnlocked = Boolean(parsed.revengeUnlocked);
    const highestClearedStage = Math.max(
      parsedHighestStage,
      clearedStage8 || enteredEndless ? 8 : 0,
    );
    const parsedTutorialCompleted =
      typeof parsed.tutorialCompleted === 'boolean'
        ? parsed.tutorialCompleted
        : parsedTotalPlays > 0 ||
          solvedTermIds.length > 0 ||
          clearedStage8 ||
          enteredEndless;

    return {
      totalPlays: parsedTotalPlays,
      highestClearedStage,
      tutorialCompleted: parsedTutorialCompleted,
      clearedStage8,
      enteredEndless,
      revengeUnlocked,
      solvedTermIds,
      solvedTermCounts: counts,
      wrongTermCounts: wrongCounts,
    };
  } catch {
    return {
      ...DEFAULT_PROGRESS,
      solvedTermIds: [],
      solvedTermCounts: {},
      wrongTermCounts: {},
    };
  }
}

function writeProgress(progress: PlayerProgress): void {
  try {
    window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function recordPlayRun(): PlayerProgress {
  const current = readProgress();
  const next: PlayerProgress = {
    ...current,
    totalPlays: current.totalPlays + 1,
  };
  writeProgress(next);
  return next;
}

export function recordStageCleared(stageNumber: number): PlayerProgress {
  const current = readProgress();
  const normalizedStage = Number.isFinite(stageNumber)
    ? Math.max(0, Math.floor(stageNumber))
    : 0;
  if (normalizedStage <= 0) return current;
  const nextHighest = Math.max(current.highestClearedStage, normalizedStage);
  const nextCleared8 = current.clearedStage8 || normalizedStage >= 8;
  if (
    nextHighest === current.highestClearedStage &&
    nextCleared8 === current.clearedStage8
  ) {
    return current;
  }
  const next: PlayerProgress = {
    ...current,
    highestClearedStage: nextHighest,
    clearedStage8: nextCleared8,
  };
  writeProgress(next);
  return next;
}

export function recordStage8Clear(): PlayerProgress {
  return recordStageCleared(8);
}

export function recordTutorialCompleted(): PlayerProgress {
  const current = readProgress();
  if (current.tutorialCompleted) return current;
  const next: PlayerProgress = {
    ...current,
    tutorialCompleted: true,
  };
  writeProgress(next);
  return next;
}

export function recordEndlessEntry(): PlayerProgress {
  const current = readProgress();
  if (current.enteredEndless) return current;
  const next: PlayerProgress = {
    ...current,
    enteredEndless: true,
  };
  writeProgress(next);
  return next;
}

export function recordRevengeUnlocked(): PlayerProgress {
  const current = readProgress();
  if (current.revengeUnlocked) return current;
  const next: PlayerProgress = {
    ...current,
    revengeUnlocked: true,
    enteredEndless: true,
  };
  writeProgress(next);
  return next;
}

export function recordSolvedTerm(termId: number): PlayerProgress {
  const current = readProgress();
  if (!Number.isInteger(termId) || termId <= 0) {
    return current;
  }
  const prevCount = current.solvedTermCounts[termId] ?? 0;
  const nextCounts: Record<number, number> = {
    ...current.solvedTermCounts,
    [termId]: prevCount + 1,
  };
  const solvedTermIds = Object.keys(nextCounts)
    .map(Number)
    .sort((a, b) => a - b);
  const next: PlayerProgress = {
    ...current,
    solvedTermCounts: nextCounts,
    solvedTermIds,
  };
  writeProgress(next);
  return next;
}

export function recordWrongTerm(termId: number): PlayerProgress {
  const current = readProgress();
  if (!Number.isInteger(termId) || termId <= 0) {
    return current;
  }
  const prevWrong = current.wrongTermCounts[termId] ?? 0;
  const nextWrongCounts: Record<number, number> = {
    ...current.wrongTermCounts,
    [termId]: prevWrong + 1,
  };
  const next: PlayerProgress = {
    ...current,
    wrongTermCounts: nextWrongCounts,
  };
  writeProgress(next);
  return next;
}

export function isHardModeUnlocked(progress: PlayerProgress): boolean {
  return progress.clearedStage8 || progress.enteredEndless;
}

export function isPatternUnlocked(
  patternId: UpgradePatternId,
  progress: PlayerProgress,
): boolean {
  const collectedCount = progress.solvedTermIds.length;
  const clearedStage8 =
    progress.clearedStage8 || progress.highestClearedStage >= 8;
  switch (patternId) {
    case 'missile_guard':
      return true;
    case 'spread':
      return (
        progress.highestClearedStage >= 3 &&
        progress.totalPlays >= 1 &&
        collectedCount >= 10
      );
    case 'balance':
      return (
        progress.highestClearedStage >= 6 &&
        progress.totalPlays >= 2 &&
        collectedCount >= 30
      );
    case 'pierce':
      return (
        clearedStage8 &&
        progress.totalPlays >= 3 &&
        collectedCount >= 50
      );
  }
}

export interface PatternUnlockStatus {
  unlocked: boolean;
  requirements: {label: string; met: boolean}[];
}

export function getPatternUnlockStatus(
  patternId: UpgradePatternId,
  progress: PlayerProgress,
): PatternUnlockStatus {
  const collectedCount = progress.solvedTermIds.length;
  const clearedStage8 =
    progress.clearedStage8 || progress.highestClearedStage >= 8;
  switch (patternId) {
    case 'missile_guard':
      return {unlocked: true, requirements: []};
    case 'spread':
      return {
        unlocked:
          progress.highestClearedStage >= 3 &&
          progress.totalPlays >= 1 &&
          collectedCount >= 10,
        requirements: [
          {
            label:
              progress.highestClearedStage >= 3
                ? 'STAGE 3 クリア済'
                : 'STAGE 3 クリア',
            met: progress.highestClearedStage >= 3,
          },
          {
            label: `累計プレイ ${Math.min(progress.totalPlays, 1)}/1`,
            met: progress.totalPlays >= 1,
          },
          {
            label: `Parts ${Math.min(collectedCount, 10)}/10`,
            met: collectedCount >= 10,
          },
        ],
      };
    case 'balance':
      return {
        unlocked:
          progress.highestClearedStage >= 6 &&
          progress.totalPlays >= 2 &&
          collectedCount >= 30,
        requirements: [
          {
            label:
              progress.highestClearedStage >= 6
                ? 'STAGE 6 クリア済'
                : 'STAGE 6 クリア',
            met: progress.highestClearedStage >= 6,
          },
          {
            label: `累計プレイ ${Math.min(progress.totalPlays, 2)}/2`,
            met: progress.totalPlays >= 2,
          },
          {
            label: `Parts ${Math.min(collectedCount, 30)}/30`,
            met: collectedCount >= 30,
          },
        ],
      };
    case 'pierce':
      return {
        unlocked:
          clearedStage8 &&
          progress.totalPlays >= 3 &&
          collectedCount >= 50,
        requirements: [
          {
            label: clearedStage8 ? 'STAGE 8 クリア済' : 'STAGE 8 クリア',
            met: clearedStage8,
          },
          {
            label: `累計プレイ ${Math.min(progress.totalPlays, 3)}/3`,
            met: progress.totalPlays >= 3,
          },
          {
            label: `Parts ${Math.min(collectedCount, 50)}/50`,
            met: collectedCount >= 50,
          },
        ],
      };
  }
}
