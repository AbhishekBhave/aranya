import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { DailyLog, LifePillar, TaskItem } from '../types/aranya';
import { LIFE_PILLARS } from '../types/aranya';
import { LotusDivider } from './SacredMotifs';

interface SandhyaModalProps {
  dateKey: string;
  sankalpas: TaskItem[];
  todayLog?: DailyLog;
  showDevanagari: boolean;
  onSaveReflection: (reflection: string, gratitude: string, saveAsLesson?: { title: string; pillar: LifePillar }) => Promise<void>;
  onClose: () => void;
}

export function SandhyaModal({
  dateKey,
  sankalpas,
  todayLog,
  showDevanagari,
  onSaveReflection,
  onClose,
}: SandhyaModalProps) {
  const [reflection, setReflection] = useState(todayLog?.eveningReflection || '');
  const [gratitude, setGratitude] = useState(todayLog?.gratitude || '');
  const [promoteLesson, setPromoteLesson] = useState(false);
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonPillar, setLessonPillar] = useState<LifePillar>('Atman');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveReflection(
        reflection,
        gratitude,
        promoteLesson && lessonTitle.trim() && reflection.trim()
          ? { title: lessonTitle.trim(), pillar: lessonPillar }
          : undefined
      );
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1E221F]/40 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Sandhya Evening Closing Ritual"
    >
      <div className="w-full max-w-xl bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-6 md:p-8 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-[#A84B2F] font-medium">
              <span>Evening Sandhya</span>
              {showDevanagari && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-devanagari">सन्ध्या</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="tabular-nums-mono text-[#5E635C]">{dateKey}</span>
            </div>
            <h2 className="font-editorial text-2xl font-medium">Close the day cleanly</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Sandhya modal"
            className="p-1.5 text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0] rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Review Sankalpas */}
        {sankalpas.length > 0 && (
          <div className="bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg p-4 space-y-2">
            <p className="text-xs font-medium text-[#5E635C]">Today&apos;s Sankalpas</p>
            <ul className="space-y-1.5">
              {sankalpas.map((s) => (
                <li key={s.id} className="flex items-center justify-between text-sm">
                  <span className={s.status === 'done' ? 'line-through text-[#5E635C]' : 'text-[#1E221F]'}>
                    {s.title}
                  </span>
                  <span className="text-xs text-[#5E635C]">
                    {s.status === 'done' ? 'Completed' : 'Carries forward'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <LotusDivider />

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
              One honest reflection from today
            </label>
            <textarea
              rows={3}
              value={reflection}
              onChange={(e) => setReflection(e.target.value)}
              placeholder="What went well, what pulled focus away, or what insight deserves remembering?"
              maxLength={3000}
              className="w-full px-3.5 py-2.5 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5E635C] mb-1.5">
              One moment of gratitude or steadiness (optional)
            </label>
            <input
              type="text"
              value={gratitude}
              onChange={(e) => setGratitude(e.target.value)}
              placeholder="e.g., Uninterrupted morning run and clear focus during algorithms study"
              maxLength={1000}
              className="w-full px-3.5 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
            />
          </div>

          <div className="pt-1 space-y-3">
            <label className="flex items-center gap-2.5 text-sm text-[#1E221F] cursor-pointer">
              <input
                type="checkbox"
                checked={promoteLesson}
                onChange={(e) => setPromoteLesson(e.target.checked)}
                className="rounded border-[#E2DBD0] accent-[#2D4A3E]"
              />
              <span>Also save this reflection to Viveka Life Lessons</span>
            </label>

            {promoteLesson && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pl-6">
                <input
                  type="text"
                  value={lessonTitle}
                  onChange={(e) => setLessonTitle(e.target.value)}
                  placeholder="Life Lesson title"
                  maxLength={200}
                  className="sm:col-span-2 px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                />
                <select
                  value={lessonPillar}
                  onChange={(e) => setLessonPillar(e.target.value as LifePillar)}
                  className="px-3 py-2 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                >
                  {LIFE_PILLARS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-[#5E635C] hover:text-[#1E221F] rounded-lg transition-colors whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
            >
              {saving ? 'Closing Day...' : 'Complete Evening Sandhya'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
