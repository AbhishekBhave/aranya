import type { FocusBlock } from '../types/aranya';

export const RESET_BREAK_SECONDS = 10 * 60;
const STORAGE_PREFIX = 'aranya_active_focus_v1:';

export interface FocusTimerSession {
  block: FocusBlock | null;
  phase: 'setup' | 'running' | 'reset';
  title: string;
  durationMins: number;
  linkedTaskId: string;
  linkedGoalId: string;
  linkedCourseId: string;
  isPaused: boolean;
  /** Epoch timestamp (ms) when the running block reaches 0 while unpaused */
  endTimeMs: number | null;
  /** Remaining duration (ms) captured when paused or prior to start */
  remainingMs: number;
  /** Epoch timestamp (ms) when the restorative reset break reaches 0 */
  resetEndTimeMs: number | null;
  /** Guard ensuring completion persistence only fires once per block */
  completedLogged: boolean;
}

export function createInitialFocusSession(
  activeBlock: FocusBlock | null,
  nowMs = Date.now()
): FocusTimerSession {
  if (activeBlock) {
    const durationMs = activeBlock.durationMins * 60 * 1000;
    return {
      block: activeBlock,
      phase: 'running',
      title: activeBlock.title,
      durationMins: activeBlock.durationMins,
      linkedTaskId: activeBlock.linkedTaskId || '',
      linkedGoalId: activeBlock.linkedGoalId || '',
      linkedCourseId: activeBlock.linkedCourseId || '',
      isPaused: false,
      endTimeMs: nowMs + durationMs,
      remainingMs: durationMs,
      resetEndTimeMs: null,
      completedLogged: false,
    };
  }

  return {
    block: null,
    phase: 'setup',
    title: '',
    durationMins: 90,
    linkedTaskId: '',
    linkedGoalId: '',
    linkedCourseId: '',
    isPaused: false,
    endTimeMs: null,
    remainingMs: 90 * 60 * 1000,
    resetEndTimeMs: null,
    completedLogged: false,
  };
}

export function computeRemainingSeconds(
  endTimeMs: number | null,
  fallbackRemainingMs: number,
  nowMs = Date.now()
): number {
  const rawMs = endTimeMs !== null ? endTimeMs - nowMs : fallbackRemainingMs;
  if (rawMs <= 0) return 0;
  return Math.ceil(rawMs / 1000);
}

export function computeElapsedMinutes(durationMins: number, secondsLeft: number): number {
  const totalSec = Math.max(60, durationMins * 60);
  const clampedLeft = Math.max(0, Math.min(totalSec, secondsLeft));
  if (clampedLeft === 0) return durationMins;
  const elapsedSec = totalSec - clampedLeft;
  return Math.max(1, Math.min(durationMins, Math.round(elapsedSec / 60) || 1));
}

export function pauseFocusSession(
  session: FocusTimerSession,
  nowMs = Date.now()
): FocusTimerSession {
  if (session.phase !== 'running' || session.isPaused) return session;
  const remainingMs =
    session.endTimeMs !== null
      ? Math.max(0, session.endTimeMs - nowMs)
      : Math.max(0, session.remainingMs);
  return {
    ...session,
    isPaused: true,
    endTimeMs: null,
    remainingMs,
  };
}

export function resumeFocusSession(
  session: FocusTimerSession,
  nowMs = Date.now()
): FocusTimerSession {
  if (session.phase !== 'running' || !session.isPaused) return session;
  const remainingMs = Math.max(1000, session.remainingMs);
  return {
    ...session,
    isPaused: false,
    endTimeMs: nowMs + remainingMs,
    remainingMs,
  };
}

export function resetFocusSessionClock(
  session: FocusTimerSession,
  nowMs = Date.now()
): FocusTimerSession {
  const durationMins = session.block?.durationMins || session.durationMins || 90;
  const durationMs = durationMins * 60 * 1000;
  return {
    ...session,
    remainingMs: durationMs,
    endTimeMs: session.isPaused ? null : nowMs + durationMs,
    completedLogged: false,
  };
}

export function transitionFocusSessionToReset(
  session: FocusTimerSession,
  nowMs = Date.now(),
  resetSeconds = RESET_BREAK_SECONDS
): FocusTimerSession {
  return {
    ...session,
    phase: 'reset',
    isPaused: false,
    endTimeMs: null,
    remainingMs: 0,
    resetEndTimeMs: nowMs + resetSeconds * 1000,
    completedLogged: true,
  };
}

export function formatFocusTimer(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatFocusTabTitle(params: {
  phase: 'setup' | 'running' | 'reset';
  isPaused: boolean;
  secondsLeft: number;
  resetSecondsLeft: number;
  title: string;
}): string {
  const cleanSubject = params.title.trim() || 'Ekagrata Focus';
  const shortSubject =
    cleanSubject.length > 36 ? `${cleanSubject.slice(0, 35)}…` : cleanSubject;

  if (params.phase === 'running') {
    const prefix = params.isPaused ? '⏸ ' : '';
    return `${prefix}${formatFocusTimer(params.secondsLeft)} · ${shortSubject} — Aranya`;
  }
  if (params.phase === 'reset') {
    return `Reset ${formatFocusTimer(params.resetSecondsLeft)} · Aranya`;
  }
  return 'Aranya';
}

export function savePersistedFocusSession(
  uid: string | undefined,
  session: FocusTimerSession | null
): void {
  if (!uid || typeof window === 'undefined') return;
  const key = `${STORAGE_PREFIX}${uid}`;
  try {
    if (!session || session.phase === 'setup') {
      window.localStorage.removeItem(key);
      return;
    }
    window.localStorage.setItem(key, JSON.stringify(session));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export function loadPersistedFocusSession(uid: string | undefined): FocusTimerSession | null {
  if (!uid || typeof window === 'undefined') return null;
  const key = `${STORAGE_PREFIX}${uid}`;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FocusTimerSession>;
    if (parsed.phase !== 'running' && parsed.phase !== 'reset') {
      return null;
    }
    if (typeof parsed.durationMins !== 'number' || parsed.durationMins <= 0) {
      return null;
    }
    return {
      block: parsed.block ?? null,
      phase: parsed.phase,
      title: typeof parsed.title === 'string' ? parsed.title : parsed.block?.title || 'Ekagrata Focus',
      durationMins: parsed.durationMins,
      linkedTaskId: typeof parsed.linkedTaskId === 'string' ? parsed.linkedTaskId : '',
      linkedGoalId: typeof parsed.linkedGoalId === 'string' ? parsed.linkedGoalId : '',
      linkedCourseId: typeof parsed.linkedCourseId === 'string' ? parsed.linkedCourseId : '',
      isPaused: Boolean(parsed.isPaused),
      endTimeMs: typeof parsed.endTimeMs === 'number' ? parsed.endTimeMs : null,
      remainingMs: typeof parsed.remainingMs === 'number' ? parsed.remainingMs : 0,
      resetEndTimeMs: typeof parsed.resetEndTimeMs === 'number' ? parsed.resetEndTimeMs : null,
      completedLogged: Boolean(parsed.completedLogged),
    };
  } catch {
    return null;
  }
}

/**
 * Starts an unthrottled background ticker using an inline Web Worker (which continues
 * ticking at full cadence when the user works in other browser tabs) plus instant
 * visibilitychange/focus resynchronization hooks.
 */
export function startBackgroundTicker(onTick: () => void, intervalMs = 500): () => void {
  if (typeof window === 'undefined') return () => {};

  let worker: Worker | null = null;
  let blobUrl: string | null = null;
  let fallbackInterval: number | null = null;

  try {
    if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined') {
      const workerCode = `
        const id = setInterval(() => postMessage('tick'), ${Math.max(200, Math.floor(intervalMs))});
        onmessage = (e) => {
          if (e.data === 'stop') {
            clearInterval(id);
            close();
          }
        };
      `;
      const blob = new Blob([workerCode], { type: 'application/javascript' });
      blobUrl = URL.createObjectURL(blob);
      worker = new Worker(blobUrl);
      worker.onmessage = () => onTick();
      worker.onerror = () => {
        if (fallbackInterval === null) {
          fallbackInterval = window.setInterval(onTick, intervalMs);
        }
      };
    }
  } catch {
    worker = null;
  }

  // Keep a lightweight main-thread interval + visibility wakeup as belt-and-suspenders
  fallbackInterval = window.setInterval(onTick, intervalMs);

  const handleWake = () => onTick();
  window.addEventListener('focus', handleWake);
  document.addEventListener('visibilitychange', handleWake);

  return () => {
    if (worker) {
      try {
        worker.postMessage('stop');
        worker.terminate();
      } catch {
        // Ignore worker termination errors
      }
    }
    if (blobUrl) {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {
        // Ignore URL revocation errors
      }
    }
    if (fallbackInterval !== null) {
      window.clearInterval(fallbackInterval);
    }
    window.removeEventListener('focus', handleWake);
    document.removeEventListener('visibilitychange', handleWake);
  };
}

/**
 * Plays a gentle meditative singing-bowl chime via Web Audio API when a focus block finishes.
 */
export function playGentleCompletionChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, gainPeak: number, decaySec: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + decaySec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + decaySec + 0.05);
    };

    playTone(528, 0.14, 2.2);
    playTone(792, 0.06, 1.6);

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 2600);
  } catch {
    // Ignore audio context restrictions if user hasn't interacted recently
  }
}
