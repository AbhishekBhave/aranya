import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { TaskItem } from '../types/aranya';
import {
  getMsUntilNextLocalMidnight,
  getTaskBoardDayKey,
  getTaskOverdueDays,
  isTaskOverdue,
  planDailyTaskRollover,
} from './taskRollover.ts';

function makeTask(overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    id: 'task_1',
    ownerId: 'user_1',
    title: 'Accounting Prep',
    status: 'todo',
    horizon: 'today',
    pillar: 'Vidya',
    focusMinutesLogged: 0,
    ...overrides,
  };
}

describe('planDailyTaskRollover', () => {
  it('deletes completed tasks due on Dec 6 when midnight rolls to Dec 7', () => {
    const tasks = [
      makeTask({
        id: 'task_done_dec6',
        title: 'Accounting Prep',
        status: 'done',
        dueDate: '2026-12-06',
        scheduledDay: '2026-12-06',
      }),
      makeTask({
        id: 'task_done_dec7',
        title: 'Finished Today',
        status: 'done',
        dueDate: '2026-12-07',
        scheduledDay: '2026-12-07',
      }),
    ];

    const plan = planDailyTaskRollover(tasks, '2026-12-07');
    assert.deepEqual(plan.toDelete, [{ taskId: 'task_done_dec6', title: 'Accounting Prep' }]);
    assert.deepEqual(plan.toRollOver, []);
  });

  it('keeps an overdue task rolled to Dec 7 visible if marked done on Dec 7, and removes it on Dec 8', () => {
    const task = makeTask({
      id: 'task_late_done',
      title: 'Late Essay',
      status: 'done',
      dueDate: '2026-12-06',
      scheduledDay: '2026-12-07',
    });

    const onDec7 = planDailyTaskRollover([task], '2026-12-07');
    assert.deepEqual(onDec7.toDelete, []);

    const onDec8 = planDailyTaskRollover([task], '2026-12-08');
    assert.deepEqual(onDec8.toDelete, [{ taskId: 'task_late_done', title: 'Late Essay' }]);
  });

  it('keeps a future task finished early until 12 AM the day after its due date', () => {
    const task = makeTask({
      id: 'task_early',
      title: 'Future Quiz',
      status: 'done',
      dueDate: '2026-12-08',
      scheduledDay: '2026-12-08',
    });

    assert.deepEqual(planDailyTaskRollover([task], '2026-12-07').toDelete, []);
    assert.deepEqual(planDailyTaskRollover([task], '2026-12-08').toDelete, []);
    assert.deepEqual(planDailyTaskRollover([task], '2026-12-09').toDelete, [
      { taskId: 'task_early', title: 'Future Quiz' },
    ]);
  });

  it('moves overdue incomplete tasks to today while preserving original dueDate', () => {
    const overdue = makeTask({
      id: 'task_overdue',
      title: 'Problem Set 4',
      status: 'todo',
      horizon: 'week',
      dueDate: '2026-12-06',
      scheduledDay: '2026-12-06',
    });

    const plan = planDailyTaskRollover([overdue], '2026-12-07');
    assert.deepEqual(plan.toDelete, []);
    assert.deepEqual(plan.toRollOver, [
      {
        taskId: 'task_overdue',
        title: 'Problem Set 4',
        horizon: 'today',
        scheduledDay: '2026-12-07',
        dueDate: '2026-12-06',
      },
    ]);

    // Idempotent once already rolled over to Dec 7
    const rolledOverTask: TaskItem = {
      ...overdue,
      horizon: 'today',
      scheduledDay: '2026-12-07',
    };
    const secondPass = planDailyTaskRollover([rolledOverTask], '2026-12-07');
    assert.deepEqual(secondPass.toRollOver, []);
    assert.equal(isTaskOverdue(rolledOverTask, '2026-12-07'), true);
    assert.equal(getTaskOverdueDays(rolledOverTask, '2026-12-07'), 1);

    // If still unfinished on Dec 8, rolls forward again while keeping Dec 6 dueDate
    const dec8Pass = planDailyTaskRollover([rolledOverTask], '2026-12-08');
    assert.deepEqual(dec8Pass.toRollOver, [
      {
        taskId: 'task_overdue',
        title: 'Problem Set 4',
        horizon: 'today',
        scheduledDay: '2026-12-08',
        dueDate: '2026-12-06',
      },
    ]);
    assert.equal(getTaskOverdueDays(rolledOverTask, '2026-12-08'), 2);
  });

  it('rolls over scheduledDay-only past tasks and records missed day as dueDate', () => {
    const task = makeTask({
      id: 'task_sched_only',
      title: 'Read Chapter 5',
      status: 'todo',
      horizon: 'week',
      scheduledDay: '2026-12-06',
    });

    const plan = planDailyTaskRollover([task], '2026-12-07');
    assert.deepEqual(plan.toRollOver, [
      {
        taskId: 'task_sched_only',
        title: 'Read Chapter 5',
        horizon: 'today',
        scheduledDay: '2026-12-07',
        dueDate: '2026-12-06',
      },
    ]);
  });

  it('handles undated quick-added Today tasks across midnight using timestamps', () => {
    const dec6Date = new Date(2026, 11, 6, 15, 0, 0);
    const doneQuickToday = makeTask({
      id: 'task_quick_done',
      title: 'Quick Done',
      status: 'done',
      horizon: 'today',
      createdAt: dec6Date,
      updatedAt: dec6Date,
    });
    const todoQuickToday = makeTask({
      id: 'task_quick_todo',
      title: 'Quick Todo',
      status: 'todo',
      horizon: 'today',
      createdAt: dec6Date,
    });
    const backlogTask = makeTask({
      id: 'task_backlog',
      title: 'Someday Backlog',
      status: 'todo',
      horizon: 'backlog',
      createdAt: dec6Date,
    });

    const plan = planDailyTaskRollover([doneQuickToday, todoQuickToday, backlogTask], '2026-12-07');
    assert.deepEqual(plan.toDelete, [{ taskId: 'task_quick_done', title: 'Quick Done' }]);
    assert.deepEqual(plan.toRollOver, [
      {
        taskId: 'task_quick_todo',
        title: 'Quick Todo',
        horizon: 'today',
        scheduledDay: '2026-12-07',
        dueDate: '2026-12-06',
      },
    ]);
  });
});

describe('board day and midnight helpers', () => {
  it('places overdue tasks on today and respects scheduledDay', () => {
    const overdue = makeTask({ dueDate: '2026-12-05', status: 'todo' });
    assert.equal(getTaskBoardDayKey(overdue, '2026-12-07'), '2026-12-07');

    const rescheduled = makeTask({
      dueDate: '2026-12-10',
      scheduledDay: '2026-12-08',
      status: 'todo',
    });
    assert.equal(getTaskBoardDayKey(rescheduled, '2026-12-07'), '2026-12-08');
    assert.equal(isTaskOverdue(rescheduled, '2026-12-07'), false);
  });

  it('computes milliseconds until next local midnight', () => {
    const almostMidnight = new Date(2026, 11, 6, 23, 59, 50, 0);
    const ms = getMsUntilNextLocalMidnight(almostMidnight, 250);
    assert.equal(ms, 10_250);
  });
});
