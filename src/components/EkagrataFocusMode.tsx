import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Maximize2,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import type { CourseItem, FocusBlock, GoalItem, TaskItem } from '../types/aranya';
import { LotusDivider } from './SacredMotifs';
import {
  computeElapsedMinutes,
  computeRemainingSeconds,
  createInitialFocusSession,
  formatFocusTabTitle,
  formatFocusTimer,
  pauseFocusSession,
  playGentleCompletionChime,
  RESET_BREAK_SECONDS,
  resetFocusSessionClock,
  resumeFocusSession,
  savePersistedFocusSession,
  startBackgroundTicker,
  transitionFocusSessionToReset,
  type FocusTimerSession,
} from '../lib/focusTimer';
import {
  openFloatingFocusPopup,
  type FocusPopupController,
  type FocusPopupSnapshot,
} from '../lib/focusPopup';

interface EkagrataFocusModeProps {
  userId?: string;
  activeBlock: FocusBlock | null;
  initialPersistedSession?: FocusTimerSession | null;
  minimized?: boolean;
  tasks: TaskItem[];
  goals: GoalItem[];
  courses: CourseItem[];
  showDevanagari: boolean;
  onStartAdHocBlock: (params: {
    title: string;
    durationMins: number;
    linkedTaskId?: string;
    linkedGoalId?: string;
    linkedCourseId?: string;
  }) => Promise<FocusBlock>;
  onCompleteBlock: (block: FocusBlock, elapsedMins: number) => Promise<void>;
  onAcknowledgeResetBreak: (blockId: string) => Promise<void>;
  onMinimize?: () => void;
  onExpand?: () => void;
  onClose: () => void;
  onNotify?: (message: string, tone?: 'default' | 'success' | 'error') => void;
}

const RESET_PROMPTS = [
  'Step outside for 5 minutes without your phone and look at a distant horizon.',
  'Brew a cup of chai or water slowly; let your attention settle without scrolling.',
  'Walk around the room, open your shoulders, and take six unhurried breaths.',
  'Stretch your neck, wrists, and spine before returning to the next block.',
];

export function EkagrataFocusMode({
  userId,
  activeBlock,
  initialPersistedSession,
  minimized = false,
  tasks,
  goals,
  courses,
  showDevanagari,
  onStartAdHocBlock,
  onCompleteBlock,
  onAcknowledgeResetBreak,
  onMinimize,
  onExpand,
  onClose,
  onNotify,
}: EkagrataFocusModeProps) {
  const [session, setSession] = useState<FocusTimerSession>(() => {
    if (
      initialPersistedSession &&
      (!activeBlock || initialPersistedSession.block?.id === activeBlock.id)
    ) {
      return initialPersistedSession;
    }
    return createInitialFocusSession(activeBlock);
  });

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [starting, setStarting] = useState(false);
  const [autoOpenPopup, setAutoOpenPopup] = useState(false);
  const [popupActive, setPopupActive] = useState(false);
  const [popupError, setPopupError] = useState<string | null>(null);
  const [resetPromptIdx] = useState(() => Math.floor(Math.random() * RESET_PROMPTS.length));

  const sessionRef = useRef<FocusTimerSession>(session);
  sessionRef.current = session;

  const onCompleteBlockRef = useRef(onCompleteBlock);
  onCompleteBlockRef.current = onCompleteBlock;

  const onAcknowledgeResetRef = useRef(onAcknowledgeResetBreak);
  onAcknowledgeResetRef.current = onAcknowledgeResetBreak;

  const completionGuardRef = useRef<string | null>(
    session.completedLogged ? session.block?.id || '__completed__' : null
  );
  const popupControllerRef = useRef<FocusPopupController | null>(null);

  // Switch to a newly launched block if the user triggers a different block while minimized
  useEffect(() => {
    if (activeBlock && activeBlock.id !== sessionRef.current.block?.id) {
      completionGuardRef.current = null;
      const next = createInitialFocusSession(activeBlock, Date.now());
      setSession(next);
      setNowMs(Date.now());
    }
  }, [activeBlock]);

  // Persist active focus session to localStorage so accidental refreshes preserve exact wall-clock state
  useEffect(() => {
    savePersistedFocusSession(userId, session);
  }, [userId, session]);

  const secondsLeft = useMemo(() => {
    if (session.phase !== 'running') return 0;
    return computeRemainingSeconds(session.endTimeMs, session.remainingMs, nowMs);
  }, [session.phase, session.endTimeMs, session.remainingMs, nowMs]);

  const resetSecondsLeft = useMemo(() => {
    if (session.phase !== 'reset') return RESET_BREAK_SECONDS;
    return computeRemainingSeconds(session.resetEndTimeMs, 0, nowMs);
  }, [session.phase, session.resetEndTimeMs, nowMs]);

  const linkedGoal = useMemo(
    () => goals.find((g) => g.id === (session.block?.linkedGoalId || session.linkedGoalId)),
    [goals, session.block?.linkedGoalId, session.linkedGoalId]
  );

  const linkedCourse = useMemo(
    () => courses.find((c) => c.id === (session.block?.linkedCourseId || session.linkedCourseId)),
    [courses, session.block?.linkedCourseId, session.linkedCourseId]
  );

  const contextSubtitle = useMemo(() => {
    const parts: string[] = [];
    if (linkedCourse) {
      parts.push(
        linkedCourse.code ? `${linkedCourse.code} · ${linkedCourse.title}` : linkedCourse.title
      );
    }
    if (linkedGoal) {
      parts.push(linkedGoal.title);
    }
    return parts.join(' · ');
  }, [linkedCourse, linkedGoal]);

  const buildPopupSnapshot = useCallback(
    (s: FocusTimerSession, currentMs: number): FocusPopupSnapshot => {
      const totalSeconds = Math.max(60, (s.block?.durationMins || s.durationMins || 90) * 60);
      const runLeft =
        s.phase === 'running' ? computeRemainingSeconds(s.endTimeMs, s.remainingMs, currentMs) : 0;
      const rstLeft =
        s.phase === 'reset'
          ? computeRemainingSeconds(s.resetEndTimeMs, 0, currentMs)
          : RESET_BREAK_SECONDS;
      return {
        phase: s.phase,
        title: s.block?.title || s.title || 'Undivided Deep Work',
        subtitle: contextSubtitle || undefined,
        isPaused: s.isPaused,
        secondsLeft: runLeft,
        totalSeconds,
        resetSecondsLeft: rstLeft,
      };
    },
    [contextSubtitle]
  );

  // Sync floating popup + document.title synchronously on every state change or background tick
  const syncExternalSurfaces = useCallback(
    (s: FocusTimerSession, currentMs: number) => {
      const snap = buildPopupSnapshot(s, currentMs);
      if (typeof document !== 'undefined') {
        document.title = formatFocusTabTitle({
          phase: s.phase,
          isPaused: s.isPaused,
          secondsLeft: snap.secondsLeft,
          resetSecondsLeft: snap.resetSecondsLeft,
          title: snap.title,
        });
      }
      popupControllerRef.current?.update(snap);
    },
    [buildPopupSnapshot]
  );

  useEffect(() => {
    syncExternalSurfaces(session, nowMs);
  }, [session, nowMs, syncExternalSurfaces]);

  // Restore document.title & close floating popup on unmount
  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined') {
        document.title = 'Aranya';
      }
      if (popupControllerRef.current) {
        popupControllerRef.current.close();
        popupControllerRef.current = null;
      }
    };
  }, []);

  // Unthrottled Web Worker background ticker — keeps timer, tab title, and PiP popup accurate off-tab
  useEffect(() => {
    if (session.phase !== 'running' && session.phase !== 'reset') return;
    if (session.phase === 'running' && session.isPaused) return;

    const handleTick = () => {
      const tickMs = Date.now();
      setNowMs(tickMs);

      const cur = sessionRef.current;
      if (cur.phase === 'running' && !cur.isPaused) {
        const left = computeRemainingSeconds(cur.endTimeMs, cur.remainingMs, tickMs);
        if (left <= 0) {
          const guardKey = cur.block?.id || '__adhoc__';
          const alreadyCompleted = cur.completedLogged || completionGuardRef.current === guardKey;
          completionGuardRef.current = guardKey;

          const nextSession = transitionFocusSessionToReset(cur, tickMs, RESET_BREAK_SECONDS);
          sessionRef.current = nextSession;
          setSession(nextSession);
          syncExternalSurfaces(nextSession, tickMs);

          if (!alreadyCompleted) {
            playGentleCompletionChime();
            if (cur.block) {
              void onCompleteBlockRef.current(cur.block, cur.block.durationMins);
            }
          }
          return;
        }
      }

      syncExternalSurfaces(cur, tickMs);
    };

    // Immediate sync on start / resume / tab wakeup
    handleTick();
    return startBackgroundTicker(handleTick, 500);
  }, [session.phase, session.isPaused, syncExternalSurfaces]);

  const handleTogglePause = useCallback(() => {
    const tickMs = Date.now();
    setNowMs(tickMs);
    setSession((prev) => {
      const next = prev.isPaused
        ? resumeFocusSession(prev, tickMs)
        : pauseFocusSession(prev, tickMs);
      sessionRef.current = next;
      syncExternalSurfaces(next, tickMs);
      return next;
    });
  }, [syncExternalSurfaces]);

  const handleResetClock = useCallback(() => {
    const tickMs = Date.now();
    completionGuardRef.current = null;
    setNowMs(tickMs);
    setSession((prev) => {
      const next = resetFocusSessionClock(prev, tickMs);
      sessionRef.current = next;
      syncExternalSurfaces(next, tickMs);
      return next;
    });
  }, [syncExternalSurfaces]);

  const handleCloseAll = useCallback(() => {
    savePersistedFocusSession(userId, null);
    if (popupControllerRef.current) {
      popupControllerRef.current.close();
      popupControllerRef.current = null;
    }
    setPopupActive(false);
    if (typeof document !== 'undefined') {
      document.title = 'Aranya';
    }
    onClose();
  }, [userId, onClose]);

  const handleFinishNow = useCallback(async () => {
    const cur = sessionRef.current;
    if (!cur.block) {
      handleCloseAll();
      return;
    }
    const tickMs = Date.now();
    const curLeft = computeRemainingSeconds(cur.endTimeMs, cur.remainingMs, tickMs);
    const elapsedMins = computeElapsedMinutes(cur.block.durationMins, curLeft);

    const guardKey = cur.block.id;
    const alreadyCompleted = cur.completedLogged || completionGuardRef.current === guardKey;
    completionGuardRef.current = guardKey;

    const nextSession = transitionFocusSessionToReset(cur, tickMs, RESET_BREAK_SECONDS);
    sessionRef.current = nextSession;
    setNowMs(tickMs);
    setSession(nextSession);
    syncExternalSurfaces(nextSession, tickMs);

    if (!alreadyCompleted) {
      await onCompleteBlockRef.current(cur.block, elapsedMins);
    }
  }, [handleCloseAll, syncExternalSurfaces]);

  const handleFinishReset = useCallback(async () => {
    const cur = sessionRef.current;
    if (cur.block) {
      await onAcknowledgeResetRef.current(cur.block.id);
    }
    handleCloseAll();
  }, [handleCloseAll]);

  const popupCallbacksRef = useRef({
    onTogglePause: handleTogglePause,
    onPrimaryAction: () => {
      if (sessionRef.current.phase === 'reset') {
        void handleFinishReset();
      } else {
        void handleFinishNow();
      }
    },
    onExpand,
  });
  popupCallbacksRef.current = {
    onTogglePause: handleTogglePause,
    onPrimaryAction: () => {
      if (sessionRef.current.phase === 'reset') {
        void handleFinishReset();
      } else {
        void handleFinishNow();
      }
    },
    onExpand,
  };

  const handleToggleFloatingPopup = useCallback(
    async (overrideSnapshot?: FocusPopupSnapshot) => {
      setPopupError(null);
      if (popupControllerRef.current) {
        popupControllerRef.current.close();
        popupControllerRef.current = null;
        setPopupActive(false);
        return;
      }

      try {
        const initialSnap =
          overrideSnapshot || buildPopupSnapshot(sessionRef.current, Date.now());
        const controller = await openFloatingFocusPopup(initialSnap, {
          onTogglePause: () => popupCallbacksRef.current.onTogglePause(),
          onCompleteNow: () => popupCallbacksRef.current.onPrimaryAction(),
          onFocusMainTab: () => popupCallbacksRef.current.onExpand?.(),
          onClosed: () => {
            popupControllerRef.current = null;
            setPopupActive(false);
          },
        });
        popupControllerRef.current = controller;
        setPopupActive(true);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not open floating timer window.';
        setPopupError(msg);
        onNotify?.(msg, 'error');
      }
    },
    [buildPopupSnapshot, onNotify]
  );

  const handleLaunch = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosenTask = tasks.find((t) => t.id === session.linkedTaskId);
    const finalTitle = session.title.trim() || chosenTask?.title || 'Undivided Deep Work';
    const totalSeconds = session.durationMins * 60;

    // Open floating PiP window synchronously within user click activation before awaiting Firestore
    if (autoOpenPopup && !popupControllerRef.current) {
      void handleToggleFloatingPopup({
        phase: 'running',
        title: finalTitle,
        subtitle: contextSubtitle || undefined,
        isPaused: false,
        secondsLeft: totalSeconds,
        totalSeconds,
        resetSecondsLeft: RESET_BREAK_SECONDS,
      });
    }

    setStarting(true);
    try {
      const created = await onStartAdHocBlock({
        title: finalTitle,
        durationMins: session.durationMins,
        linkedTaskId: session.linkedTaskId || undefined,
        linkedGoalId: session.linkedGoalId || chosenTask?.goalId || undefined,
        linkedCourseId: session.linkedCourseId || chosenTask?.courseId || undefined,
      });
      completionGuardRef.current = null;
      const startMs = Date.now();
      const next = createInitialFocusSession(created, startMs);
      sessionRef.current = next;
      setNowMs(startMs);
      setSession(next);
      syncExternalSurfaces(next, startMs);
    } finally {
      setStarting(false);
    }
  };

  // --- Minimized In-App Floating Pill (keeps timer & cross-tab popup running while using Notes/Notebook) ---
  if (minimized && (session.phase === 'running' || session.phase === 'reset')) {
    const isReset = session.phase === 'reset';
    return (
      <div
        role="region"
        aria-label="Active Ekagrata Focus Timer"
        className="fixed bottom-5 right-5 z-40 bg-[#FFFDF9] border border-[#2D4A3E]/35 shadow-[0_10px_30px_rgba(30,34,31,0.12)] rounded-2xl px-4 py-3 flex items-center gap-3 max-w-[92vw]"
      >
        <button
          type="button"
          onClick={onExpand}
          title="Expand full-screen Ekagrata Focus"
          className="flex items-center gap-2.5 text-left min-w-0"
        >
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              isReset
                ? 'bg-[#2E6F40]'
                : session.isPaused
                  ? 'bg-[#C5BDB0]'
                  : 'bg-[#A84B2F] animate-bindu-breathe'
            }`}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="tabular-nums-mono text-sm font-semibold text-[#1E221F]">
                {formatFocusTimer(isReset ? resetSecondsLeft : secondsLeft)}
              </span>
              <span className="text-[11px] font-medium text-[#A84B2F]">
                {isReset ? 'Reset Break' : session.isPaused ? 'Paused' : 'Focusing'}
              </span>
            </div>
            <p className="text-xs text-[#5E635C] truncate max-w-[180px]">
              {session.block?.title || session.title || 'Ekagrata Focus'}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1 pl-2 border-l border-[#EFEAE0] shrink-0">
          {!isReset && (
            <button
              type="button"
              onClick={handleTogglePause}
              title={session.isPaused ? 'Resume timer' : 'Pause timer'}
              className="p-1.5 text-[#1E221F] hover:bg-[#EFEAE0] rounded-lg transition-colors"
            >
              {session.isPaused ? (
                <Play className="w-3.5 h-3.5" />
              ) : (
                <Pause className="w-3.5 h-3.5" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleToggleFloatingPopup()}
            title={
              popupActive
                ? 'Close floating cross-tab timer'
                : 'Pop out floating timer visible across all browser tabs'
            }
            className={`p-1.5 rounded-lg transition-colors ${
              popupActive
                ? 'bg-[#E5EFE9] text-[#2D4A3E]'
                : 'text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0]'
            }`}
          >
            <PictureInPicture2 className="w-3.5 h-3.5" />
          </button>
          {onExpand && (
            <button
              type="button"
              onClick={onExpand}
              title="Expand full-screen Focus Mode"
              className="p-1.5 text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0] rounded-lg transition-colors"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#F7F4EC] text-[#1E221F] flex flex-col justify-between p-6 md:p-12 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Ekagrata Deep Work Focus Mode"
    >
      {/* Top quiet header */}
      <div className="flex flex-wrap items-center justify-between gap-3 max-w-4xl w-full mx-auto">
        <div className="flex items-center gap-3 text-sm text-[#5E635C]">
          <span className="font-medium text-[#1E221F]">Ekagrata Focus</span>
          {showDevanagari && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-devanagari text-xs text-[#5E635C]">एकाग्रता</span>
            </>
          )}
          {session.phase !== 'setup' && (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] bg-[#E5EFE9] text-[#2D4A3E] font-medium">
              Active across tabs
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {session.phase !== 'setup' && (
            <>
              <button
                type="button"
                onClick={() => void handleToggleFloatingPopup()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  popupActive
                    ? 'bg-[#E5EFE9] border-[#2D4A3E] text-[#2D4A3E]'
                    : 'bg-[#FFFDF9] border-[#E2DBD0] text-[#1E221F] hover:bg-[#EFEAE0]'
                }`}
              >
                <PictureInPicture2 className="w-3.5 h-3.5" />
                {popupActive ? 'Floating Timer On' : 'Pop-out Timer'}
              </button>

              {onMinimize && (
                <button
                  type="button"
                  onClick={onMinimize}
                  title="Keep timer running while browsing Notes or Notebooks"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#5E635C] hover:text-[#1E221F] bg-[#FFFDF9] border border-[#E2DBD0] hover:bg-[#EFEAE0] rounded-lg transition-colors whitespace-nowrap"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  Minimize
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={handleCloseAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0] rounded-lg transition-colors whitespace-nowrap"
          >
            <X className="w-4 h-4" />
            {session.phase === 'setup' ? 'Exit Focus' : 'End Session'}
          </button>
        </div>
      </div>

      {/* Center Canvas */}
      <div className="flex-1 flex items-center justify-center py-10">
        {session.phase === 'setup' && (
          <form
            onSubmit={handleLaunch}
            className="w-full max-w-xl bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-8 space-y-6"
          >
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-[#A84B2F]">Single-Pointed Work Block</p>
              <h2 className="font-editorial text-2xl font-medium">
                Set one clear intention for this block
              </h2>
              <p className="text-sm text-[#5E635C]">
                Runs accurately in the background across browser tabs, with an optional floating mini-window.
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                  Focus Subject
                </label>
                <input
                  type="text"
                  value={session.title}
                  onChange={(e) =>
                    setSession((prev) => ({ ...prev, title: e.target.value }))
                  }
                  placeholder="e.g., Implement distributed Raft log replication lab"
                  maxLength={200}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                  Block Length
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {[25, 60, 90, 120].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() =>
                        setSession((prev) => ({
                          ...prev,
                          durationMins: mins,
                          remainingMs: mins * 60 * 1000,
                        }))
                      }
                      className={`py-2.5 px-3 rounded-lg text-sm tabular-nums-mono border transition-colors whitespace-nowrap ${
                        session.durationMins === mins
                          ? 'bg-[#2D4A3E] text-[#FFFDF9] border-[#2D4A3E]'
                          : 'bg-[#FFFDF9] text-[#1E221F] border-[#E2DBD0] hover:bg-[#EFEAE0]'
                      }`}
                    >
                      {mins} min
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                    Link Task (optional)
                  </label>
                  <select
                    value={session.linkedTaskId}
                    onChange={(e) => {
                      const nextTaskId = e.target.value;
                      const t = tasks.find((x) => x.id === nextTaskId);
                      setSession((prev) => ({
                        ...prev,
                        linkedTaskId: nextTaskId,
                        title: t && !prev.title.trim() ? t.title : prev.title,
                      }));
                    }}
                    className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                  >
                    <option value="">None</option>
                    {tasks
                      .filter((t) => t.status === 'todo')
                      .slice(0, 20)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                    Link Goal or Course (optional)
                  </label>
                  <select
                    value={
                      session.linkedGoalId
                        ? `goal:${session.linkedGoalId}`
                        : session.linkedCourseId
                          ? `course:${session.linkedCourseId}`
                          : ''
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val.startsWith('goal:')) {
                        setSession((prev) => ({
                          ...prev,
                          linkedGoalId: val.slice(5),
                          linkedCourseId: '',
                        }));
                      } else if (val.startsWith('course:')) {
                        setSession((prev) => ({
                          ...prev,
                          linkedCourseId: val.slice(7),
                          linkedGoalId: '',
                        }));
                      } else {
                        setSession((prev) => ({
                          ...prev,
                          linkedGoalId: '',
                          linkedCourseId: '',
                        }));
                      }
                    }}
                    className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                  >
                    <option value="">None</option>
                    {goals.length > 0 && (
                      <optgroup label="Quarterly & Yearly Goals">
                        {goals
                          .filter((g) => g.status === 'active')
                          .map((g) => (
                            <option key={g.id} value={`goal:${g.id}`}>
                              {g.title}
                            </option>
                          ))}
                      </optgroup>
                    )}
                    {courses.length > 0 && (
                      <optgroup label="Courses & Skills">
                        {courses.map((c) => (
                          <option key={c.id} value={`course:${c.id}`}>
                            {c.code ? `${c.code} · ${c.title}` : c.title}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2.5 pt-1 text-xs text-[#1E221F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoOpenPopup}
                  onChange={(e) => setAutoOpenPopup(e.target.checked)}
                  className="w-4 h-4 accent-[#2D4A3E] rounded"
                />
                <span>
                  Open floating pop-up timer automatically (stays visible on top of other tabs &amp; apps)
                </span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={handleCloseAll}
                className="px-4 py-2 text-sm font-medium text-[#5E635C] hover:text-[#1E221F] rounded-lg transition-colors whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={starting}
                className="px-5 py-2.5 text-sm font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
              >
                {starting ? 'Entering Focus...' : 'Begin Block'}
              </button>
            </div>
          </form>
        )}

        {session.phase === 'running' && (
          <div className="w-full max-w-2xl text-center space-y-10">
            {/* Minimalist Sacred Bindu */}
            <div className="flex justify-center">
              <div className="relative w-28 h-28 flex items-center justify-center">
                <svg
                  className="w-28 h-28 text-[#A84B2F]/35"
                  viewBox="0 0 120 120"
                  fill="none"
                  aria-hidden="true"
                >
                  <circle cx="60" cy="60" r="54" stroke="currentColor" strokeWidth="1" />
                  <circle
                    cx="60"
                    cy="60"
                    r="36"
                    stroke="currentColor"
                    strokeWidth="1"
                    strokeDasharray="3 5"
                  />
                </svg>
                <div
                  className={`absolute w-5 h-5 rounded-full bg-[#A84B2F] ${
                    !session.isPaused ? 'animate-bindu-breathe' : 'opacity-60'
                  }`}
                />
              </div>
            </div>

            <div className="space-y-3">
              <div className="tabular-nums-mono text-6xl md:text-7xl font-medium tracking-tight text-[#1E221F]">
                {formatFocusTimer(secondsLeft)}
              </div>
              <h1 className="font-editorial text-2xl md:text-3xl font-medium text-[#1E221F] max-w-xl mx-auto">
                {session.block?.title || session.title}
              </h1>
              {contextSubtitle && (
                <p className="text-xs text-[#5E635C]">{contextSubtitle}</p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleTogglePause}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-[#1E221F] bg-[#FFFDF9] border border-[#E2DBD0] hover:bg-[#EFEAE0] rounded-lg transition-colors whitespace-nowrap"
              >
                {session.isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                {session.isPaused ? 'Resume' : 'Pause'}
              </button>

              <button
                type="button"
                onClick={() => void handleToggleFloatingPopup()}
                className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  popupActive
                    ? 'bg-[#E5EFE9] border-[#2D4A3E] text-[#2D4A3E]'
                    : 'bg-[#FFFDF9] border-[#E2DBD0] text-[#1E221F] hover:bg-[#EFEAE0]'
                }`}
              >
                <PictureInPicture2 className="w-4 h-4" />
                {popupActive ? 'Close Floating Timer' : 'Pop-out Floating Timer'}
              </button>

              <button
                type="button"
                onClick={handleResetClock}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0] rounded-lg transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" />
                Reset
              </button>

              <button
                type="button"
                onClick={() => void handleFinishNow()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors whitespace-nowrap"
              >
                <Check className="w-4 h-4" />
                Complete Block
              </button>
            </div>

            {popupError && (
              <p className="text-xs text-[#B03A3A] max-w-md mx-auto">{popupError}</p>
            )}
          </div>
        )}

        {session.phase === 'reset' && (
          <div className="w-full max-w-lg bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-8 text-center space-y-6">
            <p className="text-xs font-medium text-[#2E6F40]">Block Logged · Nishkama Karma</p>
            <h2 className="font-editorial text-3xl font-medium">
              Step away for a restorative reset
            </h2>
            <p className="text-sm text-[#5E635C] leading-relaxed">
              {RESET_PROMPTS[resetPromptIdx]}
            </p>
            <LotusDivider />
            <div className="tabular-nums-mono text-3xl font-medium text-[#A84B2F]">
              {formatFocusTimer(resetSecondsLeft)}
            </div>
            <p className="text-xs text-[#5E635C]">
              Avoid social feeds or inbox scrolling during your reset break so attention stays unfragmented.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => void handleFinishReset()}
                className="px-6 py-2.5 text-sm font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors whitespace-nowrap"
              >
                Return to Workspace
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Quiet bottom reminder */}
      <div className="text-center text-xs text-[#5E635C]">
        Anchor in the quality of this single hour · Timer runs continuously across tabs &amp; windows.
      </div>
    </div>
  );
}
