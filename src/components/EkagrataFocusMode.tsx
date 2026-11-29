import React, { useEffect, useState } from 'react';
import { Check, Pause, Play, RotateCcw, X } from 'lucide-react';
import type { CourseItem, FocusBlock, GoalItem, TaskItem } from '../types/aranya';
import { LotusDivider } from './SacredMotifs';

interface EkagrataFocusModeProps {
  activeBlock: FocusBlock | null;
  tasks: TaskItem[];
  goals: GoalItem[];
  courses: CourseItem[];
  showDevanagari: boolean;
  onStartAdHocBlock: (params: {
    title: string;
    durationMins: number;
    linkedTaskId?: string;
    linkedGoalId?: string;
    linkedCourseId?: string;
  }) => Promise<FocusBlock>;
  onCompleteBlock: (block: FocusBlock, elapsedMins: number) => Promise<void>;
  onAcknowledgeResetBreak: (blockId: string) => Promise<void>;
  onClose: () => void;
}

const RESET_PROMPTS = [
  'Step outside for 5 minutes without your phone and look at a distant horizon.',
  'Brew a cup of chai or water slowly; let your attention settle without scrolling.',
  'Walk around the room, open your shoulders, and take six unhurried breaths.',
  'Stretch your neck, wrists, and spine before returning to the next block.',
];

export function EkagrataFocusMode({
  activeBlock,
  tasks,
  goals,
  courses,
  showDevanagari,
  onStartAdHocBlock,
  onCompleteBlock,
  onAcknowledgeResetBreak,
  onClose,
}: EkagrataFocusModeProps) {
  const [block, setBlock] = useState<FocusBlock | null>(activeBlock);
  const [phase, setPhase] = useState<'setup' | 'running' | 'reset'>(
    activeBlock ? 'running' : 'setup'
  );
  const [title, setTitle] = useState(activeBlock?.title || '');
  const [durationMins, setDurationMins] = useState<number>(activeBlock?.durationMins || 90);
  const [linkedTaskId, setLinkedTaskId] = useState(activeBlock?.linkedTaskId || '');
  const [linkedGoalId, setLinkedGoalId] = useState(activeBlock?.linkedGoalId || '');
  const [linkedCourseId, setLinkedCourseId] = useState(activeBlock?.linkedCourseId || '');

  const [secondsLeft, setSecondsLeft] = useState((activeBlock?.durationMins || 90) * 60);
  const [isPaused, setIsPaused] = useState(false);
  const [resetSecondsLeft, setResetSecondsLeft] = useState(10 * 60);
  const [starting, setStarting] = useState(false);
  const [resetPromptIdx] = useState(() => Math.floor(Math.random() * RESET_PROMPTS.length));

  useEffect(() => {
    if (phase !== 'running' || isPaused) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          if (block) {
            void onCompleteBlock(block, block.durationMins);
          }
          setPhase('reset');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, isPaused, block, onCompleteBlock]);

  useEffect(() => {
    if (phase !== 'reset') return;
    const timer = window.setInterval(() => {
      setResetSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  const formatTimer = (totalSec: number) => {
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const handleLaunch = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosenTask = tasks.find((t) => t.id === linkedTaskId);
    const finalTitle = title.trim() || chosenTask?.title || 'Undivided Deep Work';
    setStarting(true);
    try {
      const created = await onStartAdHocBlock({
        title: finalTitle,
        durationMins,
        linkedTaskId: linkedTaskId || undefined,
        linkedGoalId: linkedGoalId || chosenTask?.goalId || undefined,
        linkedCourseId: linkedCourseId || chosenTask?.courseId || undefined,
      });
      setBlock(created);
      setSecondsLeft(created.durationMins * 60);
      setIsPaused(false);
      setPhase('running');
    } finally {
      setStarting(false);
    }
  };

  const handleFinishNow = async () => {
    if (!block) {
      onClose();
      return;
    }
    const elapsedMins = Math.max(
      1,
      Math.round((block.durationMins * 60 - secondsLeft) / 60) || block.durationMins
    );
    await onCompleteBlock(block, elapsedMins);
    setPhase('reset');
  };

  const handleFinishReset = async () => {
    if (block) {
      await onAcknowledgeResetBreak(block.id);
    }
    onClose();
  };

  const linkedGoal = goals.find((g) => g.id === (block?.linkedGoalId || linkedGoalId));
  const linkedCourse = courses.find((c) => c.id === (block?.linkedCourseId || linkedCourseId));

  return (
    <div
      className="fixed inset-0 z-50 bg-[#F7F4EC] text-[#1E221F] flex flex-col justify-between p-6 md:p-12 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Ekagrata Deep Work Focus Mode"
    >
      {/* Top quiet header */}
      <div className="flex items-center justify-between max-w-4xl w-full mx-auto">
        <div className="flex items-center gap-3 text-sm text-[#5E635C]">
          <span className="font-medium text-[#1E221F]">Ekagrata Focus</span>
          {showDevanagari && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-devanagari text-xs text-[#5E635C]">एकाग्रता</span>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0] rounded-lg transition-colors whitespace-nowrap"
        >
          <X className="w-4 h-4" />
          Exit Focus
        </button>
      </div>

      {/* Center Canvas */}
      <div className="flex-1 flex items-center justify-center py-10">
        {phase === 'setup' && (
          <form
            onSubmit={handleLaunch}
            className="w-full max-w-xl bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-8 space-y-6"
          >
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-[#A84B2F]">Single-Pointed Work Block</p>
              <h2 className="font-editorial text-2xl font-medium">Set one clear intention for this block</h2>
              <p className="text-sm text-[#5E635C]">
                The rest of Aranya will fold away until your session finishes.
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                  Focus Subject
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Implement distributed Raft log replication lab"
                  maxLength={200}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                  Block Length
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {[25, 60, 90, 120].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => setDurationMins(mins)}
                      className={`py-2.5 px-3 rounded-lg text-sm tabular-nums-mono border transition-colors whitespace-nowrap ${
                        durationMins === mins
                          ? 'bg-[#2D4A3E] text-[#FFFDF9] border-[#2D4A3E]'
                          : 'bg-[#FFFDF9] text-[#1E221F] border-[#E2DBD0] hover:bg-[#EFEAE0]'
                      }`}
                    >
                      {mins} min
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                    Link Task (optional)
                  </label>
                  <select
                    value={linkedTaskId}
                    onChange={(e) => {
                      setLinkedTaskId(e.target.value);
                      const t = tasks.find((x) => x.id === e.target.value);
                      if (t && !title.trim()) setTitle(t.title);
                    }}
                    className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                  >
                    <option value="">None</option>
                    {tasks
                      .filter((t) => t.status === 'todo')
                      .slice(0, 20)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
                    Link Goal or Course (optional)
                  </label>
                  <select
                    value={linkedGoalId ? `goal:${linkedGoalId}` : linkedCourseId ? `course:${linkedCourseId}` : ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val.startsWith('goal:')) {
                        setLinkedGoalId(val.slice(5));
                        setLinkedCourseId('');
                      } else if (val.startsWith('course:')) {
                        setLinkedCourseId(val.slice(7));
                        setLinkedGoalId('');
                      } else {
                        setLinkedGoalId('');
                        setLinkedCourseId('');
                      }
                    }}
                    className="w-full px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                  >
                    <option value="">None</option>
                    {goals.length > 0 && (
                      <optgroup label="Quarterly & Yearly Goals">
                        {goals
                          .filter((g) => g.status === 'active')
                          .map((g) => (
                            <option key={g.id} value={`goal:${g.id}`}>
                              {g.title}
                            </option>
                          ))}
                      </optgroup>
                    )}
                    {courses.length > 0 && (
                      <optgroup label="Courses & Skills">
                        {courses.map((c) => (
                          <option key={c.id} value={`course:${c.id}`}>
                            {c.code ? `${c.code} · ${c.title}` : c.title}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              </div>
            </div>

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
                disabled={starting}
                className="px-5 py-2.5 text-sm font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
              >
                {starting ? 'Entering Focus...' : 'Begin Block'}
              </button>
            </div>
          </form>
        )}

        {phase === 'running' && (
          <div className="w-full max-w-2xl text-center space-y-10">
            {/* Minimalist Sacred Bindu */}
            <div className="flex justify-center">
              <div className="relative w-28 h-28 flex items-center justify-center">
                <svg
                  className="w-28 h-28 text-[#A84B2F]/35"
                  viewBox="0 0 120 120"
                  fill="none"
                  aria-hidden="true"
                >
                  <circle cx="60" cy="60" r="54" stroke="currentColor" strokeWidth="1" />
                  <circle cx="60" cy="60" r="36" stroke="currentColor" strokeWidth="1" strokeDasharray="3 5" />
                </svg>
                <div
                  className={`absolute w-5 h-5 rounded-full bg-[#A84B2F] ${
                    !isPaused ? 'animate-bindu-breathe' : 'opacity-60'
                  }`}
                />
              </div>
            </div>

            <div className="space-y-3">
              <div className="tabular-nums-mono text-6xl md:text-7xl font-medium tracking-tight text-[#1E221F]">
                {formatTimer(secondsLeft)}
              </div>
              <h1 className="font-editorial text-2xl md:text-3xl font-medium text-[#1E221F] max-w-xl mx-auto">
                {block?.title || title}
              </h1>
              {(linkedGoal || linkedCourse) && (
                <p className="text-xs text-[#5E635C]">
                  {linkedCourse ? `${linkedCourse.code ? `${linkedCourse.code} · ` : ''}${linkedCourse.title}` : ''}
                  {linkedCourse && linkedGoal ? ' · ' : ''}
                  {linkedGoal ? linkedGoal.title : ''}
                </p>
              )}
            </div>

            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setIsPaused((p) => !p)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-[#1E221F] bg-[#FFFDF9] border border-[#E2DBD0] hover:bg-[#EFEAE0] rounded-lg transition-colors whitespace-nowrap"
              >
                {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                {isPaused ? 'Resume' : 'Pause'}
              </button>
              <button
                type="button"
                onClick={() => setSecondsLeft((block?.durationMins || durationMins) * 60)}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0] rounded-lg transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" />
                Reset
              </button>
              <button
                type="button"
                onClick={handleFinishNow}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors whitespace-nowrap"
              >
                <Check className="w-4 h-4" />
                Complete Block
              </button>
            </div>
          </div>
        )}

        {phase === 'reset' && (
          <div className="w-full max-w-lg bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-8 text-center space-y-6">
            <p className="text-xs font-medium text-[#2E6F40]">Block Logged · Nishkama Karma</p>
            <h2 className="font-editorial text-3xl font-medium">Step away for a restorative reset</h2>
            <p className="text-sm text-[#5E635C] leading-relaxed">
              {RESET_PROMPTS[resetPromptIdx]}
            </p>
            <LotusDivider />
            <div className="tabular-nums-mono text-3xl font-medium text-[#A84B2F]">
              {formatTimer(resetSecondsLeft)}
            </div>
            <p className="text-xs text-[#5E635C]">
              Avoid social feeds or inbox scrolling during your reset break so attention stays unfragmented.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={handleFinishReset}
                className="px-6 py-2.5 text-sm font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors whitespace-nowrap"
              >
                Return to Workspace
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Quiet bottom reminder */}
      <div className="text-center text-xs text-[#5E635C]">
        Anchor in the quality of this single hour.
      </div>
    </div>
  );
}
