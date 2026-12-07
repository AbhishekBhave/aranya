import type { TaskItem } from '../types/aranya';

const DATE_KEY_PREFIX_RE = /^(\d{4}-\d{2}-\d{2})/;

/**
 * Formats a Date into a local YYYY-MM-DD key.
 */
export function formatLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parses a YYYY-MM-DD key into a local midnight Date.
 */
export function parseLocalDateKey(dateKey: string): Date | null {
  const normalized = normalizeDateKey(dateKey);
  if (!normalized) return null;
  const [y, m, d] = normalized.split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

/**
 * Extracts a YYYY-MM-DD key from a date string or ISO timestamp.
 */
export function normalizeDateKey(value?: string | null): string | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  const match = DATE_KEY_PREFIX_RE.exec(trimmed);
  return match ? match[1] : null;
}

/**
 * Extracts a local YYYY-MM-DD key from a Firestore Timestamp, Date, or ISO string.
 */
export function extractTimestampDateKey(value?: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : formatLocalDateKey(value);
  }
  if (typeof value === 'string') {
    const direct = normalizeDateKey(value);
    if (direct && value.trim().length === 10) return direct;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? direct : formatLocalDateKey(parsed);
  }
  if (typeof value === 'object' && value !== null) {
    const maybeTs = value as { toDate?: () => Date; seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      const d = maybeTs.toDate();
      return Number.isNaN(d.getTime()) ? null : formatLocalDateKey(d);
    }
    if (typeof maybeTs.seconds === 'number') {
      const d = new Date(maybeTs.seconds * 1000);
      return Number.isNaN(d.getTime()) ? null : formatLocalDateKey(d);
    }
  }
  return null;
}

/**
 * Returns the number of calendar days between two YYYY-MM-DD keys (laterKey - earlierKey).
 */
export function diffDateKeysInDays(earlierKey: string, laterKey: string): number {
  const a = parseLocalDateKey(earlierKey);
  const b = parseLocalDateKey(laterKey);
  if (!a || !b) return 0;
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round((b.getTime() - a.getTime()) / msPerDay);
}

/**
 * Formats a YYYY-MM-DD key as a short label like "Dec 6".
 */
export function formatShortDateKey(dateKey: string): string {
  const d = parseLocalDateKey(dateKey);
  if (!d) return dateKey;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/**
 * Returns milliseconds remaining until the next local 12:00:00 AM (+ bufferMs).
 */
export function getMsUntilNextLocalMidnight(now = new Date(), bufferMs = 250): number {
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    0
  );
  return Math.max(bufferMs, nextMidnight.getTime() - now.getTime() + bufferMs);
}

/**
 * Returns whether an active (todo) task is overdue relative to todayKey.
 */
export function isTaskOverdue(task: TaskItem, todayKey: string): boolean {
  if (task.status !== 'todo') return false;
  const dueKey = normalizeDateKey(task.dueDate);
  if (dueKey) return dueKey < todayKey;
  const schedKey = normalizeDateKey(task.scheduledDay);
  if (schedKey) return schedKey < todayKey;
  return false;
}

/**
 * Returns how many days overdue a task is (0 if not overdue).
 */
export function getTaskOverdueDays(task: TaskItem, todayKey: string): number {
  if (!isTaskOverdue(task, todayKey)) return 0;
  const originKey = normalizeDateKey(task.dueDate) || normalizeDateKey(task.scheduledDay);
  if (!originKey) return 0;
  return Math.max(1, diffDateKeysInDays(originKey, todayKey));
}

/**
 * Resolves which Weekly Board day column a task belongs to.
 */
export function getTaskBoardDayKey(task: TaskItem, todayKey: string): string | null {
  const schedKey = normalizeDateKey(task.scheduledDay);
  const dueKey = normalizeDateKey(task.dueDate);
  const primaryDay = schedKey || dueKey;

  if (primaryDay) {
    // Incomplete past-due tasks surface on Today immediately even before rollover commits
    if (task.status === 'todo' && primaryDay < todayKey) {
      return todayKey;
    }
    return primaryDay;
  }

  if (task.horizon === 'today') {
    return todayKey;
  }

  return null;
}

export interface TaskRolloverUpdate {
  taskId: string;
  title: string;
  horizon: 'today';
  scheduledDay: string;
  dueDate: string;
}

export interface DailyTaskRolloverPlan {
  toDelete: { taskId: string; title: string }[];
  toRollOver: TaskRolloverUpdate[];
}

/**
 * Computes the idempotent midnight rollover plan for all tasks in Firestore:
 * 1. Tasks marked 'done' whose effective due/scheduled day is before todayKey
 *    (i.e. past 12:00 AM of the day after they were due) are scheduled for deletion.
 * 2. Incomplete ('todo') tasks whose dueDate or scheduledDay is before todayKey
 *    are moved to todayKey (scheduledDay = todayKey, horizon = 'today') while
 *    preserving their original dueDate so the UI displays a red overdue warning.
 */
export function planDailyTaskRollover(
  tasks: TaskItem[],
  todayKey: string
): DailyTaskRolloverPlan {
  const toDelete: { taskId: string; title: string }[] = [];
  const toRollOver: TaskRolloverUpdate[] = [];

  for (const task of tasks) {
    const dueKey = normalizeDateKey(task.dueDate);
    const schedKey = normalizeDateKey(task.scheduledDay);

    if (task.status === 'done') {
      // Determine the latest board date the completed task belongs to.
      // Using max(dueKey, schedKey) ensures:
      // - A task due Dec 6 and finished Dec 6 clears at 12:00 AM Dec 7.
      // - An overdue Dec 6 task rolled to Dec 7 and finished on Dec 7 stays
      //   visible on Dec 7 and clears at 12:00 AM Dec 8.
      // - A future Dec 8 task finished early on Dec 6 stays until 12:00 AM Dec 9.
      let effectiveClearKey: string | null = null;
      if (dueKey && schedKey) {
        effectiveClearKey = dueKey > schedKey ? dueKey : schedKey;
      } else {
        effectiveClearKey = dueKey || schedKey;
      }

      if (!effectiveClearKey && task.horizon === 'today') {
        effectiveClearKey =
          extractTimestampDateKey(task.updatedAt) || extractTimestampDateKey(task.createdAt);
      }

      if (effectiveClearKey && effectiveClearKey < todayKey) {
        toDelete.push({ taskId: task.id, title: task.title });
      }
      continue;
    }

    // status === 'todo'
    if (dueKey && dueKey < todayKey) {
      // Overdue task: move to todayKey while preserving original dueDate
      if (schedKey !== todayKey || task.horizon !== 'today') {
        toRollOver.push({
          taskId: task.id,
          title: task.title,
          horizon: 'today',
          scheduledDay: todayKey,
          dueDate: dueKey,
        });
      }
      continue;
    }

    if (schedKey && schedKey < todayKey) {
      // Scheduled on a past day: move to todayKey.
      // Preserve future dueDate if present; otherwise record the missed scheduledDay as dueDate.
      toRollOver.push({
        taskId: task.id,
        title: task.title,
        horizon: 'today',
        scheduledDay: todayKey,
        dueDate: dueKey || schedKey,
      });
      continue;
    }

    // Quick-added Today task without explicit dueDate/scheduledDay created on a prior day
    if (!dueKey && !schedKey && task.horizon === 'today') {
      const createdKey = extractTimestampDateKey(task.createdAt);
      if (createdKey && createdKey < todayKey) {
        toRollOver.push({
          taskId: task.id,
          title: task.title,
          horizon: 'today',
          scheduledDay: todayKey,
          dueDate: createdKey,
        });
      }
    }
  }

  return { toDelete, toRollOver };
}
