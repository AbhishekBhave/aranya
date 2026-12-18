import React, { useState } from 'react';
import { Calendar, Check, Trash2, X } from 'lucide-react';
import { motion } from 'motion/react';
import {
  LIFE_PILLARS,
  LIMITS,
  type CourseItem,
  type GoalItem,
  type LifePillar,
  type ProjectItem,
  type TaskItem,
} from '../types/aranya';
import { AnimatedModal } from './MotionPrimitives';

interface TaskEditModalProps {
  task: TaskItem;
  goals: GoalItem[];
  courses: CourseItem[];
  projects?: ProjectItem[];
  onSave: (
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
        | 'projectId'
      >
    >
  ) => Promise<void>;
  onDelete: (taskId: string) => Promise<void>;
  onClose: () => void;
}

export function TaskEditModal({
  task,
  goals,
  courses,
  projects,
  onSave,
  onDelete,
  onClose,
}: TaskEditModalProps) {
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes || '');
  const [status, setStatus] = useState<'todo' | 'done'>(task.status);
  const [horizon, setHorizon] = useState<'today' | 'week' | 'backlog'>(task.horizon);
  const [pillar, setPillar] = useState<LifePillar>(task.pillar);
  const [dueDate, setDueDate] = useState(task.dueDate || '');
  const [scheduledDay, setScheduledDay] = useState(task.scheduledDay || '');
  const [linkedGoalId, setLinkedGoalId] = useState(task.goalId || '');
  const [linkedCourseId, setLinkedCourseId] = useState(task.courseId || '');
  const [linkedProjectId, setLinkedProjectId] = useState(task.projectId || '');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const patch: Partial<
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
          | 'projectId'
        >
      > = {
        title: title.trim(),
        notes: notes.trim(),
        status,
        horizon,
        pillar,
        dueDate,
        scheduledDay: scheduledDay || dueDate,
        goalId: linkedGoalId,
        courseId: linkedCourseId,
      };
      if (linkedProjectId !== (task.projectId || '')) {
        patch.projectId = linkedProjectId;
      }
      await onSave(task.id, patch);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setSaving(true);
    try {
      await onDelete(task.id);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatedModal onClose={onClose} ariaLabel="Edit Task">
      <div className="p-6 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setStatus((s) => (s === 'done' ? 'todo' : 'done'))}
              aria-label={status === 'done' ? 'Mark as todo' : 'Mark as done'}
              className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors ${
                status === 'done'
                  ? 'bg-[#2D4A3E] border-[#2D4A3E] text-[#FFFDF9]'
                  : 'border-[#A84B2F] hover:bg-[#F6E9E4]'
              }`}
            >
              {status === 'done' && <Check className="w-3.5 h-3.5" />}
            </button>
            <h2 className="font-editorial text-xl font-medium text-[#1E221F]">Edit Task</h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Edit Task"
            className="p-1.5 text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0] rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#5E635C] mb-1.5">Title</label>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={LIMITS.TASK_TITLE_MAX}
              className="w-full px-3.5 py-2.5 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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

            <div>
              <label className="block text-xs font-medium text-[#5E635C] mb-1.5">Horizon</label>
              <select
                value={horizon}
                onChange={(e) => setHorizon(e.target.value as 'today' | 'week' | 'backlog')}
                className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
              >
                <option value="today">Today</option>
                <option value="week">This Week</option>
                <option value="backlog">Backlog</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-[#5E635C] mb-1.5">
                <Calendar className="w-3.5 h-3.5" />
                Due Date
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => {
                  setDueDate(e.target.value);
                  if (!scheduledDay) setScheduledDay(e.target.value);
                }}
                className="w-full px-3 py-2 text-sm tabular-nums-mono bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                Scheduled Day (Weekly Board)
              </label>
              <input
                type="date"
                value={scheduledDay}
                onChange={(e) => setScheduledDay(e.target.value)}
                className="w-full px-3 py-2 text-sm tabular-nums-mono bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
              Link Goal / Course (optional)
            </label>
            <select
              value={
                linkedGoalId
                  ? `goal:${linkedGoalId}`
                  : linkedCourseId
                    ? `course:${linkedCourseId}`
                    : ''
              }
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
              className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
            >
              <option value="">None</option>
              {goals.map((g) => (
                <option key={g.id} value={`goal:${g.id}`}>
                  Goal: {g.title}
                </option>
              ))}
              {courses.map((c) => (
                <option key={c.id} value={`course:${c.id}`}>
                  Course: {c.code ? `${c.code} · ` : ''}
                  {c.title}
                </option>
              ))}
            </select>
          </div>

          {projects && projects.length > 0 && (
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
                {linkedProjectId && !projects.some((p) => p.id === linkedProjectId) && (
                  <option value={linkedProjectId}>Linked Project</option>
                )}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
              Notes & Details
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={LIMITS.TASK_NOTES_MAX}
              placeholder="Add context, subtasks, links, or deliverables..."
              className="w-full px-3.5 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E] resize-y"
            />
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#EFEAE0]">
            {confirmDelete ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleDelete()}
                  className="px-3 py-1.5 text-xs font-medium text-[#FFFDF9] bg-[#B03A3A] hover:bg-[#932D2D] rounded-lg transition-colors"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-2.5 py-1.5 text-xs text-[#5E635C] hover:text-[#1E221F]"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#B03A3A] hover:bg-[#F6E9E4] rounded-lg transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-[#5E635C] hover:text-[#1E221F] rounded-lg"
              >
                Cancel
              </button>
              <motion.button
                whileTap={{ scale: 0.98 }}
                type="submit"
                disabled={saving || !title.trim()}
                className="px-5 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </motion.button>
            </div>
          </div>
        </form>
      </div>
    </AnimatedModal>
  );
}
