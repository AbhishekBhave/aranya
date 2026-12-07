import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Flame,
  Pin,
  PinOff,
  Play,
  Plus,
  Send,
  Sparkles,
  Sun,
  Sunset,
  X,
} from 'lucide-react';
import type {
  CourseItem,
  DailyLog,
  ExternalEvent,
  ExternalTask,
  ExternalTriageItem,
  FocusBlock,
  GoalItem,
  ImportedEvent,
  LifeLesson,
  LifePillar,
  PendingConfirmation,
  TaskItem,
  UserProfile,
} from '../types/aranya';
import { AnimatePresence, motion } from 'motion/react';
import { getTodayKey, UPANISHADIC_REFLECTIONS } from '../lib/firestore';
import {
  formatShortDateKey,
  getTaskBoardDayKey,
  isTaskOverdue,
  normalizeDateKey,
  parseLocalDateKey,
} from '../lib/taskRollover';
import { BinduMark, LotusDivider } from '../components/SacredMotifs';
import { ARANYA_EASE } from '../components/MotionPrimitives';
import { TaskEditModal } from '../components/TaskEditModal';
import { CanopyEntranceOverlay, TodayCanopySanctuaryBar } from '../components/dynamics/CanopyThreshold';
import { SolarDayArc } from '../components/dynamics/SolarDayArc';

interface TodayViewProps {
  profile: UserProfile | null;
  todayKey?: string;
  todayLog?: DailyLog;
  tasks: TaskItem[];
  focusBlocks: FocusBlock[];
  goals: GoalItem[];
  courses: CourseItem[];
  lifeLessons: LifeLesson[];
  importedEvents: ImportedEvent[];
  externalEvents: ExternalEvent[];
  externalTasks: ExternalTask[];
  externalTriage: ExternalTriageItem[];
  googleConnected: boolean;
  powerAutomateTodoConfigured?: boolean;
  powerAutomateCalendarConfigured?: boolean;
  isSyncingExternal: boolean;
  onToggleBannerCollapse: () => Promise<void>;
  onToggleHabit: (habitId: string) => Promise<void>;
  onToggleSankalpa: (taskId: string) => Promise<void>;
  onTogglePersonalTask: (task: TaskItem) => Promise<void>;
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
  onQuickAddTask: (title: string, pillar: LifePillar) => Promise<void>;
  onQuickAddFocusBlock: (title: string, startTime: string, durationMins: number) => Promise<void>;
  onPushBlockToGoogleCal: (block: FocusBlock) => void;
  onPushBlockToOutlookCal?: (block: FocusBlock) => void;
  onPushTaskToMicrosoftTodo?: (task: TaskItem) => void;
  onLaunchFocusBlock: (block: FocusBlock) => void;
  onStartQuickFocusForTask: (task: TaskItem) => void;
  onPromoteExternalTask: (ext: ExternalTask, pinAsSankalpa?: boolean) => Promise<void>;
  onToggleExternalTask: (ext: ExternalTask) => void;
  onPromoteTriageToTask: (item: ExternalTriageItem) => Promise<void>;
  onPromoteTriageToNote: (item: ExternalTriageItem) => Promise<void>;
  onReleaseTriage: (itemId: string) => Promise<void>;
  onOpenSandhya: () => void;
  onRequestConfirm?: (conf: PendingConfirmation) => void;
}

type TaskSourceFilter = 'all' | 'personal' | 'google-tasks' | 'microsoft-todo' | 'canvas';

export function TodayView({
  profile,
  todayKey: todayKeyProp,
  todayLog,
  tasks,
  focusBlocks,
  goals,
  courses,
  lifeLessons,
  importedEvents,
  externalEvents,
  externalTasks,
  externalTriage,
  googleConnected,
  powerAutomateTodoConfigured = false,
  powerAutomateCalendarConfigured = false,
  isSyncingExternal,
  onToggleBannerCollapse,
  onToggleHabit,
  onToggleSankalpa,
  onTogglePersonalTask,
  onUpdateTask,
  onDeleteTask,
  onQuickAddTask,
  onQuickAddFocusBlock,
  onPushBlockToGoogleCal,
  onPushBlockToOutlookCal,
  onPushTaskToMicrosoftTodo,
  onLaunchFocusBlock,
  onStartQuickFocusForTask,
  onPromoteExternalTask,
  onToggleExternalTask,
  onPromoteTriageToTask,
  onPromoteTriageToNote,
  onReleaseTriage,
  onOpenSandhya,
}: TodayViewProps) {
  const todayKey = todayKeyProp || getTodayKey();
  const showDevanagari = profile?.showDevanagari ?? true;
  const bannerCollapsed = profile?.morningBannerCollapsed ?? false;

  const [sourceFilter, setSourceFilter] = useState<TaskSourceFilter>('all');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskPillar, setNewTaskPillar] = useState<LifePillar>('Vidya');
  const [showBlockForm, setShowBlockForm] = useState(false);
  const [blockTitle, setBlockTitle] = useState('');
  const [blockStart, setBlockStart] = useState('09:30');
  const [blockDuration, setBlockDuration] = useState(90);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [canopyVeilActive, setCanopyVeilActive] = useState(false);
  const [replayCanopyCount, setReplayCanopyCount] = useState(0);
  const taskQueueRef = useRef<HTMLElement | null>(null);
  const blockInputRef = useRef<HTMLInputElement | null>(null);

  const formattedDate = useMemo(() => {
    const d = parseLocalDateKey(todayKey) ?? new Date();
    return d.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    });
  }, [todayKey]);

  // Select today's morning reflection: prioritize pinned/due Life Lessons, fallback to Upanishadic wisdom
  const morningReflection = useMemo(() => {
    const pinnedOrDue = lifeLessons.find(
      (l) => l.pinned || l.nextRevisitAt <= todayKey
    );
    if (pinnedOrDue) {
      return {
        label: `Viveka · ${pinnedOrDue.pillar}`,
        title: pinnedOrDue.title,
        text: pinnedOrDue.insight,
      };
    }
    const dayIdx = new Date().getDate() % UPANISHADIC_REFLECTIONS.length;
    const item = UPANISHADIC_REFLECTIONS[dayIdx];
    return {
      label: showDevanagari ? item.sanskrit : 'Morning Reflection',
      title: item.title,
      text: item.text,
    };
  }, [lifeLessons, todayKey, showDevanagari]);

  const sankalpaIds = profile?.sankalpaIds || [];
  const sankalpaTasks = useMemo(
    () =>
      sankalpaIds
        .map((id) => tasks.find((t) => t.id === id))
        .filter((t): t is TaskItem => Boolean(t)),
    [sankalpaIds, tasks]
  );

  // Unified schedule for today: Focus blocks + Google/Outlook/Canvas events + imported ICS events
  const todayFocusBlocks = useMemo(
    () =>
      focusBlocks
        .filter((b) => b.dateKey === todayKey && b.status !== 'cancelled')
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [focusBlocks, todayKey]
  );

  const todayTimelineEvents = useMemo(() => {
    const combined: ExternalEvent[] = [
      ...externalEvents,
      ...importedEvents.map<ExternalEvent>((ev) => ({
        id: ev.id,
        source: 'ics',
        title: ev.title,
        startIso: ev.startIso,
        endIso: ev.endIso,
        location: ev.location,
      })),
    ];
    return combined
      .filter((ev) => ev.startIso.slice(0, 10) === todayKey)
      .sort((a, b) => a.startIso.localeCompare(b.startIso));
  }, [externalEvents, importedEvents, todayKey]);

  const todayFocusMinutes = useMemo(
    () =>
      todayFocusBlocks
        .filter((b) => b.status === 'completed')
        .reduce((acc, b) => acc + b.durationMins, 0),
    [todayFocusBlocks]
  );

  // Filter tasks cleanly
  const personalTodayTasks = useMemo(
    () =>
      tasks
        .filter(
          (t) =>
            t.horizon === 'today' ||
            getTaskBoardDayKey(t, todayKey) === todayKey ||
            sankalpaIds.includes(t.id)
        )
        .sort((a, b) => {
          const aOverdue = isTaskOverdue(a, todayKey) ? 0 : 1;
          const bOverdue = isTaskOverdue(b, todayKey) ? 0 : 1;
          if (aOverdue !== bOverdue) return aOverdue - bOverdue;
          return a.status === b.status ? 0 : a.status === 'todo' ? -1 : 1;
        }),
    [tasks, todayKey, sankalpaIds]
  );

  const releasedSet = useMemo(
    () => new Set(profile?.releasedTriageIds || []),
    [profile?.releasedTriageIds]
  );

  const visibleTriage = useMemo(
    () => externalTriage.filter((item) => !releasedSet.has(`${item.source}:${item.id}`)),
    [externalTriage, releasedSet]
  );

  const filteredExternalTasks = useMemo(() => {
    if (sourceFilter === 'personal') return [];
    if (sourceFilter === 'all') return externalTasks;
    return externalTasks.filter((t) => t.source === sourceFilter);
  }, [externalTasks, sourceFilter]);

  const showPersonalTasks = sourceFilter === 'all' || sourceFilter === 'personal';

  const handleTaskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    await onQuickAddTask(newTaskTitle.trim(), newTaskPillar);
    setNewTaskTitle('');
  };

  const handleBlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blockTitle.trim()) return;
    await onQuickAddFocusBlock(blockTitle.trim(), blockStart, blockDuration);
    setBlockTitle('');
    setShowBlockForm(false);
  };

  const formatTimeShort = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
    } catch {
      return '';
    }
  };

  const formatSourceLabel = (source: string) => {
    if (source === 'google-calendar') return 'Google Calendar';
    if (source === 'outlook-calendar') return 'Outlook';
    if (source === 'google-tasks') return 'Google Tasks';
    if (source === 'microsoft-todo') return 'Microsoft To-Do';
    if (source === 'gmail') return 'Gmail';
    if (source === 'outlook-mail') return 'Outlook Mail';
    if (source === 'canvas') return 'Canvas';
    if (source === 'ics') return 'Imported ICS';
    return source;
  };

  const habits = profile?.habits || [];
  const completedHabits = new Set(todayLog?.completedHabitIds || []);

  return (
    <div className="space-y-8 pb-12">
      {/* Once-per-session Parting Sacred Peepal & Banyan Canopy Entrance */}
      <CanopyEntranceOverlay
        variant="home"
        reflectionTitle={morningReflection.title}
        reflectionLabel={morningReflection.label}
        sankalpaDoneCount={sankalpaTasks.filter((t) => t.status === 'done').length}
        sankalpaTotalCount={Math.max(sankalpaTasks.length, 3)}
        forceReplayCounter={replayCanopyCount}
      />

      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-[#5E635C]">
            <span className="tabular-nums-mono">{formattedDate}</span>
            {showDevanagari && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-devanagari text-[#A84B2F]">संकल्प</span>
              </>
            )}
          </div>
          <h1 className="font-editorial text-3xl font-medium tracking-tight text-[#1E221F]">
            Today
          </h1>
        </div>

        <div className="flex items-center gap-6 text-xs text-[#5E635C]">
          <div>
            <span className="text-[#1E221F] font-medium tabular-nums-mono">
              {sankalpaTasks.filter((t) => t.status === 'done').length} / {Math.max(sankalpaTasks.length, 3)}
            </span>{' '}
            Sankalpas
          </div>
          <span aria-hidden="true" className="text-[#E2DBD0]">|</span>
          <div>
            <span className="text-[#1E221F] font-medium tabular-nums-mono">
              {Math.round((todayFocusMinutes / 60) * 10) / 10}h
            </span>{' '}
            deep work logged
          </div>
          <button
            type="button"
            onClick={onOpenSandhya}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A84B2F] bg-[#FFFDF9] border border-[#E2DBD0] hover:bg-[#F6E9E4]/60 rounded-lg transition-colors whitespace-nowrap"
          >
            <Sunset className="w-3.5 h-3.5" />
            {todayLog?.sandhyaCompleted ? 'Sandhya Complete' : 'Evening Sandhya'}
          </button>
        </div>
      </div>

      {/* Docked Canopy Threshold Bar + Sanctuary Veil Shutter + 3 Sankalpa Stem Buds */}
      <TodayCanopySanctuaryBar
        sankalpaTasks={sankalpaTasks}
        veilActive={canopyVeilActive}
        showDevanagari={showDevanagari}
        onToggleVeil={() => setCanopyVeilActive((v) => !v)}
        onReplayEntrance={() => setReplayCanopyCount((c) => c + 1)}
        onFocusSankalpa={onStartQuickFocusForTask}
        onScrollToTasks={() => {
          if (canopyVeilActive) setCanopyVeilActive(false);
          window.setTimeout(() => {
            taskQueueRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 80);
        }}
      />

      {/* Collapsible Morning Orientation Banner */}
      <section className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-5 md:p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="flex items-center gap-2 text-xs text-[#A84B2F]">
              <Sun className="w-3.5 h-3.5" />
              <span className="font-medium">{morningReflection.label}</span>
            </div>
            <h2 className="font-editorial text-lg font-medium text-[#1E221F]">
              {morningReflection.title}
            </h2>
            {!bannerCollapsed && (
              <p className="text-sm text-[#5E635C] leading-relaxed">{morningReflection.text}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => void onToggleBannerCollapse()}
            className="inline-flex items-center gap-1 text-xs text-[#5E635C] hover:text-[#1E221F] px-2 py-1 rounded-md hover:bg-[#EFEAE0] transition-colors whitespace-nowrap shrink-0"
          >
            {bannerCollapsed ? (
              <>
                Expand <ChevronDown className="w-3.5 h-3.5" />
              </>
            ) : (
              <>
                Fold <ChevronUp className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        </div>

        {!bannerCollapsed && habits.length > 0 && (
          <div className="pt-3 border-t border-[#E2DBD0] flex flex-wrap items-center gap-x-6 gap-y-2.5">
            <span className="text-xs font-medium text-[#5E635C]">Daily Rhythm</span>
            {habits.map((h) => {
              const done = completedHabits.has(h.id);
              return (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => void onToggleHabit(h.id)}
                  className="inline-flex items-center gap-2 text-sm text-left group whitespace-nowrap"
                >
                  <span
                    className={`w-4 h-4 rounded flex items-center justify-center border transition-colors ${
                      done
                        ? 'bg-[#2D4A3E] border-[#2D4A3E] text-[#FFFDF9]'
                        : 'border-[#C9C1B3] bg-[#F7F4EC] group-hover:border-[#2D4A3E]'
                    }`}
                  >
                    {done && <Check className="w-3 h-3" />}
                  </span>
                  <span className={done ? 'line-through text-[#5E635C]' : 'text-[#1E221F]'}>
                    {h.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Sankalpa — 3 Daily Intentions */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BinduMark size={16} className="text-[#A84B2F]" />
            <h2 className="font-editorial text-xl font-medium text-[#1E221F]">
              Today&apos;s Sankalpas
            </h2>
            <span className="text-xs text-[#5E635C]">
              · Up to 3 deliberate commitments that define a complete day
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[0, 1, 2].map((slotIdx) => {
            const item = sankalpaTasks[slotIdx];
            if (!item) {
              return (
                <div
                  key={slotIdx}
                  className="bg-[#EFEAE0]/55 border border-dashed border-[#D6CEC1] rounded-xl p-5 flex flex-col justify-between min-h-[112px]"
                >
                  <span className="text-xs tabular-nums-mono text-[#5E635C]">
                    0{slotIdx + 1}. Open Sankalpa
                  </span>
                  <p className="text-xs text-[#5E635C]">
                    Pin any task below or promote a Canvas / To-Do item into this slot.
                  </p>
                </div>
              );
            }

            const linkedCourse = courses.find((c) => c.id === item.courseId);
            return (
              <div
                key={item.id}
                className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-5 flex flex-col justify-between gap-4 min-h-[112px]"
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => void onTogglePersonalTask(item)}
                    aria-label={item.status === 'done' ? 'Reopen Sankalpa' : 'Complete Sankalpa'}
                    className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                      item.status === 'done'
                        ? 'bg-[#2D4A3E] border-[#2D4A3E] text-[#FFFDF9]'
                        : 'border-[#A84B2F] hover:bg-[#F6E9E4]'
                    }`}
                  >
                    {item.status === 'done' && <Check className="w-3.5 h-3.5" />}
                  </button>
                  <div className="min-w-0 flex-1 space-y-1">
                    <p
                      className={`text-sm font-medium leading-snug ${
                        item.status === 'done' ? 'line-through text-[#5E635C]' : 'text-[#1E221F]'
                      }`}
                    >
                      {item.title}
                    </p>
                    <p className="text-xs text-[#5E635C] truncate">
                      {item.pillar}
                      {linkedCourse ? ` · ${linkedCourse.code || linkedCourse.title}` : ''}
                      {item.externalRef ? ` · ${formatSourceLabel(item.externalRef.source)}` : ''}
                      {item.focusMinutesLogged > 0 ? ` · ${item.focusMinutesLogged}m focused` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-[#EFEAE0]">
                  <button
                    type="button"
                    onClick={() => onStartQuickFocusForTask(item)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2D4A3E] hover:text-[#223A30] whitespace-nowrap"
                  >
                    <Play className="w-3 h-3" />
                    Focus Block
                  </button>
                  <button
                    type="button"
                    onClick={() => void onToggleSankalpa(item.id)}
                    className="inline-flex items-center gap-1 text-xs text-[#5E635C] hover:text-[#1E221F] whitespace-nowrap"
                  >
                    <PinOff className="w-3 h-3" />
                    Release Slot
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Main Two-Column Cockpit (tucked away when Canopy Sanctuary Veil is drawn) */}
      <AnimatePresence initial={false}>
      {!canopyVeilActive && (
      <motion.div
        key="today-cockpit"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 10 }}
        transition={{ duration: 0.26, ease: ARANYA_EASE }}
        className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
      >
        {/* Left Column: Unified Schedule & Deep Work Blocks */}
        <section className="lg:col-span-5 bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-editorial text-xl font-medium">Schedule & Focus Blocks</h2>
              <p className="text-xs text-[#5E635C]">
                Google Calendar · Outlook · Canvas · Ekagrata blocks
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowBlockForm((s) => !s)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#2D4A3E] bg-[#E5EFE9] hover:bg-[#D5E6DC] rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Schedule Block
            </button>
          </div>

          {/* Interactive Surya-Patha Solar Day-Arc & Clearing Finder */}
          <SolarDayArc
            focusBlocks={todayFocusBlocks}
            timelineEvents={todayTimelineEvents}
            onSelectClearing={(startHHMM, suggestedMins) => {
              setBlockStart(startHHMM);
              setBlockDuration(suggestedMins);
              setShowBlockForm(true);
              window.setTimeout(() => blockInputRef.current?.focus(), 60);
            }}
          />

          {showBlockForm && (
            <form
              onSubmit={handleBlockSubmit}
              className="p-4 bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg space-y-3"
            >
              <input
                ref={blockInputRef}
                type="text"
                required
                value={blockTitle}
                onChange={(e) => setBlockTitle(e.target.value)}
                placeholder="Deep work block intention..."
                maxLength={200}
                className="w-full px-3 py-2 text-sm bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
              />
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="time"
                  value={blockStart}
                  onChange={(e) => setBlockStart(e.target.value)}
                  className="px-3 py-1.5 text-xs tabular-nums-mono bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg"
                />
                <div className="flex items-center gap-1 bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg px-2.5 py-1.5">
                  <input
                    type="number"
                    min={5}
                    max={240}
                    step={5}
                    value={blockDuration}
                    onChange={(e) => setBlockDuration(Math.max(5, Math.min(240, Number(e.target.value) || 5)))}
                    aria-label="Focus block duration in minutes"
                    className="w-12 text-xs tabular-nums-mono bg-transparent focus:outline-none text-[#1E221F]"
                  />
                  <span className="text-[11px] text-[#5E635C]">min</span>
                </div>
                <button
                  type="submit"
                  className="ml-auto px-3.5 py-1.5 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg whitespace-nowrap"
                >
                  Add Block
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[25, 45, 60, 90, 120].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setBlockDuration(mins)}
                    className={`px-2 py-0.5 text-[11px] tabular-nums-mono rounded-md border transition-colors ${
                      blockDuration === mins
                        ? 'bg-[#2D4A3E] text-[#FFFDF9] border-[#2D4A3E]'
                        : 'bg-[#FFFDF9] text-[#5E635C] border-[#E2DBD0] hover:border-[#2D4A3E]'
                    }`}
                  >
                    {mins}m
                  </button>
                ))}
              </div>
            </form>
          )}

          {/* Deep Work Focus Blocks */}
          <div className="space-y-2.5">
            {todayFocusBlocks.map((block) => (
              <div
                key={block.id}
                className="flex items-center justify-between gap-3 py-3 px-3.5 bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-[#A84B2F] tabular-nums-mono">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>{block.startTime}</span>
                    <span aria-hidden="true">·</span>
                    <span>{block.durationMins}m</span>
                    <span aria-hidden="true">·</span>
                    <span>{block.status === 'completed' ? 'Logged' : 'Ekagrata'}</span>
                  </div>
                  <p
                    className={`text-sm font-medium mt-0.5 truncate ${
                      block.status === 'completed' ? 'line-through text-[#5E635C]' : 'text-[#1E221F]'
                    }`}
                  >
                    {block.title}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {googleConnected && block.status !== 'completed' && (
                    <button
                      type="button"
                      onClick={() => onPushBlockToGoogleCal(block)}
                      title="Add to Google Calendar"
                      className="p-1.5 text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0] rounded-md transition-colors"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {powerAutomateCalendarConfigured &&
                    onPushBlockToOutlookCal &&
                    block.status !== 'completed' && (
                      <button
                        type="button"
                        onClick={() => onPushBlockToOutlookCal(block)}
                        title="Send to School Outlook Calendar ([CREATE-EVENT])"
                        className="p-1.5 text-[#5E635C] hover:text-[#2D4A3E] hover:bg-[#E5EFE9] rounded-md transition-colors"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    )}
                  {block.status !== 'completed' && (
                    <button
                      type="button"
                      onClick={() => onLaunchFocusBlock(block)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-md whitespace-nowrap"
                    >
                      <Play className="w-3 h-3" />
                      Start
                    </button>
                  )}
                </div>
              </div>
            ))}

            {/* Synced External & ICS Calendar Events */}
            {todayTimelineEvents.map((ev) => (
              <div
                key={`${ev.source}-${ev.id}`}
                className="flex items-start justify-between gap-3 py-3 border-b border-[#EFEAE0] last:border-b-0"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 text-xs text-[#5E635C] tabular-nums-mono">
                    <span>{ev.allDay ? 'All day' : formatTimeShort(ev.startIso)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatSourceLabel(ev.source)}</span>
                    {ev.location && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{ev.location}</span>
                      </>
                    )}
                  </div>
                  <p className="text-sm font-medium text-[#1E221F]">{ev.title}</p>
                </div>
                {ev.url && (
                  <a
                    href={ev.url}
                    target="_blank"
                    rel="noreferrer"
                    className="p-1 text-[#5E635C] hover:text-[#2D4A3E] shrink-0"
                    aria-label="Open external calendar event"
                  >
                    <ArrowUpRight className="w-4 h-4" />
                  </a>
                )}
              </div>
            ))}

            {todayFocusBlocks.length === 0 && todayTimelineEvents.length === 0 && (
              <div className="py-8 text-center space-y-2">
                <p className="text-sm text-[#5E635C]">
                  {isSyncingExternal
                    ? 'Syncing calendars...'
                    : 'Your timeline is clear today.'}
                </p>
                <p className="text-xs text-[#5E635C]">
                  Schedule a 90-minute Ekagrata deep work block or connect Google Calendar / Outlook in Integrations.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Right Column: Unified Task Queue + Neti Neti Triage */}
        <div className="lg:col-span-7 space-y-6">
          {/* Unified Task Queue */}
          <section ref={taskQueueRef} className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-editorial text-xl font-medium">Unified Task Queue</h2>
                <p className="text-xs text-[#5E635C]">
                  Personal tasks alongside Google Tasks, Microsoft To-Do & Canvas
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EFEAE0] rounded-lg">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'personal', label: 'Personal' },
                    { id: 'google-tasks', label: 'Google' },
                    { id: 'microsoft-todo', label: 'To-Do' },
                    { id: 'canvas', label: 'Canvas' },
                  ] as { id: TaskSourceFilter; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSourceFilter(tab.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      sourceFilter === tab.id
                        ? 'bg-[#FFFDF9] text-[#1E221F] shadow-xs'
                        : 'text-[#5E635C] hover:text-[#1E221F]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Inline Quick Task Input */}
            <form onSubmit={handleTaskSubmit} className="flex items-center gap-2">
              <input
                type="text"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="Capture a task for today..."
                maxLength={240}
                className="flex-1 px-3.5 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
              />
              <select
                value={newTaskPillar}
                onChange={(e) => setNewTaskPillar(e.target.value as LifePillar)}
                aria-label="Task life pillar"
                className="px-2.5 py-2 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
              >
                <option value="Vidya">Vidya</option>
                <option value="Karma">Karma</option>
                <option value="Sharira">Sharira</option>
                <option value="Sanga">Sanga</option>
                <option value="Atman">Atman</option>
              </select>
              <button
                type="submit"
                disabled={!newTaskTitle.trim()}
                className="px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
              >
                Add
              </button>
            </form>

            {/* Task Rows */}
            <div className="divide-y divide-[#EFEAE0]">
              {showPersonalTasks &&
                personalTodayTasks.map((task) => {
                  const isSankalpa = sankalpaIds.includes(task.id);
                  return (
                    <div
                      key={task.id}
                      className="py-3 flex items-center justify-between gap-3 group"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => void onTogglePersonalTask(task)}
                          aria-label={task.status === 'done' ? 'Mark incomplete' : 'Mark complete'}
                          className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                            task.status === 'done'
                              ? 'bg-[#2D4A3E] border-[#2D4A3E] text-[#FFFDF9]'
                              : 'border-[#C5BDB0] hover:border-[#2D4A3E]'
                          }`}
                        >
                          {task.status === 'done' && <Check className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingTask(task)}
                          className="min-w-0 text-left group/title"
                        >
                          <p
                            className={`text-sm flex items-center gap-1.5 transition-colors ${
                              task.status === 'done'
                                ? 'line-through text-[#5E635C]'
                                : isTaskOverdue(task, todayKey)
                                  ? 'text-[#7F1D1D] font-medium'
                                  : 'text-[#1E221F] group-hover/title:text-[#2D4A3E]'
                            }`}
                          >
                            {isTaskOverdue(task, todayKey) && (
                              <AlertTriangle
                                className="w-3.5 h-3.5 text-[#DC2626] shrink-0"
                                aria-label="Overdue assignment"
                              />
                            )}
                            <span className="truncate">{task.title}</span>
                          </p>
                          <p className="text-xs text-[#5E635C] tabular-nums-mono flex flex-wrap items-center gap-1">
                            <span>
                              {task.pillar}
                              {task.externalRef ? ` · ${formatSourceLabel(task.externalRef.source)}` : ' · Personal'}
                              {task.dueDate && !isTaskOverdue(task, todayKey) ? ` · Due ${task.dueDate}` : ''}
                              {task.focusMinutesLogged > 0 ? ` · ${task.focusMinutesLogged}m` : ''}
                            </span>
                            {isTaskOverdue(task, todayKey) && (
                              <span className="inline-flex items-center px-1.5 py-0.2 rounded bg-[#FEE2E2] text-[#B91C1C] font-medium text-[11px]">
                                Overdue
                                {normalizeDateKey(task.dueDate)
                                  ? ` · Due ${formatShortDateKey(normalizeDateKey(task.dueDate)!)}`
                                  : ''}
                              </span>
                            )}
                          </p>
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {powerAutomateTodoConfigured &&
                          onPushTaskToMicrosoftTodo &&
                          !task.externalRef && (
                            <button
                              type="button"
                              onClick={() => onPushTaskToMicrosoftTodo(task)}
                              title="Send to School Microsoft To-Do ([CREATE-TODO])"
                              className="p-1.5 text-[#5E635C] hover:text-[#2D4A3E] hover:bg-[#E5EFE9] rounded-md transition-colors"
                            >
                              <Send className="w-3.5 h-3.5" />
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() => onStartQuickFocusForTask(task)}
                          title="Focus on this task"
                          className="p-1.5 text-[#5E635C] hover:text-[#2D4A3E] hover:bg-[#E5EFE9] rounded-md transition-colors"
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onToggleSankalpa(task.id)}
                          title={isSankalpa ? 'Remove from Sankalpas' : 'Pin as Sankalpa (max 3)'}
                          className={`p-1.5 rounded-md transition-colors ${
                            isSankalpa
                              ? 'text-[#A84B2F] bg-[#F6E9E4]'
                              : 'text-[#5E635C] hover:text-[#A84B2F] hover:bg-[#EFEAE0]'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}

              {/* Live External Tasks (Google Tasks, Microsoft To-Do, Canvas Assignments) */}
              {filteredExternalTasks.map((ext) => (
                <div
                  key={`${ext.source}-${ext.id}`}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    {ext.source === 'canvas' ? (
                      <Flame className="w-4 h-4 text-[#C2851E] mt-0.5 shrink-0" />
                    ) : (
                      <button
                        type="button"
                        onClick={() => onToggleExternalTask(ext)}
                        aria-label="Toggle external task"
                        className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                          ext.status === 'done'
                            ? 'bg-[#2D4A3E] border-[#2D4A3E] text-[#FFFDF9]'
                            : 'border-[#C5BDB0] hover:border-[#2D4A3E]'
                        }`}
                      >
                        {ext.status === 'done' && <Check className="w-3 h-3" />}
                      </button>
                    )}
                    <div className="min-w-0">
                      <p
                        className={`text-sm ${
                          ext.status === 'done' ? 'line-through text-[#5E635C]' : 'text-[#1E221F]'
                        }`}
                      >
                        {ext.title}
                      </p>
                      <p className="text-xs text-[#5E635C] tabular-nums-mono">
                        {formatSourceLabel(ext.source)}
                        {ext.courseLabel || ext.listTitle ? ` · ${ext.courseLabel || ext.listTitle}` : ''}
                        {ext.dueDate ? ` · Due ${ext.dueDate}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void onPromoteExternalTask(ext, true)}
                      title="Pin to Sankalpa via lightweight externalRef pointer"
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs text-[#5E635C] hover:text-[#A84B2F] hover:bg-[#F6E9E4] rounded-md transition-colors whitespace-nowrap"
                    >
                      <Pin className="w-3 h-3" />
                      Pin
                    </button>
                    {ext.url && (
                      <a
                        href={ext.url}
                        target="_blank"
                        rel="noreferrer"
                        className="p-1 text-[#5E635C] hover:text-[#2D4A3E]"
                        aria-label="Open external item"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              ))}

              {(!showPersonalTasks || personalTodayTasks.length === 0) &&
                filteredExternalTasks.length === 0 && (
                  <div className="py-8 text-center text-sm text-[#5E635C]">
                    No tasks in this view. Capture one above to begin.
                  </div>
                )}
            </div>
          </section>

          {/* Neti Neti Triage Queue */}
          <section className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-editorial text-xl font-medium">Neti Neti Triage</h2>
                  {showDevanagari && (
                    <span className="font-devanagari text-xs text-[#5E635C]">· नेति नेति</span>
                  )}
                </div>
                <p className="text-xs text-[#5E635C]">
                  Upcoming Canvas deadlines & priority Gmail / Outlook threads — promote or deliberately release
                </p>
              </div>
              <span className="text-xs tabular-nums-mono text-[#5E635C]">
                {visibleTriage.length} pending
              </span>
            </div>

            {visibleTriage.length === 0 ? (
              <div className="py-6 text-center space-y-2">
                <LotusDivider className="max-w-[160px] mx-auto" />
                <p className="text-sm text-[#5E635C]">
                  Queue is clear. Incoming priority threads and 72-hour Canvas deadlines will appear here.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#EFEAE0]">
                {visibleTriage.map((item) => (
                  <div key={`${item.source}-${item.id}`} className="py-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#1E221F]">{item.title}</p>
                        <p className="text-xs text-[#5E635C]">
                          {formatSourceLabel(item.source)} · {item.subtitle}
                          {item.urgency === 'overdue' && ' · Overdue'}
                          {item.urgency === 'soon' && ' · Due within 72h'}
                        </p>
                        {item.snippet && (
                          <p className="text-xs text-[#5E635C] mt-1 line-clamp-2">{item.snippet}</p>
                        )}
                      </div>
                      {item.url && (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noreferrer"
                          className="p-1 text-[#5E635C] hover:text-[#2D4A3E] shrink-0"
                          aria-label="Open original message or assignment"
                        >
                          <ArrowUpRight className="w-4 h-4" />
                        </a>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => void onPromoteTriageToTask(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#2D4A3E] bg-[#E5EFE9] hover:bg-[#D4E6DC] rounded-md transition-colors whitespace-nowrap"
                      >
                        <Sparkles className="w-3 h-3" />
                        Promote to Task
                      </button>
                      <button
                        type="button"
                        onClick={() => void onPromoteTriageToNote(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1E221F] bg-[#F7F4EC] border border-[#E2DBD0] hover:bg-[#EFEAE0] rounded-md transition-colors whitespace-nowrap"
                      >
                        <FileText className="w-3 h-3" />
                        Turn into Note
                      </button>
                      <button
                        type="button"
                        onClick={() => void onReleaseTriage(`${item.source}:${item.id}`)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#5E635C] hover:text-[#A84B2F] hover:bg-[#F6E9E4] rounded-md transition-colors whitespace-nowrap"
                      >
                        <X className="w-3 h-3" />
                        Release (Not Now)
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </motion.div>
      )}
      </AnimatePresence>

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
