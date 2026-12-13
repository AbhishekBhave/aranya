import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeElapsedMinutes,
  computeRemainingSeconds,
  createInitialFocusSession,
  formatFocusTabTitle,
  formatFocusTimer,
  pauseFocusSession,
  resetFocusSessionClock,
  resumeFocusSession,
  transitionFocusSessionToReset,
} from './focusTimer.ts';
import type { FocusBlock } from '../types/aranya.ts';

const SAMPLE_BLOCK: FocusBlock = {
  id: 'block_123',
  ownerId: 'user_1',
  title: 'CSE 2331 Graph Algorithms',
  dateKey: '2026-12-12',
  startTime: '14:00',
  durationMins: 60,
  status: 'active',
  resetBreakCompleted: false,
};

describe('wall-clock focusTimer engine', () => {
  it('tracks accurate elapsed wall-clock time even when background tab skips ticks for 25 minutes', () => {
    const t0 = 1_700_000_000_000;
    const session = createInitialFocusSession(SAMPLE_BLOCK, t0);

    assert.equal(session.phase, 'running');
    assert.equal(computeRemainingSeconds(session.endTimeMs, session.remainingMs, t0), 3600);

    // Simulate switching away to another tab for 25 minutes + 17 seconds with zero intermediate ticks
    const tLater = t0 + (25 * 60 + 17) * 1000;
    const left = computeRemainingSeconds(session.endTimeMs, session.remainingMs, tLater);
    assert.equal(left, 3600 - (25 * 60 + 17));
  });

  it('clamps to 0 when deadline passes while tab is hidden and computes full durationMins', () => {
    const t0 = 1_700_000_000_000;
    const session = createInitialFocusSession(SAMPLE_BLOCK, t0);
    const tAfterEnd = t0 + 65 * 60 * 1000;

    const left = computeRemainingSeconds(session.endTimeMs, session.remainingMs, tAfterEnd);
    assert.equal(left, 0);
    assert.equal(computeElapsedMinutes(SAMPLE_BLOCK.durationMins, left), 60);
  });

  it('freezes remaining time across pause and shifts deadline accurately on resume', () => {
    const t0 = 1_700_000_000_000;
    const started = createInitialFocusSession(SAMPLE_BLOCK, t0);

    // Run 10 minutes, then pause
    const tPause = t0 + 10 * 60 * 1000;
    const paused = pauseFocusSession(started, tPause);
    assert.equal(paused.isPaused, true);
    assert.equal(paused.endTimeMs, null);
    assert.equal(computeRemainingSeconds(paused.endTimeMs, paused.remainingMs, tPause + 999_999), 50 * 60);

    // Resume 20 minutes later — still 50 minutes left
    const tResume = tPause + 20 * 60 * 1000;
    const resumed = resumeFocusSession(paused, tResume);
    assert.equal(resumed.isPaused, false);
    assert.equal(computeRemainingSeconds(resumed.endTimeMs, resumed.remainingMs, tResume), 50 * 60);
    assert.equal(
      computeRemainingSeconds(resumed.endTimeMs, resumed.remainingMs, tResume + 5 * 60 * 1000),
      45 * 60
    );
  });

  it('resets clock cleanly and transitions to 10-minute wall-clock reset break', () => {
    const t0 = 1_700_000_000_000;
    const started = createInitialFocusSession(SAMPLE_BLOCK, t0);
    const reset = resetFocusSessionClock(started, t0 + 120_000);
    assert.equal(computeRemainingSeconds(reset.endTimeMs, reset.remainingMs, t0 + 120_000), 3600);

    const breakSession = transitionFocusSessionToReset(reset, t0 + 300_000, 600);
    assert.equal(breakSession.phase, 'reset');
    assert.equal(breakSession.completedLogged, true);
    assert.equal(computeRemainingSeconds(breakSession.resetEndTimeMs, 0, t0 + 300_000 + 180_000), 420);
  });

  it('formats countdowns and browser tab titles cleanly for cross-tab visibility', () => {
    assert.equal(formatFocusTimer(90 * 60), '01:30:00');
    assert.equal(formatFocusTimer(25 * 60 + 4), '25:04');
    assert.equal(
      formatFocusTabTitle({
        phase: 'running',
        isPaused: false,
        secondsLeft: 25 * 60,
        resetSecondsLeft: 600,
        title: 'CSE 2331 Homework',
      }),
      '25:00 · CSE 2331 Homework — Aranya'
    );
    assert.equal(
      formatFocusTabTitle({
        phase: 'running',
        isPaused: true,
        secondsLeft: 25 * 60,
        resetSecondsLeft: 600,
        title: 'CSE 2331 Homework',
      }),
      '⏸ 25:00 · CSE 2331 Homework — Aranya'
    );
  });
});
