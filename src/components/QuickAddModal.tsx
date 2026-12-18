import React, { useState } from 'react';
import { X } from 'lucide-react';
import { motion } from 'motion/react';
import {
  ACTIVE_NOTE_COLLECTIONS,
  LIFE_PILLARS,
  type ActiveNoteCollection,
  type CourseItem,
  type GoalItem,
  type LifePillar,
  type NoteCollection,
  type ProjectItem,
} from '../types/aranya';
import { getTodayKey } from '../lib/firestore';
import { AnimatedModal } from './MotionPrimitives';

type QuickAddKind = 'task' | 'block' | 'goal' | 'course' | 'lesson' | 'note';

interface QuickAddModalProps {
  defaultKind?: QuickAddKind;
  goals: GoalItem[];
  courses: CourseItem[];
  projects?: ProjectItem[];
  powerAutomateTodoConfigured?: boolean;
  powerAutomateCalendarConfigured?: boolean;
  onCreateTask: (input: {
    title: string;
    horizon: 'today' | 'week' | 'backlog';
    pillar: LifePillar;
    dueDate?: string;
    goalId?: string;
    courseId?: string;
    projectId?: string;
    pushToMicrosoftTodo?: boolean;
  }) => Promise<void>;
  onCreateBlock: (input: {
    title: string;
    dateKey: string;
    startTime: string;
    durationMins: number;
    linkedGoalId?: string;
    linkedCourseId?: string;
    pushToOutlookCalendar?: boolean;
  }) => Promise<void>;
  onCreateGoal: (input: {
    title: string;
    description?: string;
    horizon: 'quarterly' | 'yearly';
    pillar: LifePillar;
    targetDate?: string;
    targetFocusBlocks: number;
  }) => Promise<void>;
  onCreateCourse: (input: {
    title: string;
    code?: string;
    kind: 'course' | 'skill';
    instructor?: string;
    pillar: LifePillar;
  }) => Promise<void>;
  onCreateLesson: (input: {
    title: string;
    insight: string;
    context?: string;
    pillar: LifePillar;
    revisitIntervalDays: number;
  }) => Promise<void>;
  onCreateNote: (input: {
    title: string;
    collection: NoteCollection;
    content: string;
    linkedCourseId?: string;
    linkedProjectId?: string;
  }) => Promise<void>;
  onClose: () => void;
}

export function QuickAddModal({
  defaultKind = 'task',
  goals,
  courses,
  projects,
  powerAutomateTodoConfigured = false,
  powerAutomateCalendarConfigured = false,
  onCreateTask,
  onCreateBlock,
  onCreateGoal,
  onCreateCourse,
  onCreateLesson,
  onCreateNote,
  onClose,
}: QuickAddModalProps) {
  const [kind, setKind] = useState<QuickAddKind>(defaultKind);
  const [title, setTitle] = useState('');
  const [secondary, setSecondary] = useState('');
  const [notesText, setNotesText] = useState('');
  const [pillar, setPillar] = useState<LifePillar>('Vidya');
  const [taskHorizon, setTaskHorizon] = useState<'today' | 'week' | 'backlog'>('today');
  const [goalHorizon, setGoalHorizon] = useState<'quarterly' | 'yearly'>('quarterly');
  const [courseKind, setCourseKind] = useState<'course' | 'skill'>('course');
  const [collection, setCollection] = useState<ActiveNoteCollection>('Course Notes');
  const [dueDate, setDueDate] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [durationMins, setDurationMins] = useState(90);
  const [targetBlocks, setTargetBlocks] = useState(20);
  const [revisitDays, setRevisitDays] = useState(30);
  const [linkedGoalId, setLinkedGoalId] = useState('');
  const [linkedCourseId, setLinkedCourseId] = useState('');
  const [linkedProjectId, setLinkedProjectId] = useState('');
  const [pushToMicrosoftTodo, setPushToMicrosoftTodo] = useState(false);
  const [pushToOutlookCalendar, setPushToOutlookCalendar] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    try {
      if (kind === 'task') {
        await onCreateTask({
          title,
          horizon: taskHorizon,
          pillar,
          dueDate: dueDate || undefined,
          goalId: linkedGoalId || undefined,
          courseId: linkedCourseId || undefined,
          projectId: linkedProjectId || undefined,
          pushToMicrosoftTodo: powerAutomateTodoConfigured && pushToMicrosoftTodo,
        });
      } else if (kind === 'block') {
        await onCreateBlock({
          title,
          dateKey: dueDate || getTodayKey(),
          startTime,
          durationMins,
          linkedGoalId: linkedGoalId || undefined,
          linkedCourseId: linkedCourseId || undefined,
          pushToOutlookCalendar: powerAutomateCalendarConfigured && pushToOutlookCalendar,
        });
      } else if (kind === 'goal') {
        await onCreateGoal({
          title,
          description: notesText || undefined,
          horizon: goalHorizon,
          pillar,
          targetDate: dueDate || undefined,
          targetFocusBlocks: targetBlocks,
        });
      } else if (kind === 'course') {
        await onCreateCourse({
          title,
          code: secondary || undefined,
          kind: courseKind,
          instructor: notesText || undefined,
          pillar,
        });
      } else if (kind === 'lesson') {
        await onCreateLesson({
          title,
          insight: notesText.trim() || title.trim(),
          context: secondary || undefined,
          pillar,
          revisitIntervalDays: revisitDays,
        });
      } else if (kind === 'note') {
        await onCreateNote({
          title,
          collection,
          content: notesText,
          linkedCourseId: linkedCourseId || undefined,
          linkedProjectId: linkedProjectId || undefined,
        });
      }
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const tabs: { id: QuickAddKind; label: string }[] = [
    { id: 'task', label: 'Task' },
    { id: 'block', label: 'Focus Block' },
    { id: 'goal', label: 'Goal' },
    { id: 'course', label: 'Course / Skill' },
    { id: 'lesson', label: 'Life Lesson' },
    { id: 'note', label: 'Note' },
  ];

  return (
    <AnimatedModal onClose={onClose} ariaLabel="Quick Add">
      <div className="p-6 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-editorial text-xl font-medium">Add to Aranya</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Quick Add"
            className="p-1.5 text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0] rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Segmented Type Selector */}
        <div className="flex flex-wrap gap-1 p-1 bg-[#EFEAE0] rounded-lg">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setKind(t.id)}
              className={`relative px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                kind === t.id ? 'text-[#1E221F]' : 'text-[#5E635C] hover:text-[#1E221F]'
              }`}
            >
              {kind === t.id && (
                <motion.span
                  layoutId="quickadd-tab-pill"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="absolute inset-0 bg-[#FFFDF9] rounded-md shadow-xs"
                />
              )}
              <span className="relative z-10">{t.label}</span>
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
              {kind === 'lesson' ? 'Lesson Title / Principle' : 'Title'}
            </label>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                kind === 'task'
                  ? 'e.g., Finish CSE 310 Problem Set 4'
                  : kind === 'block'
                    ? 'e.g., Deep work on essay draft'
                    : kind === 'goal'
                      ? 'e.g., Ship v1 prototype & validate with 15 users'
                      : kind === 'course'
                        ? 'e.g., Operating Systems / Conversational Marathi'
                        : kind === 'lesson'
                          ? 'e.g., Consistency beats occasional heroic bursts'
                          : 'e.g., Architecture notes for distributed cache'
              }
              maxLength={220}
              className="w-full px-3.5 py-2.5 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {kind !== 'note' && (
              <div>
                <label className="block text-xs font-medium text-[#5E635C] mb-1.5">Life Pillar</label>
                <select
                  value={pillar}
                  onChange={(e) => setPillar(e.target.value as LifePillar)}
                  className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                >
                  {LIFE_PILLARS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id} — {p.subtitle.split(',')[0]}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {kind === 'task' && (
              <div>
                <label className="block text-xs font-medium text-[#5E635C] mb-1.5">Horizon</label>
                <select
                  value={taskHorizon}
                  onChange={(e) => setTaskHorizon(e.target.value as 'today' | 'week' | 'backlog')}
                  className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                >
                  <option value="today">Today</option>
                  <option value="week">This Week</option>
                  <option value="backlog">Backlog</option>
                </select>
              </div>
            )}

            {kind === 'goal' && (
              <div>
                <label className="block text-xs font-medium text-[#5E635C] mb-1.5">Time Horizon</label>
                <select
                  value={goalHorizon}
                  onChange={(e) => setGoalHorizon(e.target.value as 'quarterly' | 'yearly')}
                  className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                >
                  <option value="quarterly">Quarterly (90-Day)</option>
                  <option value="yearly">Yearly Vision</option>
                </select>
              </div>
            )}

            {kind === 'course' && (
              <div>
                <label className="block text-xs font-medium text-[#5E635C] mb-1.5">Track Type</label>
                <select
                  value={courseKind}
                  onChange={(e) => setCourseKind(e.target.value as 'course' | 'skill')}
                  className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                >
                  <option value="course">Academic Course</option>
                  <option value="skill">Self-Directed Skill</option>
                </select>
              </div>
            )}

            {kind === 'note' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-[#5E635C] mb-1.5">Collection</label>
                  <select
                    value={collection}
                    onChange={(e) => setCollection(e.target.value as ActiveNoteCollection)}
                    className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                  >
                    {ACTIVE_NOTE_COLLECTIONS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                    Denote to Course (auto-adds to Notebook)
                  </label>
                  <select
                    value={linkedCourseId}
                    onChange={(e) => setLinkedCourseId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                  >
                    <option value="">None</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code ? `${c.code} · ${c.title}` : c.title}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {kind === 'block' && (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#5E635C]">Start Time & Duration</label>
                <div className="flex gap-2">
                  <input
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="flex-1 px-3 py-2 text-sm tabular-nums-mono bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
                  />
                  <div className="flex items-center gap-1 px-3 py-2 bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg">
                    <input
                      type="number"
                      min={5}
                      max={240}
                      step={5}
                      value={durationMins}
                      onChange={(e) =>
                        setDurationMins(Math.max(5, Math.min(240, Number(e.target.value) || 5)))
                      }
                      aria-label="Duration in minutes"
                      className="w-12 text-sm tabular-nums-mono bg-transparent focus:outline-none text-[#1E221F]"
                    />
                    <span className="text-xs text-[#5E635C]">min</span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {[25, 45, 60, 90, 120].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setDurationMins(m)}
                      className={`px-2 py-0.5 text-[11px] tabular-nums-mono rounded border transition-colors ${
                        durationMins === m
                          ? 'bg-[#2D4A3E] text-[#FFFDF9] border-[#2D4A3E]'
                          : 'bg-[#F7F4EC] text-[#5E635C] border-[#E2DBD0] hover:border-[#2D4A3E]'
                      }`}
                    >
                      {m}m
                    </button>
                  ))}
                </div>
              </div>
            )}

            {kind === 'lesson' && (
              <div>
                <label className="block text-xs font-medium text-[#5E635C] mb-1.5">Resurface Cadence</label>
                <select
                  value={revisitDays}
                  onChange={(e) => setRevisitDays(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
                >
                  <option value={14}>Every 14 days</option>
                  <option value={30}>Every 30 days</option>
                  <option value={90}>Every 90 days</option>
                </select>
              </div>
            )}
          </div>

          {kind === 'note' && projects && projects.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                Link Project / Venture (optional)
              </label>
              <select
                value={linkedProjectId}
                onChange={(e) => setLinkedProjectId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
              >
                <option value="">None</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                    {p.status !== 'active' ? ` (${p.status})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {(kind === 'task' || kind === 'block' || kind === 'goal') && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                  {kind === 'block' ? 'Date' : 'Target / Due Date (optional)'}
                </label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm tabular-nums-mono bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
                />
              </div>

              {kind === 'goal' ? (
                <div>
                  <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                    Target Effort Blocks (Nishkama Karma)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={targetBlocks}
                    onChange={(e) => setTargetBlocks(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm tabular-nums-mono bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                    Link Goal / Course (optional)
                  </label>
                  <select
                    value={linkedGoalId ? `goal:${linkedGoalId}` : linkedCourseId ? `course:${linkedCourseId}` : ''}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v.startsWith('goal:')) {
                        setLinkedGoalId(v.slice(5));
                        setLinkedCourseId('');
                      } else if (v.startsWith('course:')) {
                        setLinkedCourseId(v.slice(7));
                        setLinkedGoalId('');
                      } else {
                        setLinkedGoalId('');
                        setLinkedCourseId('');
                      }
                    }}
                    className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
                  >
                    <option value="">None</option>
                    {goals.map((g) => (
                      <option key={g.id} value={`goal:${g.id}`}>
                        Goal: {g.title}
                      </option>
                    ))}
                    {courses.map((c) => (
                      <option key={c.id} value={`course:${c.id}`}>
                        Course: {c.code ? `${c.code} · ` : ''}{c.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {kind === 'task' && projects && projects.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                Link Project / Venture (optional)
              </label>
              <select
                value={linkedProjectId}
                onChange={(e) => setLinkedProjectId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
              >
                <option value="">None</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                    {p.status !== 'active' ? ` (${p.status})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {kind === 'course' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#5E635C] mb-1.5">Course Code (optional)</label>
                <input
                  type="text"
                  value={secondary}
                  onChange={(e) => setSecondary(e.target.value)}
                  placeholder="e.g., CSE 310"
                  maxLength={40}
                  className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5E635C] mb-1.5">Instructor / Resource</label>
                <input
                  type="text"
                  value={notesText}
                  onChange={(e) => setNotesText(e.target.value)}
                  placeholder="e.g., Prof. Mehta / Self-guided"
                  maxLength={120}
                  className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
                />
              </div>
            </div>
          )}

          {(kind === 'goal' || kind === 'lesson' || kind === 'note') && (
            <div>
              <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                {kind === 'lesson' ? 'Insight / Takeaway' : kind === 'note' ? 'Initial Notes (Markdown)' : 'Description (optional)'}
              </label>
              <textarea
                rows={3}
                value={notesText}
                onChange={(e) => setNotesText(e.target.value)}
                placeholder={
                  kind === 'lesson'
                    ? 'Write the operating principle or wisdom clearly in your own words...'
                    : 'Capture details...'
                }
                className="w-full px-3.5 py-2.5 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
              />
            </div>
          )}

          {kind === 'lesson' && (
            <div>
              <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                Context / Source (optional)
              </label>
              <input
                type="text"
                value={secondary}
                onChange={(e) => setSecondary(e.target.value)}
                placeholder="What experience, book, or conversation taught this?"
                className="w-full px-3.5 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg"
              />
            </div>
          )}

          {kind === 'task' && powerAutomateTodoConfigured && (
            <label className="flex items-center gap-2.5 text-xs text-[#1E221F] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={pushToMicrosoftTodo}
                onChange={(e) => setPushToMicrosoftTodo(e.target.checked)}
                className="w-4 h-4 accent-[#2D4A3E]"
              />
              <span>Also send to School Microsoft To-Do ([CREATE-TODO] email sync)</span>
            </label>
          )}

          {kind === 'block' && powerAutomateCalendarConfigured && (
            <label className="flex items-center gap-2.5 text-xs text-[#1E221F] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={pushToOutlookCalendar}
                onChange={(e) => setPushToOutlookCalendar(e.target.checked)}
                className="w-4 h-4 accent-[#2D4A3E]"
              />
              <span>Also send to School Outlook Calendar ([CREATE-EVENT] email sync)</span>
            </label>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-[#5E635C] hover:text-[#1E221F] rounded-lg transition-colors whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !title.trim()}
              className="px-5 py-2 text-sm font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
            >
              {submitting ? 'Saving...' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </AnimatedModal>
  );
}
