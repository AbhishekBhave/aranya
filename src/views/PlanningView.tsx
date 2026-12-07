import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, GripVertical, Play, Plus, Trash2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  LIFE_PILLARS,
  type CourseItem,
  type ExternalEvent,
  type FocusBlock,
  type GoalItem,
  type GoalMilestone,
  type LifePillar,
  type TaskItem,
} from '../types/aranya';
import { addDaysDateKey, getTodayKey, makeSafeId } from '../lib/firestore';
import {
  formatShortDateKey,
  getTaskBoardDayKey,
  getTaskOverdueDays,
  isTaskOverdue,
  normalizeDateKey,
  parseLocalDateKey,
} from '../lib/taskRollover';
import { TaskEditModal } from '../components/TaskEditModal';
import { computeEventDurationMins, DrishtiCompass } from '../components/dynamics/DrishtiCompass';

interface PlanningViewProps {
  showDevanagari: boolean;
  todayKey?: string;
  tasks: TaskItem[];
  focusBlocks: FocusBlock[];
  goals: GoalItem[];
  courses: CourseItem[];
  externalEvents: ExternalEvent[];
  onToggleTask: (task: TaskItem) => Promise<void>;
  onScheduleTaskDay: (taskId: string, dayKey: string) => Promise<void>;
  onUpdateTask: (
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
  ) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onCreateGoal: (input: {
    title: string;
    description?: string;
    horizon: 'quarterly' | 'yearly';
    pillar: LifePillar;
    targetDate?: string;
    targetFocusBlocks: number;
  }) => Promise<void>;
  onUpdateGoalMilestones: (
    goalId: string,
    milestones: GoalMilestone[],
    status: GoalItem['status']
  ) => Promise<void>;
  onIncrementGoalEffort: (goal: GoalItem) => Promise<void>;
  onDeleteGoal: (goalId: string) => Promise<void>;
  onStartFocusForGoal: (goal: GoalItem) => void;
}

type HorizonTab = 'weekly' | 'quarterly' | 'yearly';

export function PlanningView({
  showDevanagari,
  todayKey: todayKeyProp,
  tasks,
  focusBlocks,
  goals,
  courses,
  externalEvents,
  onToggleTask,
  onScheduleTaskDay,
  onUpdateTask,
  onDeleteTask,
  onCreateGoal,
  onUpdateGoalMilestones,
  onIncrementGoalEffort,
  onDeleteGoal,
  onStartFocusForGoal,
}: PlanningViewProps) {
  const [tab, setTab] = useState<HorizonTab>('quarterly');
  const [selectedPillar, setSelectedPillar] = useState<LifePillar | 'All'>('All');
  const [milestoneInputs, setMilestoneInputs] = useState<Record<string, string>>({});
  const [showNewGoal, setShowNewGoal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPillar, setNewPillar] = useState<LifePillar>('Vidya');
  const [newTargetBlocks, setNewTargetBlocks] = useState(24);
  const [newTargetDate, setNewTargetDate] = useState('');
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverDayKey, setDragOverDayKey] = useState<string | null>(null);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [highlightedGoalId, setHighlightedGoalId] = useState<string | null>(null);
  const [focusedDayKey, setFocusedDayKey] = useState<string | null>(null);

  const activeTodayKey = todayKeyProp || getTodayKey();

  // Rolling 7 days for Weekly Board (re-syncs automatically at 12:00 AM)
  const weekDays = useMemo(() => {
    const today = parseLocalDateKey(activeTodayKey) ?? new Date();
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      const key = addDaysDateKey(i, today);
      return {
        key,
        weekday: d.toLocaleDateString('en-US', { weekday: 'short' }),
        dayNum: d.getDate(),
        isToday: key === activeTodayKey,
      };
    });
  }, [activeTodayKey]);

  const overdueTaskCount = useMemo(
    () => tasks.filter((t) => isTaskOverdue(t, activeTodayKey)).length,
    [tasks, activeTodayKey]
  );

  const quarterlyGoals = useMemo(
    () =>
      goals.filter(
        (g) =>
          g.horizon === 'quarterly' &&
          (selectedPillar === 'All' || g.pillar === selectedPillar)
      ),
    [goals, selectedPillar]
  );

  const yearlyGoals = useMemo(
    () => goals.filter((g) => g.horizon === 'yearly'),
    [goals]
  );

  const handleCreateGoalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await onCreateGoal({
      title: newTitle.trim(),
      description: newDesc.trim() || undefined,
      horizon: tab === 'yearly' ? 'yearly' : 'quarterly',
      pillar: newPillar,
      targetDate: newTargetDate || undefined,
      targetFocusBlocks: newTargetBlocks,
    });
    setNewTitle('');
    setNewDesc('');
    setNewTargetDate('');
    setShowNewGoal(false);
  };

  const handleAddMilestone = async (goal: GoalItem) => {
    const text = (milestoneInputs[goal.id] || '').trim();
    if (!text) return;
    const next: GoalMilestone[] = [
      ...goal.milestones,
      { id: makeSafeId('ms'), title: text.slice(0, 160), completed: false },
    ];
    await onUpdateGoalMilestones(goal.id, next, goal.status);
    setMilestoneInputs((prev) => ({ ...prev, [goal.id]: '' }));
  };

  const handleToggleMilestone = async (goal: GoalItem, msId: string) => {
    const next = goal.milestones.map((m) =>
      m.id === msId ? { ...m, completed: !m.completed } : m
    );
    const allDone = next.length > 0 && next.every((m) => m.completed);
    await onUpdateGoalMilestones(goal.id, next, allDone ? 'completed' : 'active');
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-[#5E635C]">
            <span>Multi-Horizon Alignment</span>
            {showDevanagari && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-devanagari text-[#A84B2F]">दृष्टि</span>
              </>
            )}
          </div>
          <h1 className="font-editorial text-3xl font-medium text-[#1E221F]">Planning</h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#EFEAE0] rounded-lg">
            {(
              [
                { id: 'weekly', label: 'Weekly Board' },
                { id: 'quarterly', label: 'Quarterly (90-Day)' },
                { id: 'yearly', label: 'Yearly Vision' },
              ] as { id: HorizonTab; label: string }[]
            ).map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => setTab(h.id)}
                className={`relative px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  tab === h.id ? 'text-[#1E221F]' : 'text-[#5E635C] hover:text-[#1E221F]'
                }`}
              >
                {tab === h.id && (
                  <motion.span
                    layoutId="planning-tab-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 bg-[#FFFDF9] rounded-md shadow-xs"
                  />
                )}
                <span className="relative z-10">{h.label}</span>
              </button>
            ))}
          </div>

          {tab !== 'weekly' && (
            <button
              type="button"
              onClick={() => setShowNewGoal((s) => !s)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              New {tab === 'yearly' ? 'Vision Goal' : 'Quarterly Objective'}
            </button>
          )}
        </div>
      </div>

      {/* Interactive Concentric Tree-Ring Horizon & Pillar Astrolabe */}
      <DrishtiCompass
        tab={tab}
        selectedPillar={selectedPillar}
        highlightedGoalId={highlightedGoalId}
        showDevanagari={showDevanagari}
        weekDays={weekDays}
        tasks={tasks}
        focusBlocks={focusBlocks}
        goals={goals}
        externalEvents={externalEvents}
        onSelectTab={setTab}
        onSelectPillar={setSelectedPillar}
        onHighlightGoal={setHighlightedGoalId}
        onFocusDayKey={(dayKey) => {
          setFocusedDayKey(dayKey);
          window.setTimeout(() => {
            setFocusedDayKey((cur) => (cur === dayKey ? null : cur));
          }, 2200);
        }}
        onSeedObjectiveForPillar={(pillar) => {
          setNewPillar(pillar);
          if (tab === 'weekly') setTab('quarterly');
          setShowNewGoal(true);
        }}
        onLinkTaskToGoal={(taskId, goalId) => {
          void onUpdateTask(taskId, { goalId });
        }}
      />

      {/* Inline New Goal Composer */}
      {showNewGoal && tab !== 'weekly' && (
        <form
          onSubmit={handleCreateGoalSubmit}
          className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-6 space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                Objective Title
              </label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g., Master Distributed Systems & ship consensus project"
                maxLength={200}
                className="w-full px-3.5 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E635C] mb-1.5">Life Pillar</label>
              <select
                value={newPillar}
                onChange={(e) => setNewPillar(e.target.value as LifePillar)}
                className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
              >
                {LIFE_PILLARS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id} — {p.subtitle.split(',')[0]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                Target Effort Blocks (Nishkama Karma)
              </label>
              <input
                type="number"
                min={1}
                max={500}
                value={newTargetBlocks}
                onChange={(e) => setNewTargetBlocks(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm tabular-nums-mono bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                Target Date (optional)
              </label>
              <input
                type="date"
                value={newTargetDate}
                onChange={(e) => setNewTargetDate(e.target.value)}
                className="w-full px-3 py-2 text-sm tabular-nums-mono bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                Notes / Intent
              </label>
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Why this matters..."
                className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewGoal(false)}
              className="px-4 py-2 text-xs font-medium text-[#5E635C] hover:text-[#1E221F] rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg"
            >
              Create Objective
            </button>
          </div>
        </form>
      )}

      {/* TAB 1: Weekly Rolling 7-Day Capacity Board */}
      {tab === 'weekly' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5E635C]">
            <span>
              Drag any task across days to update its due date · Click a task to edit details · Completed tasks clear at 12:00 AM the next day
            </span>
            {overdueTaskCount > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FDF2F2] border border-[#E8B4B4] text-[#B03A3A] font-medium">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                {overdueTaskCount} overdue {overdueTaskCount === 1 ? 'assignment' : 'assignments'} moved to today
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3">
            {weekDays.map((day) => {
              const dayTasks = tasks
                .filter((t) => getTaskBoardDayKey(t, activeTodayKey) === day.key)
                .sort((a, b) => {
                  const aOverdue = isTaskOverdue(a, activeTodayKey) ? 0 : 1;
                  const bOverdue = isTaskOverdue(b, activeTodayKey) ? 0 : 1;
                  if (aOverdue !== bOverdue) return aOverdue - bOverdue;
                  if (a.status !== b.status) return a.status === 'todo' ? -1 : 1;
                  return 0;
                });
              const dayBlocks = focusBlocks.filter(
                (b) => b.dateKey === day.key && b.status !== 'cancelled'
              );
              const dayEvents = externalEvents.filter(
                (e) => e.startIso.slice(0, 10) === day.key
              );
              const plannedMins = dayBlocks.reduce((acc, b) => acc + b.durationMins, 0);
              const eventMins = dayEvents.reduce((acc, ev) => acc + computeEventDurationMins(ev), 0);
              const totalDayMins = plannedMins + eventMins;
              const sapPct = Math.min(100, Math.round((totalDayMins / 360) * 100));
              const overCapacity = totalDayMins > 360;
              const isDropTarget = dragOverDayKey === day.key;
              const isFocusedDay = focusedDayKey === day.key;

              return (
                <div
                  key={day.key}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverDayKey !== day.key) setDragOverDayKey(day.key);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDragOverDayKey((prev) => (prev === day.key ? null : prev));
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const droppedId = e.dataTransfer.getData('text/plain') || draggedTaskId;
                    setDragOverDayKey(null);
                    setDraggedTaskId(null);
                    if (droppedId) {
                      void onScheduleTaskDay(droppedId, day.key);
                    }
                  }}
                  className={`bg-[#FFFDF9] border rounded-xl p-4 flex flex-col gap-3 min-h-[280px] transition-colors duration-150 ${
                    isDropTarget
                      ? 'border-[#2D4A3E] ring-2 ring-[#2D4A3E]/25 bg-[#E5EFE9]/35'
                      : isFocusedDay
                        ? 'border-[#A84B2F] ring-2 ring-[#A84B2F]/25 bg-[#F6E9E4]/25'
                        : day.isToday
                          ? 'border-[#2D4A3E]'
                          : 'border-[#E2DBD0]'
                  }`}
                >
                  <div className="space-y-2 border-b border-[#EFEAE0] pb-2.5">
                    <div className="flex items-baseline justify-between">
                      <div>
                        <p className="text-xs text-[#5E635C]">{day.weekday}</p>
                        <p className="text-lg font-medium tabular-nums-mono text-[#1E221F]">
                          {day.dayNum}
                        </p>
                      </div>
                      <span
                        className={`text-[11px] tabular-nums-mono font-medium ${
                          overCapacity ? 'text-[#A84B2F]' : 'text-[#5E635C]'
                        }`}
                        title="Scheduled Focus Blocks + Timed Calendar Events vs. 6.0h sustainable daily budget"
                      >
                        {Math.round((totalDayMins / 60) * 10) / 10}h / 6h
                      </span>
                    </div>
                    {/* Botanical Sap Capacity Gauge */}
                    <div className="h-1.5 bg-[#EFEAE0] rounded-full overflow-hidden">
                      <div
                        style={{ width: `${sapPct}%` }}
                        className={`h-full rounded-full transition-[width] duration-300 ${
                          overCapacity
                            ? 'bg-[#A84B2F]'
                            : sapPct >= 75
                              ? 'bg-[#C2851E]'
                              : 'bg-[#2D4A3E]'
                        }`}
                      />
                    </div>
                  </div>

                  <div className="space-y-2 flex-1">
                    {dayEvents.map((ev) => (
                      <div key={`${ev.source}-${ev.id}`} className="text-xs text-[#5E635C] py-1">
                        <p className="font-medium text-[#1E221F] truncate">{ev.title}</p>
                        <p className="tabular-nums-mono">
                          {ev.allDay ? 'All day' : ev.startIso.slice(11, 16)} · {ev.source.split('-')[0]}
                        </p>
                      </div>
                    ))}

                    {dayBlocks.map((b) => (
                      <div
                        key={b.id}
                        className="p-2 bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg text-xs"
                      >
                        <p className="font-medium text-[#A84B2F] tabular-nums-mono">
                          {b.startTime} · {b.durationMins}m
                        </p>
                        <p className="text-[#1E221F] truncate mt-0.5">{b.title}</p>
                      </div>
                    ))}

                    {dayTasks.map((t) => {
                      const isGoalMatch = Boolean(highlightedGoalId && t.goalId === highlightedGoalId);
                      const isPillarDimmed = selectedPillar !== 'All' && t.pillar !== selectedPillar;
                      const overdue = isTaskOverdue(t, activeTodayKey);
                      const overdueDays = overdue ? getTaskOverdueDays(t, activeTodayKey) : 0;
                      const originDueKey = normalizeDateKey(t.dueDate) || normalizeDateKey(t.scheduledDay);
                      return (
                      <div
                        key={t.id}
                        draggable
                        onDragStart={(e) => {
                          setDraggedTaskId(t.id);
                          e.dataTransfer.setData('text/plain', t.id);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragEnd={() => {
                          setDraggedTaskId(null);
                          setDragOverDayKey(null);
                        }}
                        className={`group flex items-start gap-1.5 p-1.5 rounded-lg border transition-colors cursor-grab active:cursor-grabbing ${
                          draggedTaskId === t.id
                            ? 'opacity-45 border-dashed border-[#2D4A3E] bg-[#F7F4EC]'
                            : overdue
                              ? 'border-[#E5A9A9] bg-[#FDF2F2]/85 hover:border-[#C53030]/60'
                              : isGoalMatch
                                ? 'border-[#A84B2F] bg-[#F6E9E4]/65 ring-1 ring-[#A84B2F]/25'
                                : 'border-transparent hover:border-[#E2DBD0] hover:bg-[#F7F4EC]'
                        } ${isPillarDimmed && !isGoalMatch ? 'opacity-40' : ''}`}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void onToggleTask(t);
                          }}
                          aria-label={t.status === 'done' ? 'Reopen task' : 'Complete task'}
                          className={`mt-0.5 w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 transition-colors ${
                            t.status === 'done'
                              ? 'bg-[#2D4A3E] border-[#2D4A3E] text-[#FFFDF9]'
                              : overdue
                                ? 'border-[#C53030] hover:bg-[#FEE2E2]'
                                : 'border-[#C5BDB0] hover:border-[#2D4A3E]'
                          }`}
                        >
                          {t.status === 'done' && <Check className="w-2.5 h-2.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingTask(t)}
                          className="flex-1 text-left text-xs min-w-0"
                        >
                          <span
                            className={`flex items-start gap-1 leading-snug ${
                              t.status === 'done'
                                ? 'line-through text-[#5E635C]'
                                : overdue
                                  ? 'text-[#7F1D1D] font-medium'
                                  : 'text-[#1E221F] group-hover:text-[#2D4A3E]'
                            }`}
                          >
                            {overdue && (
                              <AlertTriangle
                                className="w-3.5 h-3.5 text-[#DC2626] shrink-0 mt-0.5"
                                aria-label="Overdue assignment"
                              />
                            )}
                            <span className="min-w-0 break-words">{t.title}</span>
                          </span>
                          <span className="flex flex-wrap items-center gap-1 mt-0.5 text-[10px] text-[#5E635C]">
                            <span>{t.pillar}</span>
                            {overdue && (
                              <span
                                className="inline-flex items-center px-1.5 py-0.2 rounded bg-[#FEE2E2] text-[#B91C1C] font-medium tabular-nums-mono"
                                title={`${overdueDays} day${overdueDays === 1 ? '' : 's'} overdue${originDueKey ? ` (originally due ${formatShortDateKey(originDueKey)})` : ''}`}
                              >
                                Overdue{originDueKey ? ` · ${formatShortDateKey(originDueKey)}` : ''}
                              </span>
                            )}
                          </span>
                        </button>
                        <GripVertical className="w-3 h-3 text-[#C5BDB0] opacity-0 group-hover:opacity-100 shrink-0 mt-0.5 transition-opacity" />
                      </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Unscheduled Week / Backlog Tasks to assign to a day */}
          <section className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-6 space-y-3">
            <h2 className="font-editorial text-lg font-medium">Unscheduled This Week & Backlog</h2>
            <div className="divide-y divide-[#EFEAE0]">
              {tasks
                .filter((t) => t.status === 'todo' && !t.scheduledDay && !t.dueDate && t.horizon !== 'today')
                .map((task) => (
                  <div
                    key={task.id}
                    draggable
                    onDragStart={(e) => {
                      setDraggedTaskId(task.id);
                      e.dataTransfer.setData('text/plain', task.id);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragEnd={() => {
                      setDraggedTaskId(null);
                      setDragOverDayKey(null);
                    }}
                    className="py-2.5 px-2 -mx-2 rounded-lg flex flex-wrap items-center justify-between gap-3 hover:bg-[#F7F4EC] transition-colors cursor-grab active:cursor-grabbing"
                  >
                    <button
                      type="button"
                      onClick={() => setEditingTask(task)}
                      className="min-w-0 text-left flex items-center gap-2.5 flex-1"
                    >
                      <GripVertical className="w-3.5 h-3.5 text-[#C5BDB0] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm text-[#1E221F] hover:text-[#2D4A3E] truncate">
                          {task.title}
                        </p>
                        <p className="text-xs text-[#5E635C]">
                          {task.pillar} · {task.horizon}
                        </p>
                      </div>
                    </button>
                    <select
                      value=""
                      onChange={(e) => {
                        if (e.target.value) void onScheduleTaskDay(task.id, e.target.value);
                      }}
                      className="px-2.5 py-1.5 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
                    >
                      <option value="">Assign to day...</option>
                      {weekDays.map((d) => (
                        <option key={d.key} value={d.key}>
                          {d.weekday} {d.dayNum}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              {tasks.filter((t) => t.status === 'todo' && !t.scheduledDay && !t.dueDate && t.horizon !== 'today')
                .length === 0 && (
                <p className="text-sm text-[#5E635C] py-3">
                  All active tasks are scheduled. Add tasks to Backlog or This Week via + Quick Add.
                </p>
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: Quarterly Objectives with Nishkama Karma Dual Tracking */}
      {tab === 'quarterly' && (
        <div className="space-y-5">
          {/* Pillar filter */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(['All', ...LIFE_PILLARS.map((p) => p.id)] as (LifePillar | 'All')[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setSelectedPillar(p)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  selectedPillar === p
                    ? 'bg-[#2D4A3E] text-[#FFFDF9]'
                    : 'bg-[#EFEAE0] text-[#5E635C] hover:text-[#1E221F]'
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          {quarterlyGoals.length === 0 ? (
            <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-10 text-center space-y-3">
              <h2 className="font-editorial text-xl font-medium">No quarterly objectives yet</h2>
              <p className="text-sm text-[#5E635C] max-w-md mx-auto">
                Define 90-day objectives to track Outcome Milestones alongside steady Effort Rhythm (deep work blocks logged).
              </p>
              <button
                type="button"
                onClick={() => setShowNewGoal(true)}
                className="px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg"
              >
                Add First Quarterly Objective
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {quarterlyGoals.map((goal) => {
                const doneMilestones = goal.milestones.filter((m) => m.completed).length;
                const totalMilestones = goal.milestones.length;
                const effortPct = Math.min(
                  100,
                  Math.round(
                    (goal.completedFocusBlocks / Math.max(1, goal.targetFocusBlocks)) * 100
                  )
                );
                const outcomePct =
                  totalMilestones > 0 ? Math.round((doneMilestones / totalMilestones) * 100) : 0;
                const linkedTasksCount = tasks.filter(
                  (t) => t.goalId === goal.id && t.status === 'todo'
                ).length;

                return (
                  <div
                    key={goal.id}
                    className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-6 space-y-5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <p className="text-xs text-[#5E635C] tabular-nums-mono">
                          {goal.pillar}
                          {goal.targetDate ? ` · Target ${goal.targetDate}` : ''}
                          {linkedTasksCount > 0 ? ` · ${linkedTasksCount} open tasks` : ''}
                        </p>
                        <h3 className="font-editorial text-xl font-medium text-[#1E221F]">
                          {goal.title}
                        </h3>
                        {goal.description && (
                          <p className="text-sm text-[#5E635C]">{goal.description}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void onDeleteGoal(goal.id)}
                        aria-label="Delete objective"
                        className="p-1.5 text-[#5E635C] hover:text-[#B03A3A] rounded-md"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Nishkama Karma Dual Meters: Effort vs Outcome */}
                    <div className="grid grid-cols-2 gap-4 py-3 border-y border-[#EFEAE0]">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-[#A84B2F] font-medium">Effort Rhythm</span>
                          <span className="tabular-nums-mono text-[#1E221F]">
                            {goal.completedFocusBlocks} / {goal.targetFocusBlocks} blocks
                          </span>
                        </div>
                        <div className="h-1.5 bg-[#EFEAE0] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#A84B2F] transition-all"
                            style={{ width: `${effortPct}%` }}
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-[#2D4A3E] font-medium">Outcome Milestones</span>
                          <span className="tabular-nums-mono text-[#1E221F]">
                            {doneMilestones} / {totalMilestones}
                          </span>
                        </div>
                        <div className="h-1.5 bg-[#EFEAE0] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#2D4A3E] transition-all"
                            style={{ width: `${outcomePct}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Milestones Checklist */}
                    <div className="space-y-2">
                      {goal.milestones.map((ms) => (
                        <button
                          key={ms.id}
                          type="button"
                          onClick={() => void handleToggleMilestone(goal, ms.id)}
                          className="w-full text-left flex items-center gap-2.5 text-sm py-1 group"
                        >
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              ms.completed
                                ? 'bg-[#2D4A3E] border-[#2D4A3E] text-[#FFFDF9]'
                                : 'border-[#C5BDB0] group-hover:border-[#2D4A3E]'
                            }`}
                          >
                            {ms.completed && <Check className="w-3 h-3" />}
                          </span>
                          <span
                            className={
                              ms.completed ? 'line-through text-[#5E635C]' : 'text-[#1E221F]'
                            }
                          >
                            {ms.title}
                          </span>
                        </button>
                      ))}

                      <div className="flex items-center gap-2 pt-2">
                        <input
                          type="text"
                          value={milestoneInputs[goal.id] || ''}
                          onChange={(e) =>
                            setMilestoneInputs((prev) => ({ ...prev, [goal.id]: e.target.value }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleAddMilestone(goal);
                            }
                          }}
                          placeholder="Add an outcome milestone..."
                          className="flex-1 px-3 py-1.5 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddMilestone(goal)}
                          className="px-3 py-1.5 text-xs font-medium text-[#1E221F] bg-[#EFEAE0] hover:bg-[#E2DBD0] rounded-lg whitespace-nowrap"
                        >
                          Add
                        </button>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center justify-between pt-2 border-t border-[#EFEAE0]">
                      <button
                        type="button"
                        onClick={() => onStartFocusForGoal(goal)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2D4A3E] hover:text-[#223A30]"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Launch Ekagrata Block
                      </button>
                      <button
                        type="button"
                        onClick={() => void onIncrementGoalEffort(goal)}
                        className="text-xs text-[#5E635C] hover:text-[#A84B2F] tabular-nums-mono"
                      >
                        + Log 1 Effort Block
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Yearly Vision across Five Life Pillars */}
      {tab === 'yearly' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {LIFE_PILLARS.map((pillar) => {
            const pillarGoals = yearlyGoals.filter((g) => g.pillar === pillar.id);
            const pillarQuarterly = goals.filter(
              (g) => g.horizon === 'quarterly' && g.pillar === pillar.id
            );

            return (
              <div
                key={pillar.id}
                className={`bg-[#FFFDF9] border rounded-xl p-6 flex flex-col justify-between gap-4 transition-colors ${
                  selectedPillar === pillar.id
                    ? 'border-[#2D4A3E] ring-2 ring-[#2D4A3E]/20'
                    : 'border-[#E2DBD0]'
                }`}
              >
                <div className="space-y-3">
                  <div className="space-y-1 border-b border-[#EFEAE0] pb-3">
                    <div className="flex items-baseline justify-between">
                      <h2 className="font-editorial text-xl font-medium text-[#1E221F]">
                        {pillar.id}
                      </h2>
                      {showDevanagari && (
                        <span className="font-devanagari text-sm text-[#A84B2F]">
                          {pillar.devanagari}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#5E635C]">{pillar.subtitle}</p>
                  </div>

                  {pillarGoals.length === 0 ? (
                    <p className="text-xs text-[#5E635C] py-2">
                      No yearly compass goals set for {pillar.id} yet.
                    </p>
                  ) : (
                    <ul className="space-y-2.5">
                      {pillarGoals.map((g) => (
                        <li
                          key={g.id}
                          className="flex items-start justify-between gap-2 text-sm text-[#1E221F]"
                        >
                          <div>
                            <p className="font-medium leading-snug">{g.title}</p>
                            {g.description && (
                              <p className="text-xs text-[#5E635C] mt-0.5">{g.description}</p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => void onDeleteGoal(g.id)}
                            aria-label="Remove vision goal"
                            className="p-1 text-[#5E635C] hover:text-[#B03A3A]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-[#EFEAE0] text-xs text-[#5E635C]">
                  <span className="tabular-nums-mono">
                    {pillarQuarterly.length} active 90-day objectives
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setNewPillar(pillar.id);
                      setShowNewGoal(true);
                    }}
                    className="text-[#2D4A3E] font-medium hover:underline whitespace-nowrap"
                  >
                    + Add Vision
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <AnimatePresence>
        {editingTask && (
          <TaskEditModal
            task={editingTask}
            goals={goals}
            courses={courses}
            onSave={onUpdateTask}
            onDelete={onDeleteTask}
            onClose={() => setEditingTask(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
