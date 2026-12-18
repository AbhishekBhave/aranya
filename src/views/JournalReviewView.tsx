import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Flame,
  ListPlus,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  LIFE_PILLARS,
  LIMITS,
  type DailyLog,
  type FocusBlock,
  type HabitDefinition,
  type LifePillar,
  type TaskItem,
  type WeeklyReviewItem,
} from '../types/aranya';
import { addDaysDateKey, getTodayKey } from '../lib/firestore';
import {
  extractTimestampDateKey,
  formatShortDateKey,
  normalizeDateKey,
  parseLocalDateKey,
} from '../lib/taskRollover';
import { RichMarkdown } from '../components/RichMarkdown';
import { BinduMark, LotusDivider } from '../components/SacredMotifs';
import { ARANYA_EASE, ARANYA_SPRING } from '../components/MotionPrimitives';

export interface JournalReviewViewProps {
  showDevanagari: boolean;
  todayKey: string;
  habits: HabitDefinition[];
  dailyLogs: DailyLog[];
  tasks: TaskItem[];
  focusBlocks: FocusBlock[];
  weeklyReviews: WeeklyReviewItem[];
  onSaveDailyReflection: (dateKey: string, reflection: string, gratitude: string) => Promise<void>;
  onDistillToLesson: (input: {
    title: string;
    insight: string;
    context?: string;
    sourceKind: 'reflection';
    pillar: LifePillar;
  }) => Promise<void>;
  onSaveWeeklyReview: (input: {
    weekStartKey: string;
    wins: string;
    frictions: string;
    nextPriorities: string[];
    aiSynthesis?: string;
  }) => Promise<void>;
  onSynthesizeWeek: (payload: {
    weekStartKey: string;
    reflections: Array<{ dateKey: string; eveningReflection?: string; gratitude?: string }>;
    completedTasks: string[];
    focusMinutes: number;
    pillarBreakdown: Record<string, number>;
  }) => Promise<string>;
  onSeedWeeklyTasks: (titles: string[]) => Promise<void>;
}

type JournalMode = 'chronicle' | 'weekly';

interface PillarVisualStyle {
  dotClass: string;
  badgeClass: string;
  cellClass: string;
}

const PILLAR_STYLES: Record<LifePillar, PillarVisualStyle> = {
  Vidya: {
    dotClass: 'bg-[#2D4A3E]',
    badgeClass: 'bg-[#E5EFE9] text-[#2D4A3E]',
    cellClass: 'bg-[#2D4A3E] text-[#FFFDF9] border-[#2D4A3E]',
  },
  Karma: {
    dotClass: 'bg-[#A84B2F]',
    badgeClass: 'bg-[#F6E9E4] text-[#A84B2F]',
    cellClass: 'bg-[#A84B2F] text-[#FFFDF9] border-[#A84B2F]',
  },
  Sharira: {
    dotClass: 'bg-[#2E6F40]',
    badgeClass: 'bg-[#E4F0E7] text-[#245A33]',
    cellClass: 'bg-[#2E6F40] text-[#FFFDF9] border-[#2E6F40]',
  },
  Sanga: {
    dotClass: 'bg-[#C2851E]',
    badgeClass: 'bg-[#F7EFE0] text-[#8A5D11]',
    cellClass: 'bg-[#C2851E] text-[#FFFDF9] border-[#C2851E]',
  },
  Atman: {
    dotClass: 'bg-[#5E5273]',
    badgeClass: 'bg-[#EEEBF4] text-[#4C415F]',
    cellClass: 'bg-[#5E5273] text-[#FFFDF9] border-[#5E5273]',
  },
};

function getMondayKey(dateKey: string): string {
  const date = parseLocalDateKey(dateKey) ?? new Date();
  const day = date.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  return addDaysDateKey(diffToMonday, date);
}

function formatFullDateLabel(dateKey: string): string {
  const date = parseLocalDateKey(dateKey);
  if (!date) return dateKey;
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatWeekRangeLabel(weekStartKey: string): string {
  const start = parseLocalDateKey(weekStartKey);
  if (!start) return weekStartKey;
  const endKey = addDaysDateKey(6, start);
  const end = parseLocalDateKey(endKey);
  if (!end) return `${weekStartKey} – ${endKey}`;

  const sameMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear();
  const sameYear = start.getFullYear() === end.getFullYear();

  const startStr = start.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  const endStr = end.toLocaleDateString('en-US', {
    ...(sameMonth ? {} : { month: 'short' }),
    day: 'numeric',
    year: 'numeric',
  });

  return `${startStr} – ${endStr}`;
}

function formatDurationHours(minutes: number): string {
  if (minutes <= 0) return '0h';
  const hrs = minutes / 60;
  return hrs >= 10 ? `${hrs.toFixed(0)}h` : `${hrs.toFixed(1).replace(/\.0$/, '')}h`;
}

function resolveCompletedTaskDateKey(task: TaskItem, fallbackTodayKey: string): string | null {
  return (
    extractTimestampDateKey(task.updatedAt) ||
    normalizeDateKey(task.scheduledDay) ||
    normalizeDateKey(task.dueDate) ||
    extractTimestampDateKey(task.createdAt) ||
    (task.horizon === 'today' ? fallbackTodayKey : null)
  );
}

function buildLessonTitleSuggestion(log: DailyLog): string {
  const firstLine = (log.eveningReflection || '')
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean);
  if (!firstLine) return `Sandhya Reflection · ${log.dateKey}`;
  if (firstLine.length <= 64) return firstLine;
  return `${firstLine.slice(0, 61).trimEnd()}...`;
}

export function JournalReviewView({
  showDevanagari,
  todayKey: todayKeyProp,
  habits,
  dailyLogs,
  tasks,
  focusBlocks,
  weeklyReviews,
  onSaveDailyReflection,
  onDistillToLesson,
  onSaveWeeklyReview,
  onSynthesizeWeek,
  onSeedWeeklyTasks,
}: JournalReviewViewProps) {
  const activeTodayKey = normalizeDateKey(todayKeyProp) || getTodayKey();
  const [mode, setMode] = useState<JournalMode>('chronicle');

  // --- Mode 1: Daily Chronicle State ---
  const [editorDateKey, setEditorDateKey] = useState<string>(activeTodayKey);
  const [editorReflection, setEditorReflection] = useState('');
  const [editorGratitude, setEditorGratitude] = useState('');
  const [savingEditor, setSavingEditor] = useState(false);
  const [editorFeedback, setEditorFeedback] = useState<string | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Inline card editor state
  const [inlineEditDateKey, setInlineEditDateKey] = useState<string | null>(null);
  const [inlineReflection, setInlineReflection] = useState('');
  const [inlineGratitude, setInlineGratitude] = useState('');
  const [savingInline, setSavingInline] = useState(false);

  // Inline Distill-to-Viveka state per chronicle card
  const [distillTargetDateKey, setDistillTargetDateKey] = useState<string | null>(null);
  const [distillTitle, setDistillTitle] = useState('');
  const [distillPillar, setDistillPillar] = useState<LifePillar>('Atman');
  const [distillingDateKey, setDistillingDateKey] = useState<string | null>(null);
  const [distilledDates, setDistilledDates] = useState<Record<string, boolean>>({});

  // Matrix hover/focus inspection state
  const [inspectedCell, setInspectedCell] = useState<{
    habitLabel: string;
    pillar: LifePillar;
    dateKey: string;
    completed: boolean;
  } | null>(null);

  // --- Mode 2: Weekly Review State ---
  const currentMondayKey = useMemo(() => getMondayKey(activeTodayKey), [activeTodayKey]);
  const [selectedWeekStartKey, setSelectedWeekStartKey] = useState<string>(() =>
    getMondayKey(activeTodayKey)
  );
  const [wins, setWins] = useState('');
  const [frictions, setFrictions] = useState('');
  const [nextPriorities, setNextPriorities] = useState<string[]>([]);
  const [newPriorityInput, setNewPriorityInput] = useState('');
  const [aiSynthesis, setAiSynthesis] = useState('');
  const [savingReview, setSavingReview] = useState(false);
  const [reviewFeedback, setReviewFeedback] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [synthesizing, setSynthesizing] = useState(false);
  const [seedingTasks, setSeedingTasks] = useState(false);
  const [seededMessage, setSeededMessage] = useState<string | null>(null);
  const [weeklyDistillPillar, setWeeklyDistillPillar] = useState<LifePillar>('Atman');
  const [distillingWeekly, setDistillingWeekly] = useState(false);
  const [weeklyDistilled, setWeeklyDistilled] = useState(false);

  // --- Indexed Lookup Maps ---
  const logsByDate = useMemo(() => {
    const map = new Map<string, DailyLog>();
    for (const log of dailyLogs) {
      map.set(log.dateKey, log);
    }
    return map;
  }, [dailyLogs]);

  const habitById = useMemo(() => {
    const map = new Map<string, HabitDefinition>();
    for (const h of habits) {
      map.set(h.id, h);
    }
    return map;
  }, [habits]);

  const completedTasksByDate = useMemo(() => {
    const map = new Map<string, TaskItem[]>();
    for (const task of tasks) {
      if (task.status !== 'done') continue;
      const dateKey = resolveCompletedTaskDateKey(task, activeTodayKey);
      if (!dateKey) continue;
      const existing = map.get(dateKey);
      if (existing) {
        existing.push(task);
      } else {
        map.set(dateKey, [task]);
      }
    }
    return map;
  }, [tasks, activeTodayKey]);

  const taskById = useMemo(() => {
    const map = new Map<string, TaskItem>();
    for (const t of tasks) {
      map.set(t.id, t);
    }
    return map;
  }, [tasks]);

  const completedBlocksByDate = useMemo(() => {
    const map = new Map<string, FocusBlock[]>();
    for (const block of focusBlocks) {
      if (block.status !== 'completed') continue;
      const dateKey = normalizeDateKey(block.dateKey);
      if (!dateKey) continue;
      const existing = map.get(dateKey);
      if (existing) {
        existing.push(block);
      } else {
        map.set(dateKey, [block]);
      }
    }
    return map;
  }, [focusBlocks]);

  // Keep top backfill editor synced when editorDateKey or its underlying log changes
  const lastSyncedEditorKeyRef = useRef<string | null>(null);
  const selectedEditorLog = logsByDate.get(editorDateKey);
  useEffect(() => {
    if (lastSyncedEditorKeyRef.current !== editorDateKey) {
      lastSyncedEditorKeyRef.current = editorDateKey;
      setEditorReflection(selectedEditorLog?.eveningReflection || '');
      setEditorGratitude(selectedEditorLog?.gratitude || '');
      setEditorFeedback(null);
      setEditorError(null);
    }
  }, [editorDateKey, selectedEditorLog]);

  // Keep weekly review draft synced when selectedWeekStartKey changes
  const existingWeekReview = useMemo(
    () => weeklyReviews.find((r) => r.weekStartKey === selectedWeekStartKey),
    [weeklyReviews, selectedWeekStartKey]
  );
  const lastLoadedWeekRef = useRef<string | null>(null);
  const lastLoadedReviewStampRef = useRef<string>('');

  useEffect(() => {
    const stamp = `${selectedWeekStartKey}::${existingWeekReview?.id || 'new'}::${existingWeekReview?.wins || ''}::${existingWeekReview?.frictions || ''}::${(existingWeekReview?.nextPriorities || []).join('|')}::${existingWeekReview?.aiSynthesis || ''}`;
    if (
      lastLoadedWeekRef.current !== selectedWeekStartKey ||
      lastLoadedReviewStampRef.current !== stamp
    ) {
      const switchedWeek = lastLoadedWeekRef.current !== selectedWeekStartKey;
      lastLoadedWeekRef.current = selectedWeekStartKey;
      lastLoadedReviewStampRef.current = stamp;
      setWins(existingWeekReview?.wins || '');
      setFrictions(existingWeekReview?.frictions || '');
      setNextPriorities(existingWeekReview?.nextPriorities || []);
      setAiSynthesis(existingWeekReview?.aiSynthesis || '');
      if (switchedWeek) {
        setReviewFeedback(null);
        setReviewError(null);
        setSeededMessage(null);
        setWeeklyDistilled(false);
      }
    }
  }, [selectedWeekStartKey, existingWeekReview]);

  // --- Mode 1 Derived Telemetry & 28-Day Matrix ---
  const last28Days = useMemo(() => {
    const todayDate = parseLocalDateKey(activeTodayKey) ?? new Date();
    return Array.from({ length: 28 }, (_, idx) => {
      const offset = idx - 27;
      const dateKey = addDaysDateKey(offset, todayDate);
      return {
        dateKey,
        shortLabel: formatShortDateKey(dateKey),
        isToday: dateKey === activeTodayKey,
      };
    });
  }, [activeTodayKey]);

  const chronicleStats = useMemo(() => {
    const todayDate = parseLocalDateKey(activeTodayKey) ?? new Date();
    const todayLog = logsByDate.get(activeTodayKey);
    const hasCompletedSandhya = (log?: DailyLog) =>
      Boolean(log && (log.sandhyaCompleted || log.eveningReflection.trim().length > 0));

    let streak = 0;
    const startOffset = hasCompletedSandhya(todayLog) ? 0 : -1;
    for (let i = startOffset; i >= -365; i -= 1) {
      const key = addDaysDateKey(i, todayDate);
      if (hasCompletedSandhya(logsByDate.get(key))) {
        streak += 1;
      } else {
        break;
      }
    }

    let totalReflections = 0;
    for (const log of dailyLogs) {
      if (log.eveningReflection.trim().length > 0 || log.sandhyaCompleted) {
        totalReflections += 1;
      }
    }

    const sevenDayStart = addDaysDateKey(-6, todayDate);
    let sevenDayFocusMins = 0;
    let sevenDayBlocks = 0;
    for (const block of focusBlocks) {
      if (block.status !== 'completed') continue;
      const key = normalizeDateKey(block.dateKey);
      if (key && key >= sevenDayStart && key <= activeTodayKey) {
        sevenDayFocusMins += block.durationMins;
        sevenDayBlocks += 1;
      }
    }

    return {
      streak,
      todayPending: !hasCompletedSandhya(todayLog) && streak > 0,
      totalReflections,
      sevenDayFocusMins,
      sevenDayBlocks,
    };
  }, [activeTodayKey, dailyLogs, focusBlocks, logsByDate]);

  const sortedFilteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...dailyLogs]
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey))
      .filter((log) => {
        if (!q) return true;
        const formatted = formatFullDateLabel(log.dateKey).toLowerCase();
        const habitLabels = (log.completedHabitIds || [])
          .map((id) => habitById.get(id)?.label || '')
          .join(' ')
          .toLowerCase();
        return (
          log.dateKey.toLowerCase().includes(q) ||
          formatted.includes(q) ||
          log.eveningReflection.toLowerCase().includes(q) ||
          (log.gratitude || '').toLowerCase().includes(q) ||
          habitLabels.includes(q)
        );
      });
  }, [dailyLogs, habitById, searchQuery]);

  // --- Mode 2 Derived Telemetry ---
  const weekDays = useMemo(() => {
    const monday = parseLocalDateKey(selectedWeekStartKey) ?? new Date();
    return Array.from({ length: 7 }, (_, i) => {
      const dateKey = addDaysDateKey(i, monday);
      return {
        dateKey,
        shortLabel: formatShortDateKey(dateKey),
        weekday: (parseLocalDateKey(dateKey) ?? new Date()).toLocaleDateString('en-US', {
          weekday: 'short',
        }),
      };
    });
  }, [selectedWeekStartKey]);

  const weekEndKey = weekDays[6]?.dateKey || selectedWeekStartKey;

  const weekTelemetry = useMemo(() => {
    let focusMinutes = 0;
    let focusBlockCount = 0;
    const completedTaskTitles: string[] = [];
    const pillarBreakdown: Record<string, number> = {
      Vidya: 0,
      Karma: 0,
      Sharira: 0,
      Sanga: 0,
      Atman: 0,
    };

    for (const day of weekDays) {
      const dayBlocks = completedBlocksByDate.get(day.dateKey) || [];
      for (const block of dayBlocks) {
        focusMinutes += block.durationMins;
        focusBlockCount += 1;
        const linkedTask = block.linkedTaskId ? taskById.get(block.linkedTaskId) : undefined;
        const pillar = linkedTask?.pillar || 'Vidya';
        pillarBreakdown[pillar] = (pillarBreakdown[pillar] || 0) + block.durationMins;
      }

      const dayTasks = completedTasksByDate.get(day.dateKey) || [];
      for (const t of dayTasks) {
        completedTaskTitles.push(t.title);
        if (t.focusMinutesLogged === 0) {
          pillarBreakdown[t.pillar] = (pillarBreakdown[t.pillar] || 0) + 25;
        }
      }
    }

    let sandhyaLogsCount = 0;
    let completedHabitChecks = 0;
    const weekReflections: Array<{ dateKey: string; eveningReflection?: string; gratitude?: string }> = [];
    const weekLogs: DailyLog[] = [];

    for (const day of weekDays) {
      const log = logsByDate.get(day.dateKey);
      if (!log) continue;
      weekLogs.push(log);
      if (log.sandhyaCompleted || log.eveningReflection.trim().length > 0) {
        sandhyaLogsCount += 1;
      }
      const completedIds = log.completedHabitIds || [];
      completedHabitChecks += completedIds.length;
      for (const hid of completedIds) {
        const habit = habitById.get(hid);
        if (habit) {
          pillarBreakdown[habit.pillar] = (pillarBreakdown[habit.pillar] || 0) + 15;
        }
      }
      if (log.eveningReflection.trim() || (log.gratitude || '').trim()) {
        weekReflections.push({
          dateKey: log.dateKey,
          eveningReflection: log.eveningReflection.trim() || undefined,
          gratitude: log.gratitude?.trim() || undefined,
        });
      }
    }

    let activeDaysInWeek = 7;
    if (selectedWeekStartKey === currentMondayKey) {
      activeDaysInWeek = Math.max(
        1,
        weekDays.filter((d) => d.dateKey <= activeTodayKey).length
      );
    } else if (selectedWeekStartKey > currentMondayKey) {
      activeDaysInWeek = 0;
    }

    const expectedHabitChecks = habits.length * activeDaysInWeek;
    const habitAdherencePct =
      expectedHabitChecks > 0
        ? Math.min(100, Math.round((completedHabitChecks / expectedHabitChecks) * 100))
        : 0;

    return {
      focusMinutes,
      focusBlockCount,
      completedTaskTitles,
      sandhyaLogsCount,
      completedHabitChecks,
      expectedHabitChecks,
      habitAdherencePct,
      weekReflections,
      weekLogs,
      pillarBreakdown,
    };
  }, [
    activeTodayKey,
    completedBlocksByDate,
    completedTasksByDate,
    currentMondayKey,
    habitById,
    habits.length,
    logsByDate,
    selectedWeekStartKey,
    taskById,
    weekDays,
  ]);

  // --- Handlers: Mode 1 ---
  const handleSaveTopEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editorDateKey) return;
    setSavingEditor(true);
    setEditorError(null);
    setEditorFeedback(null);
    try {
      await onSaveDailyReflection(
        editorDateKey,
        editorReflection.trim().slice(0, LIMITS.REFLECTION_MAX),
        editorGratitude.trim().slice(0, LIMITS.GRATITUDE_MAX)
      );
      setEditorFeedback(`Saved Sandhya entry for ${editorDateKey}`);
    } catch (err) {
      setEditorError(
        err instanceof Error ? err.message : 'Unable to save daily reflection right now.'
      );
    } finally {
      setSavingEditor(false);
    }
  };

  const openInlineCardEditor = (log: DailyLog) => {
    setInlineEditDateKey(log.dateKey);
    setInlineReflection(log.eveningReflection || '');
    setInlineGratitude(log.gratitude || '');
  };

  const handleSaveInlineCard = async (e: React.FormEvent, dateKey: string) => {
    e.preventDefault();
    setSavingInline(true);
    setEditorError(null);
    try {
      await onSaveDailyReflection(
        dateKey,
        inlineReflection.trim().slice(0, LIMITS.REFLECTION_MAX),
        inlineGratitude.trim().slice(0, LIMITS.GRATITUDE_MAX)
      );
      if (editorDateKey === dateKey) {
        setEditorReflection(inlineReflection.trim());
        setEditorGratitude(inlineGratitude.trim());
      }
      setInlineEditDateKey(null);
    } catch (err) {
      setEditorError(
        err instanceof Error ? err.message : 'Unable to update chronicle entry.'
      );
    } finally {
      setSavingInline(false);
    }
  };

  const openDistillConfirm = (log: DailyLog) => {
    setDistillTargetDateKey(log.dateKey);
    setDistillTitle(buildLessonTitleSuggestion(log));
    setDistillPillar('Atman');
  };

  const handleConfirmDistill = async (log: DailyLog) => {
    const cleanTitle = distillTitle.trim().slice(0, LIMITS.LESSON_TITLE_MAX);
    const insightParts = [
      log.eveningReflection.trim(),
      log.gratitude?.trim() ? `Gratitude: ${log.gratitude.trim()}` : '',
    ].filter(Boolean);
    const cleanInsight = insightParts.join('\n\n').slice(0, LIMITS.LESSON_INSIGHT_MAX);
    if (!cleanTitle || !cleanInsight) return;

    setDistillingDateKey(log.dateKey);
    setEditorError(null);
    try {
      await onDistillToLesson({
        title: cleanTitle,
        insight: cleanInsight,
        context: `Sandhya Chronicle · ${log.dateKey}`,
        sourceKind: 'reflection',
        pillar: distillPillar,
      });
      setDistilledDates((prev) => ({ ...prev, [log.dateKey]: true }));
      setDistillTargetDateKey(null);
    } catch (err) {
      setEditorError(
        err instanceof Error ? err.message : 'Unable to save lesson to Viveka.'
      );
    } finally {
      setDistillingDateKey(null);
    }
  };

  // --- Handlers: Mode 2 ---
  const shiftWeek = (deltaWeeks: number) => {
    const base = parseLocalDateKey(selectedWeekStartKey) ?? new Date();
    setSelectedWeekStartKey(addDaysDateKey(deltaWeeks * 7, base));
  };

  const cleanPrioritiesList = useMemo(
    () =>
      nextPriorities
        .map((p) => p.trim().slice(0, LIMITS.TASK_TITLE_MAX))
        .filter(Boolean)
        .slice(0, 5),
    [nextPriorities]
  );

  const handleAddPriority = () => {
    const trimmed = newPriorityInput.trim().slice(0, LIMITS.TASK_TITLE_MAX);
    if (!trimmed || nextPriorities.length >= 5) return;
    setNextPriorities((prev) => [...prev, trimmed]);
    setNewPriorityInput('');
  };

  const handleUpdatePriority = (idx: number, value: string) => {
    setNextPriorities((prev) => prev.map((item, i) => (i === idx ? value : item)));
  };

  const handleRemovePriority = (idx: number) => {
    setNextPriorities((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSaveWeekly = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSavingReview(true);
    setReviewError(null);
    setReviewFeedback(null);
    try {
      await onSaveWeeklyReview({
        weekStartKey: selectedWeekStartKey,
        wins: wins.trim().slice(0, LIMITS.WEEKLY_REVIEW_TEXT_MAX),
        frictions: frictions.trim().slice(0, LIMITS.WEEKLY_REVIEW_TEXT_MAX),
        nextPriorities: cleanPrioritiesList,
        aiSynthesis: aiSynthesis.trim() || undefined,
      });
      setReviewFeedback('Weekly review saved.');
    } catch (err) {
      setReviewError(
        err instanceof Error ? err.message : 'Unable to save weekly review.'
      );
    } finally {
      setSavingReview(false);
    }
  };

  const handleSynthesizeWithGemini = async () => {
    setSynthesizing(true);
    setReviewError(null);
    setReviewFeedback(null);
    try {
      const synthesis = await onSynthesizeWeek({
        weekStartKey: selectedWeekStartKey,
        reflections: weekTelemetry.weekReflections,
        completedTasks: weekTelemetry.completedTaskTitles,
        focusMinutes: weekTelemetry.focusMinutes,
        pillarBreakdown: weekTelemetry.pillarBreakdown,
      });
      setAiSynthesis(synthesis);
      await onSaveWeeklyReview({
        weekStartKey: selectedWeekStartKey,
        wins: wins.trim().slice(0, LIMITS.WEEKLY_REVIEW_TEXT_MAX),
        frictions: frictions.trim().slice(0, LIMITS.WEEKLY_REVIEW_TEXT_MAX),
        nextPriorities: cleanPrioritiesList,
        aiSynthesis: synthesis,
      });
      setReviewFeedback('Gemini synthesis generated and saved.');
    } catch (err) {
      setReviewError(
        err instanceof Error ? err.message : 'Unable to synthesize week with Gemini.'
      );
    } finally {
      setSynthesizing(false);
    }
  };

  const handleSeedTasks = async () => {
    if (cleanPrioritiesList.length === 0) return;
    setSeedingTasks(true);
    setReviewError(null);
    setSeededMessage(null);
    try {
      await onSeedWeeklyTasks(cleanPrioritiesList);
      setSeededMessage(
        `Seeded ${cleanPrioritiesList.length} ${cleanPrioritiesList.length === 1 ? 'priority' : 'priorities'} into next week's tasks.`
      );
    } catch (err) {
      setReviewError(
        err instanceof Error ? err.message : 'Unable to seed weekly tasks.'
      );
    } finally {
      setSeedingTasks(false);
    }
  };

  const handleDistillWeeklyToViveka = async () => {
    const body = aiSynthesis.trim() || wins.trim();
    if (!body) return;
    setDistillingWeekly(true);
    setReviewError(null);
    try {
      await onDistillToLesson({
        title: `Saptaha Manana · Week of ${formatShortDateKey(selectedWeekStartKey)}`,
        insight: body.slice(0, LIMITS.LESSON_INSIGHT_MAX),
        context: `Weekly Review · ${selectedWeekStartKey} to ${weekEndKey}`,
        sourceKind: 'reflection',
        pillar: weeklyDistillPillar,
      });
      setWeeklyDistilled(true);
    } catch (err) {
      setReviewError(
        err instanceof Error ? err.message : 'Unable to distill synthesis to Viveka.'
      );
    } finally {
      setDistillingWeekly(false);
    }
  };

  const yesterdayKey = useMemo(
    () => addDaysDateKey(-1, parseLocalDateKey(activeTodayKey) ?? new Date()),
    [activeTodayKey]
  );

  return (
    <div className="space-y-8 pb-12">
      {/* Header + Animated Mode Pill */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-[#5E635C]">
            <span>Daily Sandhya Chronicle &amp; Guided Weekly Review</span>
            {showDevanagari ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-devanagari text-[#A84B2F]">स्मृति</span>
              </>
            ) : null}
          </div>
          <h1 className="font-editorial text-3xl font-medium text-[#1E221F]">
            Journal &amp; Review
          </h1>
        </div>

        <div
          role="tablist"
          aria-label="Journal and Review Modes"
          className="inline-flex items-center gap-1 p-1 bg-[#EFEAE0] rounded-lg self-start md:self-auto"
        >
          <button
            type="button"
            role="tab"
            id="tab-journal-chronicle"
            aria-selected={mode === 'chronicle'}
            aria-controls="panel-journal-chronicle"
            onClick={() => setMode('chronicle')}
            className={`relative px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap active:scale-[0.96] ${
              mode === 'chronicle' ? 'text-[#1E221F]' : 'text-[#5E635C] hover:text-[#1E221F]'
            }`}
          >
            {mode === 'chronicle' ? (
              <motion.span
                layoutId="journal-mode-pill"
                transition={ARANYA_SPRING}
                className="absolute inset-0 bg-[#FFFDF9] rounded-md shadow-xs"
              />
            ) : null}
            <span className="relative z-10">Daily Chronicle</span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-journal-weekly"
            aria-selected={mode === 'weekly'}
            aria-controls="panel-journal-weekly"
            onClick={() => setMode('weekly')}
            className={`relative px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap active:scale-[0.96] ${
              mode === 'weekly' ? 'text-[#1E221F]' : 'text-[#5E635C] hover:text-[#1E221F]'
            }`}
          >
            {mode === 'weekly' ? (
              <motion.span
                layoutId="journal-mode-pill"
                transition={ARANYA_SPRING}
                className="absolute inset-0 bg-[#FFFDF9] rounded-md shadow-xs"
              />
            ) : null}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              <span>Weekly Review</span>
              <span className="text-[11px] text-[#A84B2F] font-normal">
                {showDevanagari ? 'सप्ताह मनन' : 'Saptaha Manana'}
              </span>
            </span>
          </button>
        </div>
      </div>

      {/* MODE 1: DAILY CHRONICLE & 28-DAY PILLAR HABIT MATRIX */}
      <AnimatePresence mode="wait" initial={false}>
        {mode === 'chronicle' ? (
          <motion.section
            key="chronicle"
            id="panel-journal-chronicle"
            role="tabpanel"
            aria-labelledby="tab-journal-chronicle"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: ARANYA_EASE }}
            className="space-y-6"
          >
            {/* 28-Day Rhythm Strip */}
            <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-6 space-y-5 shadow-2xs">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#2D4A3E]">
                    <BinduMark size={13} className="text-[#A84B2F]" />
                    <span>28-Day Rhythm Strip</span>
                    {showDevanagari ? (
                      <span className="font-devanagari text-[#A84B2F]/80">· नित्य साधना</span>
                    ) : null}
                  </div>
                  <p className="text-xs text-[#5E635C]">
                    Four-week cadence across your Life Pillars ending{' '}
                    <span className="tabular-nums-mono text-[#1E221F] font-medium">
                      {activeTodayKey}
                    </span>
                    . Click any cell to inspect or backfill that day.
                  </p>
                </div>

                {/* Telemetry Summary Pills */}
                <div className="grid grid-cols-3 gap-3">
                  <div className="bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl px-3.5 py-2.5">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#5E635C]">
                      <Flame className="w-3.5 h-3.5 text-[#A84B2F]" aria-hidden="true" />
                      <span>Sandhya Streak</span>
                    </div>
                    <p className="mt-1 text-lg font-medium text-[#1E221F] tabular-nums-mono">
                      {chronicleStats.streak}d
                    </p>
                    <p className="text-[11px] text-[#5E635C]">
                      {chronicleStats.todayPending ? 'Today open' : 'Consecutive days'}
                    </p>
                  </div>

                  <div className="bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl px-3.5 py-2.5">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#5E635C]">
                      <BookOpen className="w-3.5 h-3.5 text-[#2D4A3E]" aria-hidden="true" />
                      <span>Reflections</span>
                    </div>
                    <p className="mt-1 text-lg font-medium text-[#1E221F] tabular-nums-mono">
                      {chronicleStats.totalReflections}
                    </p>
                    <p className="text-[11px] text-[#5E635C]">Total logged</p>
                  </div>

                  <div className="bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl px-3.5 py-2.5">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#5E635C]">
                      <Clock className="w-3.5 h-3.5 text-[#2D4A3E]" aria-hidden="true" />
                      <span>7d Ekagrata</span>
                    </div>
                    <p className="mt-1 text-lg font-medium text-[#1E221F] tabular-nums-mono">
                      {formatDurationHours(chronicleStats.sevenDayFocusMins)}
                    </p>
                    <p className="text-[11px] text-[#5E635C] tabular-nums-mono">
                      {chronicleStats.sevenDayBlocks} blocks
                    </p>
                  </div>
                </div>
              </div>

              {/* 28-Day Habit Matrix */}
              {habits.length === 0 ? (
                <div className="rounded-xl bg-[#F7F4EC] border border-[#E2DBD0] p-5 text-center text-xs text-[#5E635C]">
                  No daily habits configured yet. Add habits on the Today sanctuary to track your 28-day rhythm here.
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="overflow-x-auto pb-1">
                    <div className="min-w-[680px] space-y-2">
                      {/* Matrix Header Dates */}
                      <div className="grid grid-cols-[minmax(190px,1.4fr)_1fr_56px] items-center gap-3 text-[11px] text-[#5E635C]">
                        <span className="font-medium">Habit &amp; Pillar</span>
                        <div className="flex items-center justify-between tabular-nums-mono">
                          <span>{last28Days[0]?.shortLabel}</span>
                          <span>{last28Days[13]?.shortLabel}</span>
                          <span className="text-[#2D4A3E] font-medium">
                            {last28Days[27]?.shortLabel} (Today)
                          </span>
                        </div>
                        <span className="text-right tabular-nums-mono">28d</span>
                      </div>

                      {/* Matrix Rows */}
                      {habits.map((habit) => {
                        const style = PILLAR_STYLES[habit.pillar];
                        let completedCount = 0;
                        for (const day of last28Days) {
                          if (logsByDate.get(day.dateKey)?.completedHabitIds?.includes(habit.id)) {
                            completedCount += 1;
                          }
                        }
                        const pct = Math.round((completedCount / 28) * 100);

                        return (
                          <div
                            key={habit.id}
                            className="grid grid-cols-[minmax(190px,1.4fr)_1fr_56px] items-center gap-3 py-1.5 border-t border-[#EFEAE0]"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`w-2.5 h-2.5 rounded-full shrink-0 ${style.dotClass}`}
                                aria-hidden="true"
                              />
                              <span className="text-xs font-medium text-[#1E221F] truncate">
                                {habit.label}
                              </span>
                              <span
                                className={`text-[10px] font-medium px-1.5 py-0.5 rounded-md shrink-0 ${style.badgeClass}`}
                              >
                                {habit.pillar}
                              </span>
                            </div>

                            <div
                              className="grid gap-1"
                              style={{ gridTemplateColumns: 'repeat(28, minmax(0, 1fr))' }}
                              role="group"
                              aria-label={`${habit.label} 28-day completion history`}
                            >
                              {last28Days.map((day) => {
                                const log = logsByDate.get(day.dateKey);
                                const completed = Boolean(
                                  log?.completedHabitIds?.includes(habit.id)
                                );
                                const statusLabel = completed ? 'Completed' : 'Not logged';
                                const cellAria = `${habit.label} (${habit.pillar}) on ${day.dateKey}: ${statusLabel}`;

                                return (
                                  <button
                                    key={day.dateKey}
                                    type="button"
                                    aria-label={cellAria}
                                    title={`${day.shortLabel} (${day.dateKey}) · ${habit.label}: ${statusLabel}`}
                                    onClick={() => setEditorDateKey(day.dateKey)}
                                    onMouseEnter={() =>
                                      setInspectedCell({
                                        habitLabel: habit.label,
                                        pillar: habit.pillar,
                                        dateKey: day.dateKey,
                                        completed,
                                      })
                                    }
                                    onFocus={() =>
                                      setInspectedCell({
                                        habitLabel: habit.label,
                                        pillar: habit.pillar,
                                        dateKey: day.dateKey,
                                        completed,
                                      })
                                    }
                                    onMouseLeave={() => setInspectedCell(null)}
                                    className={`h-5 w-full rounded-[4px] border flex items-center justify-center transition-transform focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#2D4A3E] active:scale-[0.96] ${
                                      completed
                                        ? style.cellClass
                                        : day.isToday
                                          ? 'bg-[#F7F4EC] border-[#A84B2F]/60 hover:border-[#2D4A3E]'
                                          : 'bg-[#F7F4EC] border-[#E2DBD0] hover:border-[#5E635C]'
                                    }`}
                                  >
                                    {completed ? (
                                      <Check className="w-2.5 h-2.5 stroke-[2.5]" aria-hidden="true" />
                                    ) : null}
                                  </button>
                                );
                              })}
                            </div>

                            <div className="text-right text-xs tabular-nums-mono text-[#5E635C]">
                              {pct}%
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Accessible live inspection readout for hovered/focused matrix cell */}
                  <div
                    aria-live="polite"
                    className="min-h-[20px] flex items-center justify-between text-[11px] text-[#5E635C]"
                  >
                    {inspectedCell ? (
                      <span>
                        <span className="font-medium text-[#1E221F]">
                          {inspectedCell.habitLabel}
                        </span>{' '}
                        ({inspectedCell.pillar}) ·{' '}
                        <span className="tabular-nums-mono">{inspectedCell.dateKey}</span> ·{' '}
                        <span
                          className={
                            inspectedCell.completed
                              ? 'text-[#2D4A3E] font-medium'
                              : 'text-[#5E635C]'
                          }
                        >
                          {inspectedCell.completed ? 'Completed' : 'Not logged'}
                        </span>
                      </span>
                    ) : (
                      <span>Hover or focus any square to inspect date &amp; status.</span>
                    )}
                    <span className="tabular-nums-mono hidden sm:inline">
                      {habits.length} active {habits.length === 1 ? 'habit' : 'habits'}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Backfill / Edit Any Day + Search */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left: Backfill / Edit Any Day Form */}
              <form
                onSubmit={handleSaveTopEditor}
                className="lg:col-span-5 bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-6 space-y-4 shadow-2xs"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-editorial text-xl font-medium text-[#1E221F]">
                      Log or Backfill Sandhya
                    </h2>
                    <p className="text-xs text-[#5E635C]">
                      Record or revise any day&apos;s evening reflection &amp; gratitude.
                    </p>
                  </div>
                  <Calendar className="w-4 h-4 text-[#A84B2F] shrink-0 mt-1" aria-hidden="true" />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="chronicle-date-input"
                      className="text-xs font-medium text-[#5E635C]"
                    >
                      Date
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditorDateKey(yesterdayKey)}
                        className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors ${
                          editorDateKey === yesterdayKey
                            ? 'bg-[#E5EFE9] text-[#2D4A3E]'
                            : 'bg-[#F7F4EC] text-[#5E635C] hover:text-[#1E221F]'
                        }`}
                      >
                        Yesterday
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditorDateKey(activeTodayKey)}
                        className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors ${
                          editorDateKey === activeTodayKey
                            ? 'bg-[#E5EFE9] text-[#2D4A3E]'
                            : 'bg-[#F7F4EC] text-[#5E635C] hover:text-[#1E221F]'
                        }`}
                      >
                        Today
                      </button>
                    </div>
                  </div>
                  <input
                    id="chronicle-date-input"
                    type="date"
                    value={editorDateKey}
                    onChange={(e) => {
                      if (e.target.value) setEditorDateKey(e.target.value);
                    }}
                    className="w-full px-3.5 py-2 text-sm tabular-nums-mono bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="chronicle-reflection-input"
                    className="block text-xs font-medium text-[#5E635C]"
                  >
                    Evening Reflection
                  </label>
                  <textarea
                    id="chronicle-reflection-input"
                    rows={4}
                    value={editorReflection}
                    onChange={(e) => setEditorReflection(e.target.value)}
                    maxLength={LIMITS.REFLECTION_MAX}
                    placeholder="What anchored your attention today? What friction or insight emerged?"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E] resize-y"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="chronicle-gratitude-input"
                    className="block text-xs font-medium text-[#5E635C]"
                  >
                    Gratitude / Steadiness (optional)
                  </label>
                  <input
                    id="chronicle-gratitude-input"
                    type="text"
                    value={editorGratitude}
                    onChange={(e) => setEditorGratitude(e.target.value)}
                    maxLength={LIMITS.GRATITUDE_MAX}
                    placeholder="One quiet moment worth honoring"
                    className="w-full px-3.5 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                  />
                </div>

                {editorError ? (
                  <p role="alert" className="text-xs text-[#B03A3A] bg-[#F6E9E4] px-3 py-2 rounded-lg">
                    {editorError}
                  </p>
                ) : null}

                {editorFeedback ? (
                  <p
                    aria-live="polite"
                    className="text-xs text-[#2D4A3E] bg-[#E5EFE9] px-3 py-2 rounded-lg"
                  >
                    {editorFeedback}
                  </p>
                ) : null}

                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="text-[11px] text-[#5E635C] tabular-nums-mono">
                    {selectedEditorLog ? 'Existing entry loaded' : 'New entry'}
                  </span>
                  <button
                    type="submit"
                    disabled={savingEditor || (!editorReflection.trim() && !editorGratitude.trim())}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors active:scale-[0.96] disabled:opacity-55 whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    {savingEditor ? 'Saving...' : 'Save Daily Entry'}
                  </button>
                </div>
              </form>

              {/* Right: Search + Reverse-Chronological Chronicle Cards */}
              <div className="lg:col-span-7 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h2 className="font-editorial text-xl font-medium text-[#1E221F]">
                    Chronicle Entries ({sortedFilteredLogs.length})
                  </h2>
                  <div className="relative w-full sm:w-64">
                    <label htmlFor="chronicle-search-input" className="sr-only">
                      Search daily reflections and gratitude
                    </label>
                    <Search
                      className="w-3.5 h-3.5 text-[#5E635C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="chronicle-search-input"
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search reflections, dates..."
                      className="w-full pl-8 pr-3 py-2 text-xs bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                    />
                  </div>
                </div>

                {sortedFilteredLogs.length === 0 ? (
                  <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-8 text-center space-y-2">
                    <p className="text-sm font-medium text-[#1E221F]">
                      {searchQuery.trim()
                        ? 'No chronicle entries match your search.'
                        : 'No Sandhya reflections logged yet.'}
                    </p>
                    <p className="text-xs text-[#5E635C]">
                      {searchQuery.trim()
                        ? 'Try another keyword or clear your search filter.'
                        : 'Use the Log or Backfill Sandhya form to record your first reflection.'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {sortedFilteredLogs.map((log) => {
                      const dayTasks = completedTasksByDate.get(log.dateKey) || [];
                      const dayBlocks = completedBlocksByDate.get(log.dateKey) || [];
                      const dayFocusMins = dayBlocks.reduce((sum, b) => sum + b.durationMins, 0);
                      const isEditingInline = inlineEditDateKey === log.dateKey;
                      const isDistillingInline = distillTargetDateKey === log.dateKey;
                      const wasDistilled = Boolean(distilledDates[log.dateKey]);
                      const hasContent =
                        log.eveningReflection.trim().length > 0 ||
                        (log.gratitude || '').trim().length > 0;

                      return (
                        <article
                          key={log.id || log.dateKey}
                          className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-5 space-y-3.5 shadow-2xs"
                        >
                          {/* Card Header */}
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="font-editorial text-lg font-medium text-[#1E221F]">
                                  {formatFullDateLabel(log.dateKey)}
                                </h3>
                                <span className="text-[11px] text-[#5E635C] tabular-nums-mono">
                                  {log.dateKey}
                                </span>
                                {log.dateKey === activeTodayKey ? (
                                  <span className="px-2 py-0.5 text-[10px] font-medium rounded-full bg-[#E5EFE9] text-[#2D4A3E]">
                                    Today
                                  </span>
                                ) : null}
                                {log.sandhyaCompleted ? (
                                  <span className="px-2 py-0.5 text-[10px] font-medium rounded-full bg-[#F6E9E4] text-[#A84B2F]">
                                    Sandhya Complete
                                  </span>
                                ) : null}
                              </div>

                              {/* Day telemetry summary */}
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5E635C] tabular-nums-mono">
                                <span>
                                  {(log.completedHabitIds || []).length}/{habits.length} habits
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {dayTasks.length} {dayTasks.length === 1 ? 'task' : 'tasks'} done
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {dayBlocks.length} focus {dayBlocks.length === 1 ? 'block' : 'blocks'}
                                  {dayFocusMins > 0 ? ` (${dayFocusMins}m)` : ''}
                                </span>
                              </div>
                            </div>

                            {/* Actions */}
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  isEditingInline
                                    ? setInlineEditDateKey(null)
                                    : openInlineCardEditor(log)
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1E221F] bg-[#F7F4EC] border border-[#E2DBD0] hover:border-[#2D4A3E] rounded-lg transition-colors active:scale-[0.96]"
                              >
                                <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                                {isEditingInline ? 'Close' : 'Edit'}
                              </button>

                              {hasContent ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    isDistillingInline
                                      ? setDistillTargetDateKey(null)
                                      : openDistillConfirm(log)
                                  }
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors active:scale-[0.96] ${
                                    wasDistilled
                                      ? 'bg-[#E5EFE9] text-[#2D4A3E]'
                                      : 'bg-[#F6E9E4] text-[#A84B2F] hover:bg-[#EEDCD5]'
                                  }`}
                                >
                                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                                  {wasDistilled ? 'Distilled' : 'Distill to Viveka'}
                                </button>
                              ) : null}
                            </div>
                          </div>

                          {/* Completed habits / tasks / blocks detail chips */}
                          {dayTasks.length > 0 || dayBlocks.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {dayTasks.slice(0, 4).map((t) => (
                                <span
                                  key={t.id}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-[#F7F4EC] border border-[#E2DBD0] rounded-md text-[#1E221F]"
                                >
                                  <Check className="w-3 h-3 text-[#2D4A3E]" aria-hidden="true" />
                                  <span className="truncate max-w-[180px]">{t.title}</span>
                                </span>
                              ))}
                              {dayTasks.length > 4 ? (
                                <span className="px-2 py-0.5 text-[11px] text-[#5E635C] tabular-nums-mono">
                                  +{dayTasks.length - 4} more tasks
                                </span>
                              ) : null}
                              {dayBlocks.slice(0, 3).map((b) => (
                                <span
                                  key={b.id}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-[#E5EFE9]/60 text-[#2D4A3E] rounded-md tabular-nums-mono"
                                >
                                  <Clock className="w-3 h-3" aria-hidden="true" />
                                  <span className="truncate max-w-[150px]">{b.title}</span>
                                  <span>({b.durationMins}m)</span>
                                </span>
                              ))}
                            </div>
                          ) : null}

                          {/* Inline Editor or Reflection Readout */}
                          {isEditingInline ? (
                            <form
                              onSubmit={(e) => handleSaveInlineCard(e, log.dateKey)}
                              className="bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl p-4 space-y-3"
                            >
                              <div className="space-y-1">
                                <label
                                  htmlFor={`inline-reflection-${log.dateKey}`}
                                  className="block text-xs font-medium text-[#5E635C]"
                                >
                                  Reflection
                                </label>
                                <textarea
                                  id={`inline-reflection-${log.dateKey}`}
                                  rows={3}
                                  value={inlineReflection}
                                  onChange={(e) => setInlineReflection(e.target.value)}
                                  maxLength={LIMITS.REFLECTION_MAX}
                                  className="w-full px-3 py-2 text-sm bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                                />
                              </div>
                              <div className="space-y-1">
                                <label
                                  htmlFor={`inline-gratitude-${log.dateKey}`}
                                  className="block text-xs font-medium text-[#5E635C]"
                                >
                                  Gratitude
                                </label>
                                <input
                                  id={`inline-gratitude-${log.dateKey}`}
                                  type="text"
                                  value={inlineGratitude}
                                  onChange={(e) => setInlineGratitude(e.target.value)}
                                  maxLength={LIMITS.GRATITUDE_MAX}
                                  className="w-full px-3 py-2 text-sm bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                                />
                              </div>
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setInlineEditDateKey(null)}
                                  className="px-3 py-1.5 text-xs font-medium text-[#5E635C] hover:text-[#1E221F] rounded-lg"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="submit"
                                  disabled={savingInline}
                                  className="px-3.5 py-1.5 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors active:scale-[0.96] disabled:opacity-60"
                                >
                                  {savingInline ? 'Saving...' : 'Save Changes'}
                                </button>
                              </div>
                            </form>
                          ) : (
                            <div className="space-y-2 text-sm text-[#1E221F]">
                              {log.eveningReflection.trim() ? (
                                <p className="whitespace-pre-wrap leading-relaxed">
                                  {log.eveningReflection}
                                </p>
                              ) : (
                                <p className="text-xs italic text-[#5E635C]">
                                  No evening reflection text recorded for this day.
                                </p>
                              )}
                              {log.gratitude?.trim() ? (
                                <div className="pt-2 border-t border-[#EFEAE0] text-xs text-[#5E635C]">
                                  <span className="font-medium text-[#2D4A3E]">Gratitude: </span>
                                  <span>{log.gratitude}</span>
                                </div>
                              ) : null}
                            </div>
                          )}

                          {/* Inline Quick Distill-to-Viveka Confirm */}
                          {isDistillingInline ? (
                            <div className="bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl p-4 space-y-3">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-medium text-[#2D4A3E]">
                                  Distill reflection to Viveka Life Lessons
                                </p>
                                <button
                                  type="button"
                                  onClick={() => setDistillTargetDateKey(null)}
                                  aria-label="Cancel distill to Viveka"
                                  className="p-1 text-[#5E635C] hover:text-[#1E221F] rounded-md"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                <div className="sm:col-span-2">
                                  <label
                                    htmlFor={`distill-title-${log.dateKey}`}
                                    className="sr-only"
                                  >
                                    Lesson title
                                  </label>
                                  <input
                                    id={`distill-title-${log.dateKey}`}
                                    type="text"
                                    value={distillTitle}
                                    onChange={(e) => setDistillTitle(e.target.value)}
                                    maxLength={LIMITS.LESSON_TITLE_MAX}
                                    placeholder="Life Lesson title"
                                    className="w-full px-3 py-2 text-xs bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                                  />
                                </div>
                                <div>
                                  <label
                                    htmlFor={`distill-pillar-${log.dateKey}`}
                                    className="sr-only"
                                  >
                                    Life Pillar
                                  </label>
                                  <select
                                    id={`distill-pillar-${log.dateKey}`}
                                    value={distillPillar}
                                    onChange={(e) => setDistillPillar(e.target.value as LifePillar)}
                                    className="w-full px-3 py-2 text-xs bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                                  >
                                    {LIFE_PILLARS.map((p) => (
                                      <option key={p.id} value={p.id}>
                                        {p.id}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </div>

                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setDistillTargetDateKey(null)}
                                  className="px-3 py-1.5 text-xs font-medium text-[#5E635C] hover:text-[#1E221F]"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    distillingDateKey === log.dateKey || !distillTitle.trim()
                                  }
                                  onClick={() => void handleConfirmDistill(log)}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors active:scale-[0.96] disabled:opacity-60"
                                >
                                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                                  {distillingDateKey === log.dateKey
                                    ? 'Saving...'
                                    : 'Confirm & Save'}
                                </button>
                              </div>
                            </div>
                          ) : null}
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </motion.section>
        ) : (
          /* MODE 2: GUIDED WEEKLY REVIEW (SAPTAHA MANANA) */
          <motion.section
            key="weekly"
            id="panel-journal-weekly"
            role="tabpanel"
            aria-labelledby="tab-journal-weekly"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: ARANYA_EASE }}
            className="space-y-6"
          >
            {/* Week Selector Bar */}
            <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 text-xs text-[#A84B2F] font-medium">
                  <span>Saptaha Manana</span>
                  {showDevanagari ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-devanagari">सप्ताह मनन</span>
                    </>
                  ) : null}
                  {selectedWeekStartKey === currentMondayKey ? (
                    <span className="px-2 py-0.5 text-[10px] rounded-full bg-[#E5EFE9] text-[#2D4A3E]">
                      Current Week
                    </span>
                  ) : null}
                </div>
                <h2 className="font-editorial text-2xl font-medium text-[#1E221F]">
                  {formatWeekRangeLabel(selectedWeekStartKey)}
                </h2>
                <p className="text-xs text-[#5E635C] tabular-nums-mono">
                  Monday {selectedWeekStartKey} to Sunday {weekEndKey}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => shiftWeek(-1)}
                  aria-label="Previous week"
                  className="inline-flex items-center justify-center w-9 h-9 bg-[#F7F4EC] border border-[#E2DBD0] hover:border-[#2D4A3E] text-[#1E221F] rounded-lg transition-colors active:scale-[0.96]"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedWeekStartKey(currentMondayKey)}
                  disabled={selectedWeekStartKey === currentMondayKey}
                  className="px-3.5 py-2 text-xs font-medium bg-[#F7F4EC] border border-[#E2DBD0] hover:border-[#2D4A3E] text-[#1E221F] rounded-lg transition-colors active:scale-[0.96] disabled:opacity-50 whitespace-nowrap"
                >
                  Current Week
                </button>
                <button
                  type="button"
                  onClick={() => shiftWeek(1)}
                  aria-label="Next week"
                  className="inline-flex items-center justify-center w-9 h-9 bg-[#F7F4EC] border border-[#E2DBD0] hover:border-[#2D4A3E] text-[#1E221F] rounded-lg transition-colors active:scale-[0.96]"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Week Telemetry Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-4 space-y-1 shadow-2xs">
                <p className="text-xs text-[#5E635C]">Focus Minutes</p>
                <p className="text-2xl font-medium text-[#1E221F] tabular-nums-mono">
                  {weekTelemetry.focusMinutes}m
                </p>
                <p className="text-[11px] text-[#5E635C] tabular-nums-mono">
                  {formatDurationHours(weekTelemetry.focusMinutes)} ·{' '}
                  {weekTelemetry.focusBlockCount} blocks
                </p>
              </div>

              <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-4 space-y-1 shadow-2xs">
                <p className="text-xs text-[#5E635C]">Completed Tasks</p>
                <p className="text-2xl font-medium text-[#1E221F] tabular-nums-mono">
                  {weekTelemetry.completedTaskTitles.length}
                </p>
                <p className="text-[11px] text-[#5E635C]">Finished in 7-day window</p>
              </div>

              <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-4 space-y-1 shadow-2xs">
                <p className="text-xs text-[#5E635C]">Sandhya Logs</p>
                <p className="text-2xl font-medium text-[#1E221F] tabular-nums-mono">
                  {weekTelemetry.sandhyaLogsCount} / 7
                </p>
                <p className="text-[11px] text-[#5E635C]">Evening reflections recorded</p>
              </div>

              <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-4 space-y-1 shadow-2xs">
                <p className="text-xs text-[#5E635C]">Habit Adherence</p>
                <p className="text-2xl font-medium text-[#2D4A3E] tabular-nums-mono">
                  {weekTelemetry.habitAdherencePct}%
                </p>
                <p className="text-[11px] text-[#5E635C] tabular-nums-mono">
                  {weekTelemetry.completedHabitChecks} / {weekTelemetry.expectedHabitChecks} checks
                </p>
              </div>
            </div>

            {/* Structured Review Form + Week Reflections Sidebar */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left: Structured Weekly Review Form & Gemini Synthesis */}
              <div className="lg:col-span-7 space-y-6">
                <form
                  onSubmit={handleSaveWeekly}
                  className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-6 space-y-5 shadow-2xs"
                >
                  <div className="space-y-1">
                    <h3 className="font-editorial text-xl font-medium text-[#1E221F]">
                      Guided Reflection &amp; Next Priorities
                    </h3>
                    <p className="text-xs text-[#5E635C]">
                      Distill what moved forward, where attention drifted, and the 3–5 commitments for next week.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="weekly-wins-input"
                      className="block text-xs font-medium text-[#2D4A3E]"
                    >
                      Wins &amp; Momentum
                    </label>
                    <textarea
                      id="weekly-wins-input"
                      rows={3}
                      value={wins}
                      onChange={(e) => setWins(e.target.value)}
                      maxLength={LIMITS.WEEKLY_REVIEW_TEXT_MAX}
                      placeholder="Key milestones shipped, steady deep-work rhythms, or breakthroughs..."
                      className="w-full px-3.5 py-2.5 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E] resize-y"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="weekly-frictions-input"
                      className="block text-xs font-medium text-[#A84B2F]"
                    >
                      Frictions &amp; Attention Drift
                    </label>
                    <textarea
                      id="weekly-frictions-input"
                      rows={3}
                      value={frictions}
                      onChange={(e) => setFrictions(e.target.value)}
                      maxLength={LIMITS.WEEKLY_REVIEW_TEXT_MAX}
                      placeholder="Where did scope creep, fatigue, or unscheduled interruptions pull you off-center?"
                      className="w-full px-3.5 py-2.5 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E] resize-y"
                    />
                  </div>

                  {/* Next Week's Top 3-5 Priorities */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="weekly-new-priority-input"
                        className="text-xs font-medium text-[#1E221F]"
                      >
                        Next Week&apos;s Top 3–5 Priorities
                      </label>
                      <span className="text-[11px] text-[#5E635C] tabular-nums-mono">
                        {nextPriorities.length} / 5
                      </span>
                    </div>

                    {nextPriorities.length > 0 ? (
                      <ul className="space-y-2">
                        {nextPriorities.map((priority, idx) => (
                          <li key={idx} className="flex items-center gap-2">
                            <span className="w-5 text-xs font-medium text-[#5E635C] tabular-nums-mono text-center shrink-0">
                              {idx + 1}.
                            </span>
                            <input
                              type="text"
                              aria-label={`Priority ${idx + 1}`}
                              value={priority}
                              onChange={(e) => handleUpdatePriority(idx, e.target.value)}
                              maxLength={LIMITS.TASK_TITLE_MAX}
                              className="flex-1 px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                            />
                            <button
                              type="button"
                              onClick={() => handleRemovePriority(idx)}
                              aria-label={`Remove priority ${idx + 1}`}
                              className="p-2 text-[#5E635C] hover:text-[#B03A3A] hover:bg-[#F6E9E4] rounded-lg transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    {nextPriorities.length < 5 ? (
                      <div className="flex items-center gap-2">
                        <input
                          id="weekly-new-priority-input"
                          type="text"
                          value={newPriorityInput}
                          onChange={(e) => setNewPriorityInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddPriority();
                            }
                          }}
                          maxLength={LIMITS.TASK_TITLE_MAX}
                          placeholder="Add a clear outcome for next week..."
                          className="flex-1 px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                        />
                        <button
                          type="button"
                          onClick={handleAddPriority}
                          disabled={!newPriorityInput.trim()}
                          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-[#2D4A3E] bg-[#E5EFE9] hover:bg-[#D5E6DC] rounded-lg transition-colors active:scale-[0.96] disabled:opacity-50 whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          Add
                        </button>
                      </div>
                    ) : null}
                  </div>

                  {reviewError ? (
                    <p role="alert" className="text-xs text-[#B03A3A] bg-[#F6E9E4] px-3 py-2 rounded-lg">
                      {reviewError}
                    </p>
                  ) : null}

                  {reviewFeedback ? (
                    <p
                      aria-live="polite"
                      className="text-xs text-[#2D4A3E] bg-[#E5EFE9] px-3 py-2 rounded-lg"
                    >
                      {reviewFeedback}
                    </p>
                  ) : null}

                  {seededMessage ? (
                    <p
                      aria-live="polite"
                      className="text-xs text-[#2D4A3E] bg-[#E5EFE9] px-3 py-2 rounded-lg"
                    >
                      {seededMessage}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EFEAE0]">
                    <button
                      type="button"
                      onClick={() => void handleSeedTasks()}
                      disabled={seedingTasks || cleanPrioritiesList.length === 0}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1E221F] bg-[#F7F4EC] border border-[#E2DBD0] hover:border-[#2D4A3E] rounded-lg transition-colors active:scale-[0.96] disabled:opacity-50 whitespace-nowrap"
                    >
                      <ListPlus className="w-3.5 h-3.5 text-[#2D4A3E]" aria-hidden="true" />
                      {seedingTasks
                        ? 'Seeding...'
                        : "Seed Priorities to Next Week's Tasks"}
                    </button>

                    <button
                      type="submit"
                      disabled={savingReview}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors active:scale-[0.96] disabled:opacity-60 whitespace-nowrap"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      {savingReview ? 'Saving...' : 'Save Weekly Review'}
                    </button>
                  </div>
                </form>

                {/* Gemini Weekly Synthesis Card */}
                <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-6 space-y-4 shadow-2xs">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <h3 className="font-editorial text-xl font-medium text-[#1E221F]">
                        Gemini Weekly Synthesis
                      </h3>
                      <p className="text-xs text-[#5E635C]">
                        Weaves your reflections, completed tasks, focus minutes, and pillar balance.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleSynthesizeWithGemini()}
                      disabled={synthesizing}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#FFFDF9] bg-[#A84B2F] hover:bg-[#8E3E25] rounded-lg transition-colors active:scale-[0.96] disabled:opacity-60 whitespace-nowrap self-start sm:self-auto"
                    >
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      {synthesizing ? 'Synthesizing...' : 'Synthesize Week with Gemini'}
                    </button>
                  </div>

                  {aiSynthesis.trim() ? (
                    <div className="bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl p-4">
                      <RichMarkdown>{aiSynthesis}</RichMarkdown>
                    </div>
                  ) : (
                    <div className="bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl p-4 text-xs text-[#5E635C]">
                      Generate a synthesis to uncover patterns across your week&apos;s Sandhya entries and deep work blocks.
                    </div>
                  )}

                  {aiSynthesis.trim() || wins.trim() ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="flex items-center gap-2">
                        <label
                          htmlFor="weekly-distill-pillar"
                          className="text-xs text-[#5E635C]"
                        >
                          Pillar
                        </label>
                        <select
                          id="weekly-distill-pillar"
                          value={weeklyDistillPillar}
                          onChange={(e) => {
                            setWeeklyDistillPillar(e.target.value as LifePillar);
                            setWeeklyDistilled(false);
                          }}
                          className="px-2.5 py-1.5 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                        >
                          {LIFE_PILLARS.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.id}
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleDistillWeeklyToViveka()}
                        disabled={distillingWeekly}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors active:scale-[0.96] disabled:opacity-60 whitespace-nowrap ${
                          weeklyDistilled
                            ? 'bg-[#E5EFE9] text-[#2D4A3E]'
                            : 'bg-[#F6E9E4] text-[#A84B2F] hover:bg-[#EEDCD5]'
                        }`}
                      >
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        {distillingWeekly
                          ? 'Saving to Viveka...'
                          : weeklyDistilled
                            ? 'Saved to Viveka'
                            : 'Distill Synthesis to Viveka'}
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Right: Week's Reflections & Activity Context */}
              <aside className="lg:col-span-5 bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-6 space-y-4 shadow-2xs">
                <div className="space-y-1">
                  <h3 className="font-editorial text-xl font-medium text-[#1E221F]">
                    Week&apos;s Reflections
                  </h3>
                  <p className="text-xs text-[#5E635C]">
                    Review daily Sandhya notes and completed work from this 7-day arc.
                  </p>
                </div>

                {/* Pillar activity summary */}
                <div className="flex flex-wrap gap-1.5">
                  {LIFE_PILLARS.map((p) => {
                    const mins = weekTelemetry.pillarBreakdown[p.id] || 0;
                    const style = PILLAR_STYLES[p.id];
                    return (
                      <span
                        key={p.id}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-full ${style.badgeClass}`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${style.dotClass}`}
                          aria-hidden="true"
                        />
                        <span>{p.id}</span>
                        <span className="tabular-nums-mono opacity-80">{mins}m</span>
                      </span>
                    );
                  })}
                </div>

                <LotusDivider />

                {weekTelemetry.weekLogs.length === 0 ? (
                  <div className="py-6 text-center space-y-1">
                    <p className="text-sm text-[#5E635C]">
                      No daily logs recorded during this week.
                    </p>
                    <p className="text-xs text-[#5E635C]">
                      Switch to Daily Chronicle to backfill entries for these dates.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3 max-h-[560px] overflow-y-auto pr-1">
                    {weekTelemetry.weekLogs.map((log) => (
                      <div
                        key={log.dateKey}
                        className="bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-[#1E221F]">
                            {formatFullDateLabel(log.dateKey)}
                          </span>
                          <span className="text-[11px] text-[#5E635C] tabular-nums-mono">
                            {(log.completedHabitIds || []).length}/{habits.length} habits
                          </span>
                        </div>
                        {log.eveningReflection.trim() ? (
                          <p className="text-xs text-[#1E221F] leading-relaxed whitespace-pre-wrap">
                            {log.eveningReflection}
                          </p>
                        ) : (
                          <p className="text-xs italic text-[#5E635C]">
                            Habits logged without written reflection.
                          </p>
                        )}
                        {log.gratitude?.trim() ? (
                          <p className="text-[11px] text-[#5E635C]">
                            <span className="font-medium text-[#2D4A3E]">Gratitude: </span>
                            {log.gratitude}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}

                {weekTelemetry.completedTaskTitles.length > 0 ? (
                  <div className="pt-2 border-t border-[#EFEAE0] space-y-2">
                    <p className="text-xs font-medium text-[#5E635C]">
                      Completed Tasks ({weekTelemetry.completedTaskTitles.length})
                    </p>
                    <ul className="space-y-1 max-h-40 overflow-y-auto pr-1">
                      {weekTelemetry.completedTaskTitles.map((title, idx) => (
                        <li
                          key={`${title}-${idx}`}
                          className="flex items-start gap-1.5 text-xs text-[#1E221F]"
                        >
                          <Check
                            className="w-3.5 h-3.5 text-[#2D4A3E] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span>{title}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </aside>
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
