import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { planDailyTaskRollover } from './taskRollover';
import {
  LIMITS,
  type AiChatThread,
  type CourseItem,
  type CourseModule,
  type DailyLog,
  type DriveAttachment,
  type ExternalRef,
  type FocusBlock,
  type GoalItem,
  type GoalMilestone,
  type HabitDefinition,
  type ImportedEvent,
  type LifeLesson,
  type LifePillar,
  type NoteCollection,
  type NoteItem,
  type NotebookArtifact,
  type NotebookItem,
  type NotebookSource,
  type TaskItem,
  type UserProfile,
  type ChatMessage,
} from '../types/aranya';

export function makeSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

export function getTodayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysDateKey(days: number, from = new Date()): string {
  const d = new Date(from);
  d.setDate(d.getDate() + days);
  return getTodayKey(d);
}

export const DEFAULT_HABITS: HabitDefinition[] = [
  { id: 'habit_run_yoga', label: 'Morning Run / Yoga', pillar: 'Sharira' },
  { id: 'habit_strength', label: 'Strength Training (PPL)', pillar: 'Sharira' },
  { id: 'habit_chai_outdoors', label: 'Chai & Step Outdoors', pillar: 'Atman' },
  { id: 'habit_reading_lang', label: 'Daily Reading / Language', pillar: 'Vidya' },
];

export const UPANISHADIC_REFLECTIONS = [
  {
    sanskrit: 'पूर्णमदः पूर्णमिदम्',
    title: 'Purnam — Wholeness Before Action',
    text: 'Begin from fullness rather than deficit. Steady effort offered cleanly is already complete.',
  },
  {
    sanskrit: 'कर्मण्येवाधिकारस्ते',
    title: 'Nishkama Karma — Anchor in Process',
    text: 'Your jurisdiction is the quality of attention you bring to this hour, not anxiety over the outcome.',
  },
  {
    sanskrit: 'नेति नेति',
    title: 'Neti Neti — Clarity Through Subtraction',
    text: 'Every deliberate refusal protects the space required for the three commitments that matter today.',
  },
  {
    sanskrit: 'एकाग्रता',
    title: 'Ekagrata — Single-Pointed Steadiness',
    text: 'One undivided 90-minute block accomplishes what six fragmented hours cannot touch.',
  },
  {
    sanskrit: 'तत् त्वम् असि',
    title: 'Tat Tvam Asi — Quiet Presence',
    text: 'Before rushing into the queue, pause for three slow breaths and remember who is doing the work.',
  },
];

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) clean[k] = v;
  }
  return clean;
}

// --- Profile Initialization & Subscriptions ---
export async function ensureUserProfile(uid: string, displayName?: string | null): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        displayName: (displayName || 'Scholar').slice(0, LIMITS.DISPLAY_NAME_MAX),
        showDevanagari: true,
        morningBannerCollapsed: false,
        habits: DEFAULT_HABITS,
        sankalpaIds: [],
        releasedTriageIds: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribeProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void
): Unsubscribe {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserProfile) : null);
    },
    (error) => handleFirestoreError(error, OperationType.GET, path)
  );
}

export async function updateProfilePreferences(
  uid: string,
  patch: Partial<Pick<UserProfile, 'showDevanagari' | 'morningBannerCollapsed' | 'displayName'>>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const clean = stripUndefined({
      ...patch,
      displayName: patch.displayName?.slice(0, LIMITS.DISPLAY_NAME_MAX),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users', uid), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateSchoolSyncEmail(
  uid: string,
  schoolSyncEmail: string
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      schoolSyncEmail: schoolSyncEmail.trim().slice(0, 254),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateSankalpaIds(uid: string, sankalpaIds: string[]): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      sankalpaIds: sankalpaIds.slice(0, LIMITS.MAX_SANKALPAS),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateProfileHabits(uid: string, habits: HabitDefinition[]): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      habits: habits.slice(0, LIMITS.MAX_HABITS),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateReleasedTriageIds(
  uid: string,
  releasedTriageIds: string[]
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      releasedTriageIds: releasedTriageIds.slice(-100),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- Generic Owner-Scoped Collection Subscriber ---
function subscribeOwnerCollection<T extends { id: string }>(
  uid: string,
  subcollection: string,
  onData: (items: T[]) => void
): Unsubscribe {
  const path = `users/${uid}/${subcollection}`;
  const q = query(collection(db, 'users', uid, subcollection), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({
        ...(d.data() as Omit<T, 'id'>),
        id: d.id,
      })) as T[];
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export const subscribeTasks = (uid: string, cb: (items: TaskItem[]) => void) =>
  subscribeOwnerCollection<TaskItem>(uid, 'tasks', cb);
export const subscribeFocusBlocks = (uid: string, cb: (items: FocusBlock[]) => void) =>
  subscribeOwnerCollection<FocusBlock>(uid, 'focusBlocks', cb);
export const subscribeGoals = (uid: string, cb: (items: GoalItem[]) => void) =>
  subscribeOwnerCollection<GoalItem>(uid, 'goals', cb);
export const subscribeCourses = (uid: string, cb: (items: CourseItem[]) => void) =>
  subscribeOwnerCollection<CourseItem>(uid, 'courses', cb);
export const subscribeLifeLessons = (uid: string, cb: (items: LifeLesson[]) => void) =>
  subscribeOwnerCollection<LifeLesson>(uid, 'lifeLessons', cb);
export const subscribeNotes = (uid: string, cb: (items: NoteItem[]) => void) =>
  subscribeOwnerCollection<NoteItem>(uid, 'notes', cb);
export const subscribeNotebooks = (uid: string, cb: (items: NotebookItem[]) => void) =>
  subscribeOwnerCollection<NotebookItem>(uid, 'notebooks', cb);
export const subscribeAiChats = (uid: string, cb: (items: AiChatThread[]) => void) =>
  subscribeOwnerCollection<AiChatThread>(uid, 'aiChats', cb);
export const subscribeDailyLogs = (uid: string, cb: (items: DailyLog[]) => void) =>
  subscribeOwnerCollection<DailyLog>(uid, 'dailyLogs', cb);
export const subscribeImportedEvents = (uid: string, cb: (items: ImportedEvent[]) => void) =>
  subscribeOwnerCollection<ImportedEvent>(uid, 'importedEvents', cb);

// --- Tasks CRUD ---
export async function createTask(
  uid: string,
  input: {
    title: string;
    notes?: string;
    horizon?: 'today' | 'week' | 'backlog';
    pillar?: LifePillar;
    dueDate?: string;
    scheduledDay?: string;
    goalId?: string;
    courseId?: string;
    externalRef?: ExternalRef;
  }
): Promise<string> {
  const id = makeSafeId('task');
  const path = `users/${uid}/tasks/${id}`;
  try {
    const payload = stripUndefined({
      ownerId: uid,
      title: input.title.trim().slice(0, LIMITS.TASK_TITLE_MAX),
      notes: input.notes?.trim().slice(0, LIMITS.TASK_NOTES_MAX),
      status: 'todo',
      horizon: input.horizon || 'today',
      pillar: input.pillar || 'Vidya',
      dueDate: input.dueDate?.slice(0, 40),
      scheduledDay: input.scheduledDay?.slice(0, 20),
      goalId: input.goalId || undefined,
      courseId: input.courseId || undefined,
      focusMinutesLogged: 0,
      externalRef: input.externalRef
        ? stripUndefined({
            source: input.externalRef.source,
            externalId: input.externalRef.externalId,
            url: input.externalRef.url,
            courseLabel: input.externalRef.courseLabel,
            listId: input.externalRef.listId,
          })
        : undefined,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'users', uid, 'tasks', id), payload);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function toggleTaskStatus(
  uid: string,
  taskId: string,
  status: 'todo' | 'done'
): Promise<void> {
  const path = `users/${uid}/tasks/${taskId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'tasks', taskId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateTaskSchedule(
  uid: string,
  taskId: string,
  horizon: 'today' | 'week' | 'backlog',
  scheduledDay?: string,
  dueDate?: string
): Promise<void> {
  const path = `users/${uid}/tasks/${taskId}`;
  try {
    await updateDoc(
      doc(db, 'users', uid, 'tasks', taskId),
      stripUndefined({
        horizon,
        scheduledDay: scheduledDay ?? '',
        dueDate: dueDate !== undefined ? dueDate : undefined,
        updatedAt: serverTimestamp(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateTaskDetails(
  uid: string,
  taskId: string,
  patch: Partial<
    Pick<
      TaskItem,
      | 'title'
      | 'notes'
      | 'status'
      | 'horizon'
      | 'pillar'
      | 'dueDate'
      | 'scheduledDay'
      | 'goalId'
      | 'courseId'
    >
  >
): Promise<void> {
  const path = `users/${uid}/tasks/${taskId}`;
  try {
    const cleanPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.title !== undefined) cleanPatch.title = patch.title.trim().slice(0, LIMITS.TASK_TITLE_MAX);
    if (patch.notes !== undefined) cleanPatch.notes = patch.notes.slice(0, LIMITS.TASK_NOTES_MAX);
    if (patch.status !== undefined) cleanPatch.status = patch.status;
    if (patch.horizon !== undefined) cleanPatch.horizon = patch.horizon;
    if (patch.pillar !== undefined) cleanPatch.pillar = patch.pillar;
    if (patch.dueDate !== undefined) cleanPatch.dueDate = patch.dueDate;
    if (patch.scheduledDay !== undefined) cleanPatch.scheduledDay = patch.scheduledDay;
    if (patch.goalId !== undefined) cleanPatch.goalId = patch.goalId;
    if (patch.courseId !== undefined) cleanPatch.courseId = patch.courseId;
    await updateDoc(doc(db, 'users', uid, 'tasks', taskId), cleanPatch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function addTaskFocusMinutes(
  uid: string,
  taskId: string,
  nextMinutes: number
): Promise<void> {
  const path = `users/${uid}/tasks/${taskId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'tasks', taskId), {
      focusMinutesLogged: Math.min(100000, Math.max(0, Math.round(nextMinutes))),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteTask(uid: string, taskId: string): Promise<void> {
  const path = `users/${uid}/tasks/${taskId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'tasks', taskId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export interface DailyTaskRolloverResult {
  deletedCount: number;
  rolledOverCount: number;
}

/**
 * Runs the midnight (12:00 AM) Firestore task rollover for a user:
 * - Deletes tasks marked 'done' whose effective due/scheduled day is before todayKey
 * - Moves incomplete overdue tasks to todayKey (horizon = 'today', scheduledDay = todayKey)
 *   while preserving their original dueDate so overdue warnings render accurately
 * - Cleans any deleted task IDs out of profile.sankalpaIds
 */
export async function runDailyTaskRollover(
  uid: string,
  tasks: TaskItem[],
  todayKey = getTodayKey(),
  sankalpaIds?: string[]
): Promise<DailyTaskRolloverResult> {
  const plan = planDailyTaskRollover(tasks, todayKey);
  if (plan.toDelete.length === 0 && plan.toRollOver.length === 0) {
    return { deletedCount: 0, rolledOverCount: 0 };
  }

  type BatchOp =
    | { kind: 'delete'; taskId: string }
    | { kind: 'rollover'; taskId: string; horizon: 'today'; scheduledDay: string; dueDate: string }
    | { kind: 'cleanSankalpas'; nextSankalpaIds: string[] };

  const ops: BatchOp[] = [];
  const deletedIdSet = new Set<string>();

  for (const item of plan.toDelete) {
    deletedIdSet.add(item.taskId);
    ops.push({ kind: 'delete', taskId: item.taskId });
  }

  for (const item of plan.toRollOver) {
    ops.push({
      kind: 'rollover',
      taskId: item.taskId,
      horizon: item.horizon,
      scheduledDay: item.scheduledDay,
      dueDate: item.dueDate,
    });
  }

  if (sankalpaIds && sankalpaIds.length > 0 && deletedIdSet.size > 0) {
    const nextSankalpaIds = sankalpaIds.filter((id) => !deletedIdSet.has(id));
    if (nextSankalpaIds.length !== sankalpaIds.length) {
      ops.push({ kind: 'cleanSankalpas', nextSankalpaIds });
    }
  }

  const CHUNK_SIZE = 450; // Safe margin under Firestore's 500-operation writeBatch limit
  try {
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const chunk = ops.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of chunk) {
        if (op.kind === 'delete') {
          batch.delete(doc(db, 'users', uid, 'tasks', op.taskId));
        } else if (op.kind === 'rollover') {
          batch.update(doc(db, 'users', uid, 'tasks', op.taskId), {
            horizon: op.horizon,
            scheduledDay: op.scheduledDay.slice(0, 20),
            dueDate: op.dueDate.slice(0, 40),
            updatedAt: serverTimestamp(),
          });
        } else if (op.kind === 'cleanSankalpas') {
          batch.update(doc(db, 'users', uid), {
            sankalpaIds: op.nextSankalpaIds.slice(0, LIMITS.MAX_SANKALPAS),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    }
    return {
      deletedCount: plan.toDelete.length,
      rolledOverCount: plan.toRollOver.length,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/tasks`);
  }
}

// --- Focus Blocks CRUD ---
export async function createFocusBlock(
  uid: string,
  input: {
    title: string;
    dateKey?: string;
    startTime: string;
    durationMins: number;
    linkedTaskId?: string;
    linkedGoalId?: string;
    linkedCourseId?: string;
  }
): Promise<string> {
  const id = makeSafeId('block');
  const path = `users/${uid}/focusBlocks/${id}`;
  try {
    await setDoc(
      doc(db, 'users', uid, 'focusBlocks', id),
      stripUndefined({
        ownerId: uid,
        title: input.title.trim().slice(0, LIMITS.BLOCK_TITLE_MAX),
        dateKey: input.dateKey || getTodayKey(),
        startTime: input.startTime.slice(0, 16),
        durationMins: Math.min(240, Math.max(5, Math.round(input.durationMins))),
        status: 'scheduled',
        linkedTaskId: input.linkedTaskId || undefined,
        linkedGoalId: input.linkedGoalId || undefined,
        linkedCourseId: input.linkedCourseId || undefined,
        resetBreakCompleted: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateFocusBlockStatus(
  uid: string,
  blockId: string,
  status: FocusBlock['status'],
  resetBreakCompleted = false
): Promise<void> {
  const path = `users/${uid}/focusBlocks/${blockId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'focusBlocks', blockId), {
      status,
      resetBreakCompleted,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function acknowledgeResetBreak(uid: string, blockId: string): Promise<void> {
  const path = `users/${uid}/focusBlocks/${blockId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'focusBlocks', blockId), {
      resetBreakCompleted: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteFocusBlock(uid: string, blockId: string): Promise<void> {
  const path = `users/${uid}/focusBlocks/${blockId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'focusBlocks', blockId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Goals CRUD ---
export async function createGoal(
  uid: string,
  input: {
    title: string;
    description?: string;
    horizon: 'quarterly' | 'yearly';
    pillar: LifePillar;
    targetDate?: string;
    targetFocusBlocks?: number;
    milestones?: GoalMilestone[];
  }
): Promise<string> {
  const id = makeSafeId('goal');
  const path = `users/${uid}/goals/${id}`;
  try {
    await setDoc(
      doc(db, 'users', uid, 'goals', id),
      stripUndefined({
        ownerId: uid,
        title: input.title.trim().slice(0, LIMITS.GOAL_TITLE_MAX),
        description: input.description?.trim().slice(0, LIMITS.GOAL_DESC_MAX),
        horizon: input.horizon,
        pillar: input.pillar,
        targetDate: input.targetDate?.slice(0, 32),
        status: 'active',
        targetFocusBlocks: Math.min(1000, Math.max(1, input.targetFocusBlocks ?? 20)),
        completedFocusBlocks: 0,
        milestones: (input.milestones || []).slice(0, LIMITS.MAX_MILESTONES),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateGoalMilestones(
  uid: string,
  goalId: string,
  milestones: GoalMilestone[],
  status: GoalItem['status'] = 'active'
): Promise<void> {
  const path = `users/${uid}/goals/${goalId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'goals', goalId), {
      milestones: milestones.slice(0, LIMITS.MAX_MILESTONES),
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateGoalEffortBlocks(
  uid: string,
  goalId: string,
  completedFocusBlocks: number
): Promise<void> {
  const path = `users/${uid}/goals/${goalId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'goals', goalId), {
      completedFocusBlocks: Math.min(5000, Math.max(0, Math.round(completedFocusBlocks))),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteGoal(uid: string, goalId: string): Promise<void> {
  const path = `users/${uid}/goals/${goalId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'goals', goalId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Courses & Skills CRUD ---
export async function createCourse(
  uid: string,
  input: {
    title: string;
    code?: string;
    kind: 'course' | 'skill';
    instructor?: string;
    canvasCourseId?: string;
    pillar?: LifePillar;
    modules?: CourseModule[];
  }
): Promise<string> {
  const id = makeSafeId('course');
  const path = `users/${uid}/courses/${id}`;
  try {
    await setDoc(
      doc(db, 'users', uid, 'courses', id),
      stripUndefined({
        ownerId: uid,
        title: input.title.trim().slice(0, LIMITS.COURSE_TITLE_MAX),
        code: input.code?.trim().slice(0, LIMITS.COURSE_CODE_MAX),
        kind: input.kind,
        instructor: input.instructor?.trim().slice(0, LIMITS.INSTRUCTOR_MAX),
        canvasCourseId: input.canvasCourseId?.slice(0, 128),
        pillar: input.pillar || 'Vidya',
        studyMinutesLogged: 0,
        modules: (input.modules || []).slice(0, LIMITS.MAX_MODULES),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateCourseModules(
  uid: string,
  courseId: string,
  modules: CourseModule[]
): Promise<void> {
  const path = `users/${uid}/courses/${courseId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'courses', courseId), {
      modules: modules.slice(0, LIMITS.MAX_MODULES),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateCourseStudyMinutes(
  uid: string,
  courseId: string,
  studyMinutesLogged: number
): Promise<void> {
  const path = `users/${uid}/courses/${courseId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'courses', courseId), {
      studyMinutesLogged: Math.min(200000, Math.max(0, Math.round(studyMinutesLogged))),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteCourse(uid: string, courseId: string): Promise<void> {
  const path = `users/${uid}/courses/${courseId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'courses', courseId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Life Lessons (Viveka) CRUD ---
export async function createLifeLesson(
  uid: string,
  input: {
    title: string;
    insight: string;
    context?: string;
    pillar: LifePillar;
    revisitIntervalDays?: number;
    pinned?: boolean;
  }
): Promise<string> {
  const id = makeSafeId('lesson');
  const path = `users/${uid}/lifeLessons/${id}`;
  const interval = Math.min(365, Math.max(1, input.revisitIntervalDays ?? 30));
  try {
    await setDoc(
      doc(db, 'users', uid, 'lifeLessons', id),
      stripUndefined({
        ownerId: uid,
        title: input.title.trim().slice(0, LIMITS.LESSON_TITLE_MAX),
        insight: input.insight.trim().slice(0, LIMITS.LESSON_INSIGHT_MAX),
        context: input.context?.trim().slice(0, LIMITS.LESSON_CONTEXT_MAX),
        pillar: input.pillar,
        pinned: Boolean(input.pinned),
        revisitIntervalDays: interval,
        nextRevisitAt: addDaysDateKey(interval),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function reviewLifeLesson(
  uid: string,
  lessonId: string,
  revisitIntervalDays: number
): Promise<void> {
  const path = `users/${uid}/lifeLessons/${lessonId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'lifeLessons', lessonId), {
      lastReviewedAt: getTodayKey(),
      nextRevisitAt: addDaysDateKey(revisitIntervalDays),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function togglePinLifeLesson(
  uid: string,
  lessonId: string,
  pinned: boolean
): Promise<void> {
  const path = `users/${uid}/lifeLessons/${lessonId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'lifeLessons', lessonId), {
      pinned,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteLifeLesson(uid: string, lessonId: string): Promise<void> {
  const path = `users/${uid}/lifeLessons/${lessonId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'lifeLessons', lessonId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Notes CRUD ---
export interface CreateNoteInput {
  title: string;
  content?: string;
  collection?: NoteCollection;
  linkedCourseId?: string;
  linkedGoalId?: string;
  linkedLessonId?: string;
  driveAttachments?: DriveAttachment[];
}

function buildNotePayload(uid: string, input: CreateNoteInput) {
  return stripUndefined({
    ownerId: uid,
    title: (input.title.trim() || 'Untitled Note').slice(0, LIMITS.NOTE_TITLE_MAX),
    content: (input.content || '').slice(0, LIMITS.NOTE_CONTENT_MAX),
    collection: input.collection || 'Course Notes',
    linkedCourseId: input.linkedCourseId || undefined,
    linkedGoalId: input.linkedGoalId || undefined,
    linkedLessonId: input.linkedLessonId || undefined,
    driveAttachments: (input.driveAttachments || []).slice(0, LIMITS.MAX_DRIVE_ATTACHMENTS),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function createNote(uid: string, input: CreateNoteInput): Promise<string> {
  const id = makeSafeId('note');
  const path = `users/${uid}/notes/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'notes', id), buildNotePayload(uid, input));
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function createNotesBatch(uid: string, inputs: CreateNoteInput[]): Promise<string[]> {
  if (inputs.length === 0) return [];
  const createdIds: string[] = [];
  const CHUNK_SIZE = 450; // Safe margin under Firestore's 500-operation writeBatch limit

  try {
    for (let i = 0; i < inputs.length; i += CHUNK_SIZE) {
      const chunk = inputs.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const input of chunk) {
        const id = makeSafeId('note');
        createdIds.push(id);
        batch.set(doc(db, 'users', uid, 'notes', id), buildNotePayload(uid, input));
      }
      await batch.commit();
    }
    return createdIds;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/notes`);
  }
}

export async function updateNote(
  uid: string,
  noteId: string,
  patch: Partial<
    Pick<
      NoteItem,
      | 'title'
      | 'content'
      | 'collection'
      | 'linkedCourseId'
      | 'linkedGoalId'
      | 'linkedLessonId'
      | 'driveAttachments'
    >
  >
): Promise<void> {
  const path = `users/${uid}/notes/${noteId}`;
  try {
    const clean = stripUndefined({
      title: patch.title !== undefined ? (patch.title.trim() || 'Untitled Note').slice(0, LIMITS.NOTE_TITLE_MAX) : undefined,
      content: patch.content !== undefined ? patch.content.slice(0, LIMITS.NOTE_CONTENT_MAX) : undefined,
      collection: patch.collection,
      linkedCourseId: patch.linkedCourseId,
      linkedGoalId: patch.linkedGoalId,
      linkedLessonId: patch.linkedLessonId,
      driveAttachments: patch.driveAttachments?.slice(0, LIMITS.MAX_DRIVE_ATTACHMENTS),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users', uid, 'notes', noteId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteNote(uid: string, noteId: string): Promise<void> {
  const path = `users/${uid}/notes/${noteId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'notes', noteId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Grounded Gemini Notebooks CRUD ---
export async function createNotebook(
  uid: string,
  input: {
    title: string;
    description?: string;
    pillar?: LifePillar;
    linkedCourseId?: string;
    sources?: NotebookSource[];
  }
): Promise<string> {
  const id = makeSafeId('nb');
  const path = `users/${uid}/notebooks/${id}`;
  try {
    await setDoc(
      doc(db, 'users', uid, 'notebooks', id),
      stripUndefined({
        ownerId: uid,
        title: input.title.trim().slice(0, LIMITS.NOTEBOOK_TITLE_MAX),
        description: input.description?.trim().slice(0, LIMITS.NOTEBOOK_DESC_MAX),
        pillar: input.pillar || 'Vidya',
        linkedCourseId: input.linkedCourseId || undefined,
        sources: (input.sources || []).slice(0, LIMITS.MAX_NOTEBOOK_SOURCES),
        messages: [],
        artifacts: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateNotebookSources(
  uid: string,
  notebookId: string,
  sources: NotebookSource[]
): Promise<void> {
  const path = `users/${uid}/notebooks/${notebookId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'notebooks', notebookId), {
      sources: sources.slice(0, LIMITS.MAX_NOTEBOOK_SOURCES),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateNotebookMessages(
  uid: string,
  notebookId: string,
  messages: ChatMessage[]
): Promise<void> {
  const path = `users/${uid}/notebooks/${notebookId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'notebooks', notebookId), {
      messages: messages.slice(-LIMITS.MAX_NOTEBOOK_MESSAGES),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateNotebookArtifacts(
  uid: string,
  notebookId: string,
  artifacts: NotebookArtifact[]
): Promise<void> {
  const path = `users/${uid}/notebooks/${notebookId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'notebooks', notebookId), {
      artifacts: artifacts.slice(-LIMITS.MAX_NOTEBOOK_ARTIFACTS),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteNotebook(uid: string, notebookId: string): Promise<void> {
  const path = `users/${uid}/notebooks/${notebookId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'notebooks', notebookId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Gemini AI Chats CRUD ---
export async function createAiChat(
  uid: string,
  title = 'New Aranya Thread',
  includeWorkspaceContext = true
): Promise<string> {
  const id = makeSafeId('chat');
  const path = `users/${uid}/aiChats/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'aiChats', id), {
      ownerId: uid,
      title: title.slice(0, LIMITS.CHAT_TITLE_MAX),
      includeWorkspaceContext,
      messages: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateAiChatMessages(
  uid: string,
  chatId: string,
  messages: ChatMessage[],
  title?: string
): Promise<void> {
  const path = `users/${uid}/aiChats/${chatId}`;
  try {
    await updateDoc(
      doc(db, 'users', uid, 'aiChats', chatId),
      stripUndefined({
        messages: messages.slice(-LIMITS.MAX_CHAT_MESSAGES),
        title: title?.slice(0, LIMITS.CHAT_TITLE_MAX),
        updatedAt: serverTimestamp(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateAiChatContextFlag(
  uid: string,
  chatId: string,
  includeWorkspaceContext: boolean
): Promise<void> {
  const path = `users/${uid}/aiChats/${chatId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'aiChats', chatId), {
      includeWorkspaceContext,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteAiChat(uid: string, chatId: string): Promise<void> {
  const path = `users/${uid}/aiChats/${chatId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'aiChats', chatId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Daily Logs (Habits & Sandhya) ---
export async function toggleDailyHabit(
  uid: string,
  dateKey: string,
  currentLog: DailyLog | undefined,
  habitId: string
): Promise<void> {
  const path = `users/${uid}/dailyLogs/${dateKey}`;
  const ref = doc(db, 'users', uid, 'dailyLogs', dateKey);
  const currentSet = new Set(currentLog?.completedHabitIds || []);
  if (currentSet.has(habitId)) {
    currentSet.delete(habitId);
  } else {
    currentSet.add(habitId);
  }
  const nextIds = Array.from(currentSet).slice(0, 15);

  try {
    if (!currentLog) {
      await setDoc(ref, {
        ownerId: uid,
        dateKey,
        completedHabitIds: nextIds,
        eveningReflection: '',
        gratitude: '',
        sandhyaCompleted: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        completedHabitIds: nextIds,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveSandhyaReflection(
  uid: string,
  dateKey: string,
  currentLog: DailyLog | undefined,
  eveningReflection: string,
  gratitude: string
): Promise<void> {
  const path = `users/${uid}/dailyLogs/${dateKey}`;
  const ref = doc(db, 'users', uid, 'dailyLogs', dateKey);
  try {
    if (!currentLog) {
      await setDoc(ref, {
        ownerId: uid,
        dateKey,
        completedHabitIds: [],
        eveningReflection: eveningReflection.trim().slice(0, LIMITS.REFLECTION_MAX),
        gratitude: gratitude.trim().slice(0, LIMITS.GRATITUDE_MAX),
        sandhyaCompleted: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        eveningReflection: eveningReflection.trim().slice(0, LIMITS.REFLECTION_MAX),
        gratitude: gratitude.trim().slice(0, LIMITS.GRATITUDE_MAX),
        sandhyaCompleted: true,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// --- Imported ICS Events ---
export async function saveImportedEvents(
  uid: string,
  events: {
    title: string;
    source: 'canvas-ics' | 'outlook-ics' | 'ics';
    startIso: string;
    endIso: string;
    location?: string;
    description?: string;
  }[]
): Promise<number> {
  let count = 0;
  for (const ev of events.slice(0, 60)) {
    const id = makeSafeId('ics');
    const path = `users/${uid}/importedEvents/${id}`;
    try {
      await setDoc(
        doc(db, 'users', uid, 'importedEvents', id),
        stripUndefined({
          ownerId: uid,
          title: ev.title.slice(0, 240),
          source: ev.source,
          startIso: ev.startIso.slice(0, 48),
          endIso: ev.endIso.slice(0, 48),
          location: ev.location?.slice(0, 200),
          description: ev.description?.slice(0, 2000),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      count++;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  }
  return count;
}

export async function deleteImportedEvent(uid: string, eventId: string): Promise<void> {
  const path = `users/${uid}/importedEvents/${eventId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'importedEvents', eventId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
