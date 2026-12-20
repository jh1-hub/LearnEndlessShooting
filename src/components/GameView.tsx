import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Check,
  Flame,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Shield,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AutoBattleCanvas,
  AutoBattleHandle,
  BattleTelemetry,
} from '../game/AutoBattleCanvas';
import {bgmManager} from '../game/bgm';
import {COURSES, UPGRADE_PATTERNS} from '../game/data';
import {
  ALL_PATTERN_IDS,
  computeSquadSnapshot,
  describeAchievedUpgrade,
  MAX_UNIT_LEVEL,
  PATTERN_META,
  SQUAD_MAX_CORRECT,
} from '../game/evolution';
import {
  PlayerProgress,
  readProgress,
  recordPlayRun,
  recordRevengeUnlocked,
  recordSolvedTerm,
  recordWrongTerm,
} from '../game/progress';
import {
  pickNextQuizQuestion,
  QuizQuestion,
  TOTAL_QUIZ_TERM_COUNT,
} from '../game/quizData';
import {
  getGlobalTopScore,
  readCourseScores,
  recordCourseScore,
} from '../game/scores';
import {synthAudio} from '../game/sound';
import {
  CourseHighScores,
  CourseId,
  GameSettings,
  GameState,
  UpgradePatternId,
} from '../game/types';
import {PartsCollectionView} from './PartsCollectionView';
import {CoursePreviewSvg, PatternMiniDiagram} from './WeaponVisuals';

const INITIAL_QUIZ_TIME_LIMIT_SEC = 60;
const MIN_QUIZ_TIME_LIMIT_SEC = 5;
const CORRECT_FEEDBACK_SEC = 0.9;
const WRONG_FEEDBACK_SEC = 2.2;
const ENDING_DURATION_SEC = 15;

function getQuestionTimeLimit(questionIndex: number): number {
  let limit = INITIAL_QUIZ_TIME_LIMIT_SEC;
  for (let i = 0; i < questionIndex; i++) {
    if (limit > 20) {
      limit = Math.max(20, limit - 1);
    } else if (limit > 15) {
      limit = Math.max(15, limit - 0.5);
    } else if (limit > 10) {
      limit = Math.max(10, limit - 0.25);
    } else if (limit > MIN_QUIZ_TIME_LIMIT_SEC) {
      limit = Math.max(MIN_QUIZ_TIME_LIMIT_SEC, limit - 0.125);
    } else {
      return MIN_QUIZ_TIME_LIMIT_SEC;
    }
  }
  return Math.max(MIN_QUIZ_TIME_LIMIT_SEC, limit);
}
const MAX_SHIELD = 3;
const SETTINGS_STORAGE_KEY = 'arrow01_settings_v1';
const CHOICE_LABELS = ['A', 'B', 'C', 'D'] as const;
const COURSE_ORDER: CourseId[] = ['orbital', 'neon_city', 'foundry', 'cyber_vault'];

type FullscreenDocument = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

function getFullscreenElement(): Element | null {
  if (typeof document === 'undefined') return null;
  const doc = document as FullscreenDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

function isFullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as FullscreenDocument;
  const root = document.documentElement as FullscreenElement;
  return Boolean(
    doc.fullscreenEnabled ||
      doc.webkitFullscreenEnabled ||
      root.requestFullscreen ||
      root.webkitRequestFullscreen,
  );
}

function formatSquadProgressShort(
  patternId: UpgradePatternId,
  totalCorrect: number,
): string {
  const snap = computeSquadSnapshot(patternId, totalCorrect);
  if (snap.loopTier > 0) {
    return `全4機 MAX · LOOP ${snap.loopTier} (+${snap.loopStep})`;
  }
  const active = snap.units[snap.activeSlotIndex];
  const maxedCount = snap.units.filter((u) => u.isMax).length;
  if (!active) return `${PATTERN_META[patternId].name} Lv.1`;
  const activeMeta = PATTERN_META[active.patternId];
  if (maxedCount === 0) {
    return `${activeMeta.name} Lv.${active.level}/${MAX_UNIT_LEVEL}`;
  }
  return `MAX ${maxedCount}機 · 僚機${snap.activeSlotIndex} ${activeMeta.name} Lv.${active.level}`;
}

export const GameView: React.FC = () => {
  const battleRef = useRef<AutoBattleHandle | null>(null);
  const usedQuizIdsRef = useRef<Set<string>>(new Set());
  const advanceTimerRef = useRef<number | null>(null);
  const fatalFallbackTimerRef = useRef<number | null>(null);
  const timeLimitRef = useRef<number>(INITIAL_QUIZ_TIME_LIMIT_SEC);
  const timeRemainingRef = useRef<number>(INITIAL_QUIZ_TIME_LIMIT_SEC);
  const questionIndexRef = useRef<number>(0);
  const questionResolvedRef = useRef<boolean>(false);
  const runRecordedRef = useRef(false);
  const topOverlayRef = useRef<HTMLDivElement | null>(null);
  const [combatTopFraction, setCombatTopFraction] = useState(0.36);

  const [gameState, setGameState] = useState<GameState>('TITLE_MENU');
  const [selectedPattern, setSelectedPattern] =
    useState<UpgradePatternId>('missile_guard');
  const [selectedCourse, setSelectedCourse] = useState<CourseId>('orbital');
  const [progress, setProgress] = useState<PlayerProgress>(readProgress);
  const [courseScores, setCourseScores] = useState<CourseHighScores>(readCourseScores);
  const [highScore, setHighScore] = useState<number>(() =>
    getGlobalTopScore(readCourseScores()),
  );

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [highScoresOpen, setHighScoresOpen] = useState(false);
  const [collectionOpen, setCollectionOpen] = useState(false);
  const [rankingTab, setRankingTab] = useState<CourseId>('orbital');
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    Boolean(getFullscreenElement()),
  );
  const [canFullscreen] = useState<boolean>(isFullscreenSupported);

  const [settings, setSettings] = useState<GameSettings>(() => {
    const defaults: GameSettings = {
      autoShot: true,
      bgmEnabled: true,
      sfxEnabled: true,
      bgmVolume: 0.65,
      sfxVolume: 0.85,
      touchSensitivity: 1.2,
      screenShake: true,
      transparentBullets: false,
    };
    if (typeof window === 'undefined') return defaults;
    try {
      const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw) as Partial<GameSettings>;
      return {
        autoShot: true,
        bgmEnabled:
          typeof parsed.bgmEnabled === 'boolean'
            ? parsed.bgmEnabled
            : defaults.bgmEnabled,
        sfxEnabled:
          typeof parsed.sfxEnabled === 'boolean'
            ? parsed.sfxEnabled
            : defaults.sfxEnabled,
        bgmVolume:
          typeof parsed.bgmVolume === 'number'
            ? Math.max(0, Math.min(1, parsed.bgmVolume))
            : defaults.bgmVolume,
        sfxVolume:
          typeof parsed.sfxVolume === 'number'
            ? Math.max(0, Math.min(1, parsed.sfxVolume))
            : defaults.sfxVolume,
        touchSensitivity: defaults.touchSensitivity,
        screenShake:
          typeof parsed.screenShake === 'boolean'
            ? parsed.screenShake
            : defaults.screenShake,
        transparentBullets:
          typeof parsed.transparentBullets === 'boolean'
            ? parsed.transparentBullets
            : defaults.transparentBullets,
      };
    } catch {
      return defaults;
    }
  });

  // Active run state
  const [totalCorrect, setTotalCorrect] = useState(0);
  const [totalAnswered, setTotalAnswered] = useState(0);
  const [shield, setShield] = useState(MAX_SHIELD);
  const [question, setQuestion] = useState<QuizQuestion | null>(null);
  const [timeLimit, setTimeLimit] = useState(INITIAL_QUIZ_TIME_LIMIT_SEC);
  const [timeRemaining, setTimeRemaining] = useState(INITIAL_QUIZ_TIME_LIMIT_SEC);
  const [selectedChoiceIdx, setSelectedChoiceIdx] = useState<number | null>(null);
  const [quizResult, setQuizResult] = useState<'none' | 'correct' | 'wrong' | 'timeout'>('none');
  const [feedbackMessage, setFeedbackMessage] = useState<string>('');
  const [lastFatalPending, setLastFatalPending] = useState(false);
  const [revengeMode, setRevengeMode] = useState(false);
  const [endingPhase, setEndingPhase] = useState<'none' | 'playing' | 'unlock_modal'>('none');
  const [endingElapsed, setEndingElapsed] = useState(0);

  const [telemetry, setTelemetry] = useState<BattleTelemetry>({
    score: 0,
    enemiesDefeated: 0,
    combo: 0,
    bossActive: false,
    bossName: '',
    bossHp: 0,
    bossMaxHp: 1,
  });

  const telemetryRef = useRef(telemetry);
  telemetryRef.current = telemetry;
  const totalCorrectRef = useRef(totalCorrect);
  totalCorrectRef.current = totalCorrect;
  const shieldRef = useRef(shield);
  shieldRef.current = shield;
  const revengeModeRef = useRef(revengeMode);
  revengeModeRef.current = revengeMode;
  const endingShownRef = useRef(false);

  const squadSnapshot = useMemo(
    () => computeSquadSnapshot(selectedPattern, totalCorrect),
    [selectedPattern, totalCorrect],
  );

  // Persist audio/display settings & sync audio engines
  useEffect(() => {
    bgmManager.setEnabled(settings.bgmEnabled);
    bgmManager.setVolume(settings.bgmVolume);
    synthAudio.setEnabled(settings.sfxEnabled);
    synthAudio.setVolume(settings.sfxVolume);
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage errors
    }
  }, [settings]);

  // Preload BGM quietly in background without blocking start button
  useEffect(() => {
    void bgmManager.preloadAll();
  }, []);

  useEffect(() => {
    if (gameState === 'TITLE_MENU') {
      bgmManager.setMode('top');
    } else if (gameState === 'PLAYING') {
      bgmManager.setMode('game');
      bgmManager.setPaused(false);
    } else if (gameState === 'PAUSED') {
      bgmManager.setMode('game');
      bgmManager.setPaused(true);
    } else if (gameState === 'GAME_OVER') {
      bgmManager.setMode('none');
    }
  }, [gameState]);

  useEffect(() => {
    const syncFs = () => setIsFullscreen(Boolean(getFullscreenElement()));
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    return () => {
      document.removeEventListener('fullscreenchange', syncFs);
      document.removeEventListener('webkitfullscreenchange', syncFs);
    };
  }, []);

  useEffect(() => {
    if (gameState === 'TITLE_MENU') return;
    const measure = () => {
      const el = topOverlayRef.current;
      if (!el) return;
      const vh = window.innerHeight || 720;
      const frac = Math.max(0.24, Math.min(0.68, el.getBoundingClientRect().height / vh));
      setCombatTopFraction(frac);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (topOverlayRef.current) ro.observe(topOverlayRef.current);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [gameState, question, quizResult]);

  const clearAdvanceTimer = useCallback(() => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    if (fatalFallbackTimerRef.current !== null) {
      window.clearTimeout(fatalFallbackTimerRef.current);
      fatalFallbackTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearAdvanceTimer, [clearAdvanceTimer]);

  const loadNextQuestion = useCallback(
    (courseId: CourseId, nextQuestionIdx: number, useRevenge = revengeModeRef.current) => {
      const nextQ = pickNextQuizQuestion(usedQuizIdsRef.current, courseId, useRevenge);
      const nextLimit = getQuestionTimeLimit(nextQuestionIdx);
      questionIndexRef.current = nextQuestionIdx;
      questionResolvedRef.current = false;
      timeLimitRef.current = nextLimit;
      timeRemainingRef.current = nextLimit;
      battleRef.current?.notifyQuestionStart();
      setQuestion(nextQ);
      setTimeLimit(nextLimit);
      setTimeRemaining(nextLimit);
      setSelectedChoiceIdx(null);
      setQuizResult('none');
      setFeedbackMessage('');
    },
    [],
  );

  const recordRunResult = useCallback(() => {
    if (runRecordedRef.current) return;
    runRecordedRef.current = true;
    const snap = computeSquadSnapshot(selectedPattern, totalCorrectRef.current);
    const updated = recordCourseScore(selectedCourse, {
      score: telemetryRef.current.score,
      patternId: selectedPattern,
      stageNumber: totalCorrectRef.current,
      endlessLoop: snap.loopTier,
      timestamp: Date.now(),
    });
    setCourseScores(updated);
    setHighScore(getGlobalTopScore(updated));
    setProgress(recordPlayRun());
  }, [selectedCourse, selectedPattern]);

  const startNewRun = useCallback(
    (useRevenge = false) => {
      clearAdvanceTimer();
      synthAudio.unlock();
      runRecordedRef.current = false;
      endingShownRef.current = false;
      usedQuizIdsRef.current = new Set();
      revengeModeRef.current = useRevenge;
      setRevengeMode(useRevenge);
      setEndingPhase('none');
      setEndingElapsed(0);
      setTotalCorrect(0);
      setTotalAnswered(0);
      setShield(MAX_SHIELD);
      shieldRef.current = MAX_SHIELD;
      totalCorrectRef.current = 0;
      setLastFatalPending(false);
      setSettingsOpen(false);
      setHighScoresOpen(false);
      setCollectionOpen(false);
      setTelemetry({
        score: 0,
        enemiesDefeated: 0,
        combo: 0,
        bossActive: false,
        bossName: '',
        bossHp: 0,
        bossMaxHp: 1,
      });
      battleRef.current?.resetRun(selectedPattern, selectedCourse);
      questionIndexRef.current = 0;
      loadNextQuestion(selectedCourse, 0, useRevenge);
      bgmManager.restartGameTrack();
      setGameState('PLAYING');
    },
    [clearAdvanceTimer, loadNextQuestion, selectedCourse, selectedPattern],
  );

  const returnToTitle = useCallback(() => {
    clearAdvanceTimer();
    battleRef.current?.finishEndingSequence();
    setEndingPhase('none');
    setEndingElapsed(0);
    setSettingsOpen(false);
    setGameState('TITLE_MENU');
    setProgress(readProgress());
  }, [clearAdvanceTimer]);

  const finishEndingAndResume = useCallback(() => {
    battleRef.current?.finishEndingSequence();
    setEndingPhase('none');
    setEndingElapsed(0);
    loadNextQuestion(selectedCourse, questionIndexRef.current + 1, revengeModeRef.current);
  }, [loadNextQuestion, selectedCourse]);

  const handleMissOutcome = useCallback(
    (q: QuizQuestion, choiceIdx: number | null, isTimeout: boolean) => {
      if (questionResolvedRef.current) return;
      questionResolvedRef.current = true;
      clearAdvanceTimer();
      recordWrongTerm(q.termId);
      setProgress(readProgress());
      synthAudio.playQuizWrong();

      const nextShield = Math.max(0, shieldRef.current - 1);
      shieldRef.current = nextShield;
      const isFatal = nextShield <= 0;
      setLastFatalPending(isFatal);
      setSelectedChoiceIdx(choiceIdx);
      setQuizResult(isTimeout ? 'timeout' : 'wrong');

      const correctLabel = CHOICE_LABELS[q.correctIndex];
      const correctText = q.choices[q.correctIndex];
      setFeedbackMessage(
        isTimeout
          ? `時間切れ · 正解 ${correctLabel}：${correctText}`
          : `不正解 · 正解 ${correctLabel}：${correctText}`,
      );

      // Let an enemy bullet slip past naturally and strike the player ship
      battleRef.current?.triggerMissAttack(nextShield);

      if (isFatal) {
        fatalFallbackTimerRef.current = window.setTimeout(() => {
          recordRunResult();
          setGameState('GAME_OVER');
        }, 4500);
      } else {
        advanceTimerRef.current = window.setTimeout(() => {
          loadNextQuestion(selectedCourse, questionIndexRef.current + 1);
        }, WRONG_FEEDBACK_SEC * 1000);
      }
    },
    [clearAdvanceTimer, loadNextQuestion, recordRunResult, selectedCourse],
  );

  const handleAnswerSelect = useCallback(
    (choiceIdx: number) => {
      if (
        gameState !== 'PLAYING' ||
        !question ||
        quizResult !== 'none' ||
        lastFatalPending ||
        questionResolvedRef.current
      ) {
        return;
      }
      synthAudio.unlock();
      setTotalAnswered((prev) => prev + 1);

      if (choiceIdx === question.correctIndex) {
        questionResolvedRef.current = true;
        clearAdvanceTimer();
        recordSolvedTerm(question.termId);
        setProgress(readProgress());
        synthAudio.playQuizCorrect();

        const nextCorrect = totalCorrectRef.current + 1;
        totalCorrectRef.current = nextCorrect;
        setTotalCorrect(nextCorrect);

        const upgrade = describeAchievedUpgrade(selectedPattern, nextCorrect);
        const speedBonus =
          battleRef.current?.applyCorrectUpgrade(
            nextCorrect,
            timeRemainingRef.current,
            timeLimitRef.current,
          ) ?? 0;
        setSelectedChoiceIdx(choiceIdx);
        setQuizResult('correct');
        setFeedbackMessage(
          speedBonus > 0
            ? `正解！ ${upgrade.label} (+${speedBonus.toLocaleString()})`
            : `正解！ ${upgrade.label}`,
        );

        // Trigger the 15s cinematic ending on clearing Q100 (even if REVENGE MODE is already unlocked!)
        if (nextCorrect === SQUAD_MAX_CORRECT && !endingShownRef.current) {
          endingShownRef.current = true;
          const updatedProg = recordRevengeUnlocked();
          setProgress(updatedProg);
          setEndingElapsed(0);
          setEndingPhase('playing');
          battleRef.current?.startEndingSequence();
          return;
        }

        advanceTimerRef.current = window.setTimeout(() => {
          loadNextQuestion(selectedCourse, questionIndexRef.current + 1, revengeModeRef.current);
        }, CORRECT_FEEDBACK_SEC * 1000);
      } else {
        handleMissOutcome(question, choiceIdx, false);
      }
    },
    [
      clearAdvanceTimer,
      gameState,
      handleMissOutcome,
      lastFatalPending,
      loadNextQuestion,
      question,
      quizResult,
      selectedCourse,
      selectedPattern,
    ],
  );

  // Countdown timer during active question (strictly no side effects inside state updaters)
  useEffect(() => {
    if (
      gameState !== 'PLAYING' ||
      !question ||
      quizResult !== 'none' ||
      lastFatalPending ||
      endingPhase !== 'none'
    ) {
      return;
    }
    const id = window.setInterval(() => {
      if (questionResolvedRef.current) {
        window.clearInterval(id);
        return;
      }
      const next = Math.max(0, timeRemainingRef.current - 0.1);
      timeRemainingRef.current = next;
      setTimeRemaining(next);
      if (next <= 0) {
        window.clearInterval(id);
        setTotalAnswered((cnt) => cnt + 1);
        handleMissOutcome(question, null, true);
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [endingPhase, gameState, handleMissOutcome, lastFatalPending, question, quizResult]);

  // 15-second cinematic ending progression timer -> opens REVENGE MODE Unlock! modal
  useEffect(() => {
    if (endingPhase !== 'playing') return;
    const startMs = Date.now();
    const id = window.setInterval(() => {
      const elapsed = Math.min(ENDING_DURATION_SEC, (Date.now() - startMs) / 1000);
      setEndingElapsed(elapsed);
      if (elapsed >= ENDING_DURATION_SEC) {
        window.clearInterval(id);
        setEndingPhase('unlock_modal');
      }
    }, 80);
    return () => window.clearInterval(id);
  }, [endingPhase]);

  // Keyboard shortcuts: 1-4 / A-D to answer, Escape/P to pause, Enter/Space on Unlock modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (endingPhase === 'unlock_modal') {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          finishEndingAndResume();
        }
        return;
      }
      if (endingPhase === 'playing') return;

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
        if (highScoresOpen) {
          setHighScoresOpen(false);
          return;
        }
        if (collectionOpen) {
          setCollectionOpen(false);
          return;
        }
        if (gameState === 'PLAYING') {
          setGameState('PAUSED');
        } else if (gameState === 'PAUSED') {
          setGameState('PLAYING');
        }
        return;
      }

      if (gameState !== 'PLAYING' || quizResult !== 'none') return;
      const keyMap: Record<string, number> = {
        Digit1: 0,
        Numpad1: 0,
        KeyA: 0,
        Digit2: 1,
        Numpad2: 1,
        KeyB: 1,
        Digit3: 2,
        Numpad3: 2,
        KeyC: 2,
        Digit4: 3,
        Numpad4: 3,
        KeyD: 3,
      };
      if (e.code in keyMap) {
        e.preventDefault();
        handleAnswerSelect(keyMap[e.code]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    collectionOpen,
    endingPhase,
    finishEndingAndResume,
    gameState,
    handleAnswerSelect,
    highScoresOpen,
    quizResult,
    settingsOpen,
  ]);

  const handlePierceImpact = useCallback((remainingShield: number) => {
    setShield(remainingShield);
    shieldRef.current = remainingShield;
  }, []);

  const handleFatalDestroyed = useCallback(() => {
    clearAdvanceTimer();
    recordRunResult();
    setGameState('GAME_OVER');
  }, [clearAdvanceTimer, recordRunResult]);

  const toggleQuickMute = () => {
    setSettings((prev) => {
      const anyOn = prev.bgmEnabled || prev.sfxEnabled;
      return {...prev, bgmEnabled: !anyOn, sfxEnabled: !anyOn};
    });
  };

  const toggleFullscreen = async () => {
    const doc = document as FullscreenDocument;
    const root = document.documentElement as FullscreenElement;
    if (getFullscreenElement()) {
      try {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      } catch {
        // Ignore
      }
    } else {
      try {
        if (root.requestFullscreen) await root.requestFullscreen();
        else if (root.webkitRequestFullscreen) await root.webkitRequestFullscreen();
      } catch {
        // Ignore
      }
    }
    setIsFullscreen(Boolean(getFullscreenElement()));
  };

  const anyAudioEnabled = settings.bgmEnabled || settings.sfxEnabled;
  const timerRatio = Math.max(0, Math.min(1, timeRemaining / Math.max(1, timeLimit)));
  const isCriticalTime = timeRemaining <= Math.min(5, timeLimit * 0.35);
  const isWarningTime = timeRemaining <= Math.min(10, timeLimit * 0.6);
  const timerBarColor = isCriticalTime
    ? 'bg-rose-500'
    : isWarningTime
      ? 'bg-amber-400'
      : 'bg-emerald-400';
  const timerTextColor = isCriticalTime
    ? 'text-rose-400'
    : isWarningTime
      ? 'text-amber-300'
      : 'text-emerald-300';

  const accuracyPct =
    totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0;

  const shipShortRole: Record<UpgradePatternId, string> = {
    missile_guard: 'MISSILE',
    spread: 'SPREAD',
    balance: 'BALANCE',
    pierce: 'PIERCE',
  };

  return (
    <div
      className={`relative w-screen h-[100dvh] text-slate-100 overflow-hidden select-none transition-colors duration-700 ${
        revengeMode ? 'bg-[#120308]' : 'bg-[#050811]'
      }`}
    >
      {/* === FULL-BLEED PLAYING / PAUSED / GAME OVER LAYOUT === */}
      {gameState !== 'TITLE_MENU' && (
        <div className="relative w-full h-full">
          {/* Full-screen Auto-Battle Canvas */}
          <div className="fixed inset-0 z-0">
            <AutoBattleCanvas
              gameState={gameState}
              patternId={selectedPattern}
              courseId={selectedCourse}
              totalCorrect={totalCorrect}
              shield={shield}
              maxShield={MAX_SHIELD}
              settings={settings}
              revengeMode={revengeMode}
              endingActive={endingPhase !== 'none'}
              combatTopFraction={combatTopFraction}
              onTelemetry={setTelemetry}
              onFatalDestroyed={handleFatalDestroyed}
              onPierceImpact={handlePierceImpact}
              battleRef={battleRef}
            />
          </div>

          {/* Ultra-Transparent Top HUD + Quiz + 4 Choices Overlay (hidden during 15s Q100 ending) */}
          <div
            ref={topOverlayRef}
            className={`pointer-events-none fixed inset-x-0 top-0 z-10 pb-3 transition-opacity duration-500 ${
              endingPhase !== 'none' ? 'opacity-0 invisible' : 'opacity-100'
            }`}
          >
            {/* Slim Top Status Row */}
            <header className="w-full px-3 sm:px-5 pt-2.5 pb-1.5 flex items-center justify-between gap-3">
              {/* Shield */}
              <div className="flex items-center gap-2 shrink-0">
                <div className="flex items-center gap-1 text-xs font-mono font-semibold tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                  <Shield
                    className={`w-3.5 h-3.5 ${shield <= 1 ? 'text-rose-400' : 'text-cyan-400'}`}
                  />
                  <span className={shield <= 1 ? 'text-rose-400' : 'text-slate-100'}>
                    {shield}/{MAX_SHIELD}
                  </span>
                </div>
                <div className="flex items-center gap-1 w-14 sm:w-20">
                  {Array.from({length: MAX_SHIELD}).map((_, idx) => (
                    <div
                      key={idx}
                      className={`h-1.5 flex-1 rounded-xs transition-colors ${
                        idx < shield
                          ? shield === 1
                            ? 'bg-rose-500'
                            : 'bg-cyan-400'
                          : 'bg-white/15'
                      }`}
                    />
                  ))}
                </div>
              </div>

              {/* Center Progress */}
              <div className="hidden sm:flex items-center gap-2 text-xs font-mono text-slate-100/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] truncate min-w-0">
                {revengeMode && (
                  <>
                    <span className="text-rose-400 font-bold tracking-wider whitespace-nowrap">
                      REVENGE
                    </span>
                    <span className="text-white/35">·</span>
                  </>
                )}
                <span className="font-semibold tabular-nums">{totalCorrect}</span>
                <span className="text-white/35">·</span>
                <span
                  className="truncate font-semibold"
                  style={{color: PATTERN_META[selectedPattern].accent}}
                >
                  {formatSquadProgressShort(selectedPattern, totalCorrect)}
                </span>
              </div>

              {/* Right Score & Icons */}
              <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                <div className="text-right font-mono tabular-nums leading-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                  <div className="text-xs sm:text-sm font-bold text-white">
                    {telemetry.score.toLocaleString()}
                  </div>
                </div>
                <div className="pointer-events-auto flex items-center gap-1">
                  <button
                    type="button"
                    onClick={toggleQuickMute}
                    aria-label={anyAudioEnabled ? 'ミュート' : 'サウンド有効化'}
                    className="p-1.5 rounded-md bg-slate-950/25 border border-white/15 text-slate-100 hover:border-cyan-400 transition-colors cursor-pointer"
                  >
                    {anyAudioEnabled ? (
                      <Volume2 className="w-3.5 h-3.5" />
                    ) : (
                      <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                  {canFullscreen && (
                    <button
                      type="button"
                      onClick={() => void toggleFullscreen()}
                      aria-label={isFullscreen ? '全画面を解除' : '全画面表示'}
                      className="p-1.5 rounded-md bg-slate-950/25 border border-white/15 text-slate-100 hover:border-cyan-400 transition-colors cursor-pointer hidden sm:flex"
                    >
                      {isFullscreen ? (
                        <Minimize2 className="w-3.5 h-3.5 text-cyan-300" />
                      ) : (
                        <Maximize2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setGameState((prev) => (prev === 'PAUSED' ? 'PLAYING' : 'PAUSED'))
                    }
                    aria-label={gameState === 'PAUSED' ? '再開' : '一時停止'}
                    className="p-1.5 rounded-md bg-slate-950/25 border border-white/15 text-slate-100 hover:border-cyan-400 transition-colors cursor-pointer"
                  >
                    {gameState === 'PAUSED' ? (
                      <Play className="w-3.5 h-3.5 text-cyan-400" />
                    ) : (
                      <Pause className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (gameState === 'PLAYING') setGameState('PAUSED');
                      setSettingsOpen(true);
                    }}
                    aria-label="設定を開く"
                    className="p-1.5 rounded-md bg-slate-950/25 border border-white/15 text-slate-100 hover:border-cyan-400 transition-colors cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </header>

            {/* Clear Floating Quiz & 4-Choice Overlay (only text glyphs carry subtle backing) */}
            <section className="w-full px-3 sm:px-5 pt-0.5">
              <div className="max-w-4xl mx-auto px-1 sm:px-2 py-1 flex flex-col gap-[clamp(5px,1vh,11px)] sm:gap-1.5">
                {/* Meta & Timer */}
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
                  <div className="flex items-center gap-1.5 text-slate-100/95 truncate min-w-0 bg-slate-950/38 px-2 py-0.5 rounded-sm">
                    <span className="text-cyan-300 font-bold whitespace-nowrap">
                      Q.{totalAnswered + (quizResult === 'none' ? 1 : 0)}
                    </span>
                    <span className="text-white/40">·</span>
                    <span className="truncate">{question?.category ?? ''}</span>
                  </div>
                  <div
                    className={`font-bold tabular-nums whitespace-nowrap shrink-0 bg-slate-950/38 px-2 py-0.5 rounded-sm ${timerTextColor}`}
                  >
                    {quizResult === 'none'
                      ? timeLimit < 20 || timeRemaining < 10
                        ? `${timeRemaining.toFixed(1)}s`
                        : `${Math.ceil(timeRemaining).toString().padStart(2, '0')}s`
                      : quizResult === 'correct'
                        ? 'OK'
                        : quizResult === 'timeout'
                          ? 'TIME UP'
                          : 'MISS'}
                  </div>
                </div>

                {/* Hairline Timer Bar */}
                <div className="w-full h-0.5 bg-white/18 rounded-xs overflow-hidden">
                  <div
                    className={`h-full transition-[width] duration-100 ${
                      quizResult === 'correct'
                        ? 'bg-emerald-400'
                        : quizResult === 'wrong' || quizResult === 'timeout'
                          ? 'bg-rose-500'
                          : timerBarColor
                    }`}
                    style={{width: `${quizResult === 'none' ? timerRatio * 100 : 100}%`}}
                  />
                </div>

                {/* Question Prompt (tight highlight only behind the characters) */}
                <p className="text-[13px] sm:text-[15px] font-bold text-white leading-relaxed line-clamp-3 min-h-[2.2rem] sm:min-h-[2.4rem]">
                  <span className="bg-slate-950/48 px-2 py-0.5 rounded-sm box-decoration-clone drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">
                    {question?.question ?? ''}
                  </span>
                </p>

                {/* Clear 4 Choice Buttons (evenly distributed responsive height/gap on mobile) */}
                <div className="pointer-events-auto grid grid-cols-1 sm:grid-cols-2 gap-[clamp(8px,1.25vh,14px)] sm:gap-1.5">
                  {(question?.choices ?? ['', '', '', '']).map((choiceText, idx) => {
                    const isCorrectChoice = question?.correctIndex === idx;
                    const isSelected = selectedChoiceIdx === idx;
                    let btnClasses =
                      'bg-transparent border-white/22 text-slate-50 hover:border-cyan-400/90 hover:bg-slate-950/28';

                    if (quizResult !== 'none') {
                      if (isCorrectChoice) {
                        btnClasses =
                          'bg-emerald-950/55 border-emerald-400 text-emerald-50';
                      } else if (isSelected) {
                        btnClasses =
                          'bg-rose-950/55 border-rose-400 text-rose-50';
                      } else {
                        btnClasses =
                          'bg-transparent border-white/10 text-slate-300/45';
                      }
                    }

                    return (
                      <button
                        key={`${question?.id ?? 'q'}-${idx}`}
                        type="button"
                        disabled={quizResult !== 'none' || lastFatalPending}
                        onClick={() => handleAnswerSelect(idx)}
                        className={`min-h-[clamp(44px,6vh,56px)] sm:min-h-[44px] px-3 py-2 sm:py-1 rounded-lg border text-left flex items-center justify-between gap-2.5 sm:gap-2 transition-colors duration-150 cursor-pointer disabled:cursor-default ${btnClasses}`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`text-[11px] font-mono font-bold w-5 h-5 rounded-sm flex items-center justify-center shrink-0 ${
                              quizResult !== 'none' && isCorrectChoice
                                ? 'bg-emerald-400 text-slate-950'
                                : quizResult !== 'none' && isSelected
                                  ? 'bg-rose-500 text-white'
                                  : 'bg-slate-950/55 text-cyan-300 border border-white/15'
                            }`}
                          >
                            {CHOICE_LABELS[idx]}
                          </span>
                          <span className="text-xs sm:text-[13px] font-semibold leading-tight break-words bg-slate-950/42 px-1.5 py-0.5 rounded-sm box-decoration-clone drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
                            {choiceText}
                          </span>
                        </div>
                        {quizResult !== 'none' && isCorrectChoice && (
                          <Check className="w-4 h-4 text-emerald-300 shrink-0" />
                        )}
                        {quizResult !== 'none' && isSelected && !isCorrectChoice && (
                          <X className="w-4 h-4 text-rose-300 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Single-line Feedback or Next Tag */}
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono min-h-[1rem] drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
                  {quizResult !== 'none' ? (
                    <span
                      className={`font-semibold truncate bg-slate-950/48 px-2 py-0.5 rounded-sm ${
                        quizResult === 'correct' ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {feedbackMessage}
                    </span>
                  ) : (
                    <span className="text-slate-100/90 truncate bg-slate-950/38 px-2 py-0.5 rounded-sm">
                      NEXT <span className="text-white font-semibold ml-1">{squadSnapshot.nextUpgradeTag}</span>
                    </span>
                  )}
                </div>
                {/* Boss Health Bar (Reserved in-flow slot below NEXT/feedback so boss spawn/defeat never jumps layout or overlaps text) */}
                <div
                  aria-hidden={!telemetry.bossActive}
                  className={`w-full max-w-sm mx-auto bg-slate-950/45 rounded-sm px-2.5 py-1 mt-0.5 min-h-[28px] transition-opacity duration-300 ${
                    telemetry.bossActive ? 'opacity-100' : 'opacity-0 invisible'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-rose-300 mb-0.5">
                    <span className="font-semibold truncate">{telemetry.bossName || '\u00A0'}</span>
                    <span className="tabular-nums shrink-0">
                      {telemetry.bossActive
                        ? `${Math.max(0, Math.ceil((telemetry.bossHp / Math.max(1, telemetry.bossMaxHp)) * 100))}%`
                        : '0%'}
                    </span>
                  </div>
                  <div className="h-1 bg-white/15 rounded-xs overflow-hidden">
                    <div
                      className="h-full bg-rose-500 transition-[width] duration-100"
                      style={{
                        width: `${Math.max(0, Math.min(100, (telemetry.bossHp / Math.max(1, telemetry.bossMaxHp)) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* Subtle Bottom Formation Line */}
          <div
            className={`pointer-events-none fixed bottom-2 inset-x-3 z-10 flex items-center justify-between gap-2 text-[10px] sm:text-[11px] font-mono drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] transition-opacity duration-500 ${
              endingPhase !== 'none' ? 'opacity-0 invisible' : 'opacity-100'
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-200/90">
              {revengeMode && (
                <>
                  <span className="sm:hidden text-rose-400 font-bold tracking-wider whitespace-nowrap">
                    REVENGE
                  </span>
                  <span className="sm:hidden text-white/30">·</span>
                </>
              )}
              {squadSnapshot.units.map((u, idx) => (
                <React.Fragment key={u.patternId}>
                  {idx > 0 && <span className="text-white/30">·</span>}
                  <span style={{color: u.loadout.accentColor}} className="whitespace-nowrap font-semibold">
                    {idx === 0 ? '' : `O${idx} `}
                    {PATTERN_META[u.patternId].name} {u.isMax ? 'MAX' : `L${u.level}`}
                  </span>
                </React.Fragment>
              ))}
              {squadSnapshot.loopTier > 0 && (
                <>
                  <span className="text-white/30">·</span>
                  <span className="text-amber-300 font-bold">
                    LOOP {squadSnapshot.loopTier}
                  </span>
                </>
              )}
            </div>
            <div className="text-slate-200/80 tabular-nums whitespace-nowrap">
              {telemetry.enemiesDefeated}
            </div>
          </div>

          {/* === 15-SECOND CINEMATIC Q100 ENDING OVERLAY === */}
          {endingPhase === 'playing' && (
            <div className="fixed inset-0 z-30 flex flex-col items-center justify-between p-6 pointer-events-none">
              {/* Top Mission Clear Banner */}
              <div
                className={`text-center pt-6 sm:pt-10 transition-opacity duration-700 ${
                  endingElapsed < 11.2 ? 'opacity-100' : 'opacity-0'
                }`}
              >
                <div className="font-mono text-[11px] sm:text-xs tracking-[0.38em] text-amber-300/90 uppercase drop-shadow-[0_1px_6px_rgba(0,0,0,0.95)]">
                  {COURSES[selectedCourse].name} · 100 CLEARED
                </div>
                <h2 className="font-display text-3xl sm:text-5xl font-extrabold tracking-wider text-white mt-2 drop-shadow-[0_4px_24px_rgba(250,204,21,0.45)]">
                  {endingElapsed < 3.5
                    ? 'SECTOR CLEARED'
                    : endingElapsed < 7.5
                      ? 'FINAL FORMATION'
                      : 'OPERATION COMPLETE'}
                </h2>
                <div className="w-28 h-0.5 mx-auto mt-3 bg-gradient-to-r from-transparent via-amber-300 to-transparent" />
              </div>

              {/* Lower-Center Rotating Credit Cards (leaves the V-formation completely visible!) */}
              <div className="w-full max-w-xl pb-10 sm:pb-14 text-center">
                {endingElapsed < 3.5 && (
                  <div className="font-mono text-xs sm:text-sm tracking-[0.22em] text-cyan-200/95 drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)]">
                    ALL SQUAD UNITS MAXED · OVERDRIVE READY
                  </div>
                )}

                {endingElapsed >= 3.5 && endingElapsed < 7.5 && (
                  <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 font-mono text-xs sm:text-sm drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)]">
                    {squadSnapshot.units.map((u, idx) => (
                      <div key={u.patternId} className="flex items-center gap-1.5">
                        <span className="text-slate-400 text-[10px]">
                          {idx === 0 ? 'LEAD' : `OPT-${idx}`}
                        </span>
                        <span
                          className="font-bold tracking-wide"
                          style={{color: u.loadout.accentColor}}
                        >
                          {PATTERN_META[u.patternId].name}
                        </span>
                        <span className="text-amber-300 text-[10px] font-bold">MAX</span>
                      </div>
                    ))}
                  </div>
                )}

                {endingElapsed >= 7.5 && endingElapsed < 11.2 && (
                  <div className="grid grid-cols-3 gap-4 max-w-md mx-auto font-mono tabular-nums drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)]">
                    <div>
                      <div className="text-[10px] tracking-[0.24em] text-slate-300/80">SCORE</div>
                      <div className="text-lg sm:text-2xl font-bold text-white mt-0.5">
                        {telemetry.score.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] tracking-[0.24em] text-slate-300/80">KILLS</div>
                      <div className="text-lg sm:text-2xl font-bold text-cyan-300 mt-0.5">
                        {telemetry.enemiesDefeated}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] tracking-[0.24em] text-slate-300/80">ACC</div>
                      <div className="text-lg sm:text-2xl font-bold text-emerald-300 mt-0.5">
                        {accuracyPct}%
                      </div>
                    </div>
                  </div>
                )}

                {endingElapsed >= 11.2 && (
                  <div className="text-center animate-pulse">
                    <div className="font-mono text-[11px] tracking-[0.42em] text-rose-300 uppercase drop-shadow-[0_1px_8px_rgba(0,0,0,0.95)]">
                      ALERT · NEW PROTOCOL
                    </div>
                    <div className="font-display text-2xl sm:text-4xl font-extrabold tracking-[0.14em] text-rose-400 mt-1.5 drop-shadow-[0_0_24px_rgba(244,63,94,0.65)]">
                      OVERDRIVE ENGAGED
                    </div>
                  </div>
                )}
              </div>

              {/* Bottom hairline progress bar & subtle SKIP button */}
              <div className="fixed inset-x-0 bottom-0 h-1 bg-white/10">
                <div
                  className={`h-full transition-[width] duration-100 ${
                    endingElapsed >= 11.0 ? 'bg-rose-500' : 'bg-amber-300'
                  }`}
                  style={{width: `${Math.min(100, (endingElapsed / ENDING_DURATION_SEC) * 100)}%`}}
                />
              </div>
              <button
                type="button"
                onClick={() => setEndingPhase('unlock_modal')}
                className="pointer-events-auto fixed bottom-4 right-4 px-3 py-1.5 rounded-md bg-slate-950/60 hover:bg-slate-900/90 border border-white/20 text-[11px] font-mono tracking-widest text-slate-200 cursor-pointer transition-colors"
              >
                SKIP
              </button>
            </div>
          )}

          {/* === REVENGE MODE Unlock! MODAL (Always shown after 100th clear) === */}
          {endingPhase === 'unlock_modal' && (
            <div className="fixed inset-0 z-40 bg-[#120308]/68 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="w-full max-w-sm bg-[#16060D]/92 border border-rose-500/55 rounded-xl p-6 text-center flex flex-col gap-5 shadow-[0_0_60px_rgba(244,63,94,0.28)]">
                <div className="flex flex-col items-center gap-2">
                  <div className="w-12 h-12 rounded-full bg-rose-500/20 border border-rose-400/60 flex items-center justify-center text-rose-400">
                    <Flame className="w-6 h-6" />
                  </div>
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-wide text-white mt-1">
                    REVENGE MODE Unlock!
                  </h2>
                  <p className="text-xs text-rose-100/80 leading-relaxed mt-1">
                    ホーム画面から誤答率の高い問題・回答数の少ない問題を優先出題する REVENGE MODE がプレイできます。OKを押すと101問目以降を再開します。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={finishEndingAndResume}
                  className="w-full py-3 px-6 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-display font-extrabold tracking-widest text-base transition-colors cursor-pointer"
                >
                  OK
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* === SLEEK MINIMAL TITLE MENU === */}
      {gameState === 'TITLE_MENU' && (
        <div className="relative w-full h-full flex flex-col overflow-y-auto">
          {/* Vivid Full-Bleed Live Demo Backdrop */}
          <div className="pointer-events-none fixed inset-0 z-0 opacity-80">
            <AutoBattleCanvas
              gameState="PLAYING"
              patternId={selectedPattern}
              courseId={selectedCourse}
              totalCorrect={18}
              shield={MAX_SHIELD}
              maxShield={MAX_SHIELD}
              settings={{...settings, sfxEnabled: false}}
              isDemo
              demoLevel={16}
              combatTopFraction={0}
              onTelemetry={() => {}}
              onFatalDestroyed={() => {}}
              battleRef={battleRef}
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[#050811]/72 via-[#050811]/45 to-[#050811]/82" />
          </div>

          <div className="relative z-10 w-full max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10 flex flex-col gap-6 sm:gap-8 my-auto">
            {/* Minimal Wordmark + Utility Icons */}
            <div className="flex items-center justify-between gap-4">
              <h1 className="font-display text-4xl sm:text-6xl font-extrabold tracking-tight text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.75)]">
                ARROW-01
              </h1>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={toggleQuickMute}
                  aria-label={anyAudioEnabled ? 'ミュート' : 'サウンド有効化'}
                  className="p-2 rounded-lg bg-slate-950/50 border border-white/15 backdrop-blur-xs text-slate-100 hover:border-cyan-400 transition-colors cursor-pointer"
                >
                  {anyAudioEnabled ? (
                    <Volume2 className="w-4 h-4" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-slate-400" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setHighScoresOpen(true)}
                  aria-label="ランキング"
                  className="p-2 rounded-lg bg-slate-950/50 border border-white/15 backdrop-blur-xs text-slate-100 hover:border-cyan-400 transition-colors cursor-pointer"
                >
                  <Trophy className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setCollectionOpen(true)}
                  aria-label="用語図鑑"
                  className="p-2 rounded-lg bg-slate-950/50 border border-white/15 backdrop-blur-xs text-slate-100 hover:border-cyan-400 transition-colors cursor-pointer"
                >
                  <Layers className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  aria-label="設定"
                  className="p-2 rounded-lg bg-slate-950/50 border border-white/15 backdrop-blur-xs text-slate-100 hover:border-cyan-400 transition-colors cursor-pointer"
                >
                  <Settings className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Clean Visual Selectors (Zero prose clutter) */}
            <div className="flex flex-col gap-5">
              {/* Course Row */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                {COURSE_ORDER.map((cId) => {
                  const c = COURSES[cId];
                  const active = selectedCourse === cId;
                  return (
                    <button
                      key={cId}
                      type="button"
                      onClick={() => setSelectedCourse(cId)}
                      className={`text-left rounded-lg border p-2 transition-colors cursor-pointer backdrop-blur-xs ${
                        active
                          ? 'bg-slate-950/75 border-cyan-400'
                          : 'bg-slate-950/38 border-white/12 hover:border-white/35'
                      }`}
                    >
                      <CoursePreviewSvg course={c} className="w-full h-11 rounded-sm" />
                      <div className="font-mono text-[11px] font-bold text-white truncate mt-1.5 px-0.5">
                        {c.name}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Ship Type Row */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                {ALL_PATTERN_IDS.map((pId) => {
                  const meta = PATTERN_META[pId];
                  const active = selectedPattern === pId;
                  return (
                    <button
                      key={pId}
                      type="button"
                      onClick={() => setSelectedPattern(pId)}
                      className={`text-left rounded-lg border p-2 transition-colors cursor-pointer backdrop-blur-xs ${
                        active
                          ? 'bg-slate-950/75'
                          : 'bg-slate-950/38 border-white/12 hover:border-white/35'
                      }`}
                      style={{borderColor: active ? meta.accent : undefined}}
                    >
                      <PatternMiniDiagram
                        pattern={UPGRADE_PATTERNS[pId]}
                        className="w-full h-14 bg-[#050914]/80 rounded-sm"
                      />
                      <div className="flex items-center justify-between gap-2 mt-1.5 px-0.5 font-mono text-[11px]">
                        <span className="font-bold" style={{color: meta.accent}}>
                          {meta.name}
                        </span>
                        <span className="text-slate-300/80">{shipShortRole[pId]}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Minimal CTA Row */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="font-mono text-[11px] text-slate-300/80 tabular-nums">
                {progress.solvedTermIds.length}/{TOTAL_QUIZ_TERM_COUNT}
                <span className="mx-2 text-white/25">·</span>
                HI {highScore.toLocaleString()}
              </div>
              <div className="flex items-center gap-2.5 ml-auto">
                {progress.revengeUnlocked && (
                  <button
                    type="button"
                    onClick={() => startNewRun(true)}
                    className="min-w-[144px] py-3 px-6 rounded-lg bg-rose-600 hover:bg-rose-500 border border-rose-300/40 text-white font-display font-extrabold tracking-wider text-base transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center justify-center gap-2"
                  >
                    <Flame className="w-4 h-4 fill-white" />
                    REVENGE
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => startNewRun(false)}
                  className="min-w-[152px] py-3 px-8 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-display font-extrabold tracking-wider text-base transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center justify-center gap-2"
                >
                  <Play className="w-4 h-4 fill-slate-950" />
                  PLAY
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* === SLEEK PAUSE OVERLAY === */}
      {gameState === 'PAUSED' && !settingsOpen && (
        <div className="fixed inset-0 z-40 bg-[#050811]/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-[260px] bg-slate-950/75 border border-white/15 backdrop-blur-md rounded-xl p-5 flex flex-col gap-2.5">
            <h2 className="font-display text-xl font-extrabold tracking-wider text-white text-center pb-1">
              PAUSED
            </h2>
            <button
              type="button"
              onClick={() => setGameState('PLAYING')}
              className="w-full py-2.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-sm tracking-wide cursor-pointer"
            >
              RESUME
            </button>
            <button
              type="button"
              onClick={() => startNewRun(revengeMode)}
              className="w-full py-2.5 rounded-lg bg-white/10 hover:bg-white/18 text-slate-100 font-semibold text-sm tracking-wide cursor-pointer"
            >
              RETRY
            </button>
            <button
              type="button"
              onClick={returnToTitle}
              className="w-full py-2.5 rounded-lg bg-transparent hover:bg-white/8 border border-white/15 text-slate-300 font-semibold text-sm tracking-wide cursor-pointer"
            >
              TITLE
            </button>
          </div>
        </div>
      )}

      {/* === SLEEK MINIMAL GAME OVER OVERLAY === */}
      {gameState === 'GAME_OVER' && (
        <div className="fixed inset-0 z-40 bg-[#050811]/62 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-950/72 border border-white/15 backdrop-blur-md rounded-xl p-6 flex flex-col gap-5">
            <div className="text-center">
              <h2 className="font-display text-3xl font-extrabold tracking-wider text-rose-400">
                GAME OVER
              </h2>
              <div className="text-[11px] font-mono text-slate-300/80 mt-1">
                {revengeMode && (
                  <span className="text-rose-400 font-bold mr-1.5">REVENGE ·</span>
                )}
                {COURSES[selectedCourse].name} · {PATTERN_META[selectedPattern].name}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 font-mono tabular-nums text-center">
              <div className="bg-white/5 rounded-lg py-2.5 px-2">
                <div className="text-[10px] text-slate-400 tracking-wider">SCORE</div>
                <div className="text-lg font-bold text-white mt-0.5">
                  {telemetry.score.toLocaleString()}
                </div>
              </div>
              <div className="bg-white/5 rounded-lg py-2.5 px-2">
                <div className="text-[10px] text-slate-400 tracking-wider">BEST</div>
                <div className="text-lg font-bold text-amber-300 mt-0.5">
                  {highScore.toLocaleString()}
                </div>
              </div>
              <div className="bg-white/5 rounded-lg py-2.5 px-2">
                <div className="text-[10px] text-slate-400 tracking-wider">CORRECT</div>
                <div className="text-base font-bold text-emerald-300 mt-0.5">
                  {totalCorrect} ({accuracyPct}%)
                </div>
              </div>
              <div className="bg-white/5 rounded-lg py-2.5 px-2">
                <div className="text-[10px] text-slate-400 tracking-wider">KILLS</div>
                <div className="text-base font-bold text-cyan-300 mt-0.5">
                  {telemetry.enemiesDefeated}
                </div>
              </div>
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => startNewRun(revengeMode)}
                className={`flex-1 py-2.5 px-4 rounded-lg font-display font-extrabold tracking-wide text-sm cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                  revengeMode
                    ? 'bg-rose-500 hover:bg-rose-400 text-white'
                    : 'bg-cyan-400 hover:bg-cyan-300 text-slate-950'
                }`}
              >
                <RotateCcw className="w-4 h-4" />
                RETRY
              </button>
              <button
                type="button"
                onClick={returnToTitle}
                className="flex-1 py-2.5 px-4 rounded-lg bg-white/10 hover:bg-white/18 text-slate-100 font-display font-bold tracking-wide text-sm cursor-pointer whitespace-nowrap"
              >
                TITLE
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === SETTINGS MODAL === */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-xl p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">設定</h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
                aria-label="閉じる"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-col gap-3 text-sm">
              <label className="flex items-center justify-between">
                <span className="text-slate-200">BGM</span>
                <input
                  type="checkbox"
                  checked={settings.bgmEnabled}
                  onChange={(e) =>
                    setSettings((p) => ({...p, bgmEnabled: e.target.checked}))
                  }
                  className="w-4 h-4 accent-cyan-400 cursor-pointer"
                />
              </label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.bgmVolume}
                onChange={(e) =>
                  setSettings((p) => ({...p, bgmVolume: Number(e.target.value)}))
                }
                className="w-full accent-cyan-400"
              />

              <label className="flex items-center justify-between pt-1">
                <span className="text-slate-200">効果音（SE）</span>
                <input
                  type="checkbox"
                  checked={settings.sfxEnabled}
                  onChange={(e) =>
                    setSettings((p) => ({...p, sfxEnabled: e.target.checked}))
                  }
                  className="w-4 h-4 accent-cyan-400 cursor-pointer"
                />
              </label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.sfxVolume}
                onChange={(e) =>
                  setSettings((p) => ({...p, sfxVolume: Number(e.target.value)}))
                }
                className="w-full accent-cyan-400"
              />

              <label className="flex items-center justify-between pt-1 border-t border-slate-800">
                <span className="text-slate-200">画面シェイク</span>
                <input
                  type="checkbox"
                  checked={settings.screenShake}
                  onChange={(e) =>
                    setSettings((p) => ({...p, screenShake: e.target.checked}))
                  }
                  className="w-4 h-4 accent-cyan-400 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between">
                <span className="text-slate-200">自機弾を半透明表示</span>
                <input
                  type="checkbox"
                  checked={settings.transparentBullets}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      transparentBullets: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 accent-cyan-400 cursor-pointer"
                />
              </label>
            </div>

            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="w-full py-2 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-sm cursor-pointer"
            >
              閉じる
            </button>
          </div>
        </div>
      )}

      {/* === HIGH SCORES MODAL === */}
      {highScoresOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-xl p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">ランキング</h2>
              <button
                type="button"
                onClick={() => setHighScoresOpen(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
                aria-label="閉じる"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 bg-slate-950 p-1 rounded-lg">
              {COURSE_ORDER.map((cId) => (
                <button
                  key={cId}
                  type="button"
                  onClick={() => setRankingTab(cId)}
                  className={`py-1.5 px-2 text-xs font-mono rounded-md cursor-pointer truncate ${
                    rankingTab === cId
                      ? 'bg-slate-800 text-cyan-300 font-bold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {COURSES[cId].name.split(' ')[0]}
                </button>
              ))}
            </div>

            <div className="flex flex-col divide-y divide-slate-800 min-h-[160px]">
              {(courseScores[rankingTab] ?? []).length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  まだ記録がありません
                </div>
              ) : (
                courseScores[rankingTab].map((entry, idx) => (
                  <div
                    key={`${entry.timestamp}-${idx}`}
                    className="py-2.5 flex items-center justify-between text-xs font-mono tabular-nums"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-slate-500 w-4">{idx + 1}.</span>
                      <span
                        style={{
                          color: PATTERN_META[entry.patternId]?.accent ?? '#22D3EE',
                        }}
                      >
                        {PATTERN_META[entry.patternId]?.name ?? entry.patternId}
                      </span>
                      <span className="text-slate-400">
                        {entry.stageNumber}問
                        {entry.endlessLoop > 0 ? ` · L${entry.endlessLoop}` : ''}
                      </span>
                    </div>
                    <span className="text-white font-bold">
                      {entry.score.toLocaleString()}
                    </span>
                  </div>
                ))
              )}
            </div>

            <button
              type="button"
              onClick={() => setHighScoresOpen(false)}
              className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-sm cursor-pointer"
            >
              閉じる
            </button>
          </div>
        </div>
      )}

      {/* === TERMS / PARTS COLLECTION MODAL === */}
      {collectionOpen && (
        <PartsCollectionView
          solvedTermCounts={progress.solvedTermCounts}
          onClose={() => setCollectionOpen(false)}
        />
      )}
    </div>
  );
};
