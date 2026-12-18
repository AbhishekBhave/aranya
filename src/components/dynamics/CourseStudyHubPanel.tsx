import React, { useEffect, useMemo, useRef } from 'react';
import { motion } from 'motion/react';
import {
  BookOpenCheck,
  GitFork,
  Layers,
  Mic,
  PenLine,
  Sparkles,
} from 'lucide-react';
import {
  countDueSrsCards,
  extractLegacyLocalStorageDecks,
  markLegacyDecksMigrated,
  type LegacyExtractedDeck,
} from '../../lib/studyDeckSync';
import type {
  CourseItem,
  NoteItem,
  StudyAttemptSummary,
  StudyDeckItem,
} from '../../types/aranya';
import { TACTILE_TAP } from '../MotionPrimitives';
import type { ActiveRecallMethodId } from './ActiveRecallSessionModal';

const LAUNCHER_METHODS: {
  id: ActiveRecallMethodId;
  label: string;
  caption: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'flashcards',
    label: 'Spaced Flashcards',
    caption: 'SM-2 queue',
    icon: Layers,
  },
  {
    id: 'practice-exam',
    label: 'Mock Exam',
    caption: 'Self-test & timed',
    icon: BookOpenCheck,
  },
  {
    id: 'blurting',
    label: 'Blurting',
    caption: 'Red-pen gaps',
    icon: PenLine,
  },
  {
    id: 'feynman',
    label: 'Feynman Teach',
    caption: 'Plain words',
    icon: Mic,
  },
  {
    id: 'concept-map',
    label: 'Memory Map',
    caption: 'Link from memory',
    icon: GitFork,
  },
];

const METHOD_DISPLAY_LABEL: Record<StudyAttemptSummary['method'], string> = {
  flashcards: 'Flashcards',
  'practice-exam': 'Mock Exam',
  blurting: 'Blurting',
  feynman: 'Feynman',
  'concept-map': 'Memory Map',
};

interface CourseStudyHubPanelProps {
  course: CourseItem;
  courseNotes: NoteItem[];
  allNotes: NoteItem[];
  studyDeck?: StudyDeckItem;
  selectedModuleId: string;
  onSelectModuleId: (moduleId: string) => void;
  showDevanagari: boolean;
  onLaunchMethod: (method: ActiveRecallMethodId, moduleId?: string) => void;
  onMigrateLegacyDecks?: (decks: LegacyExtractedDeck[]) => Promise<void>;
}

export function CourseStudyHubPanel({
  course,
  courseNotes,
  allNotes,
  studyDeck,
  selectedModuleId,
  onSelectModuleId,
  showDevanagari,
  onLaunchMethod,
  onMigrateLegacyDecks,
}: CourseStudyHubPanelProps) {
  const onMigrateRef = useRef(onMigrateLegacyDecks);
  onMigrateRef.current = onMigrateLegacyDecks;

  const migratedSignatureRef = useRef<string | null>(null);
  const migrationSignature = `${course.id}:${allNotes.length}`;

  useEffect(() => {
    const migrateFn = onMigrateRef.current;
    if (!migrateFn || typeof window === 'undefined') return;
    if (migratedSignatureRef.current === migrationSignature) return;

    const extracted = extractLegacyLocalStorageDecks(window.localStorage, allNotes);
    if (extracted.length === 0) {
      migratedSignatureRef.current = migrationSignature;
      return;
    }

    migratedSignatureRef.current = migrationSignature;
    let cancelled = false;
    void migrateFn(extracted)
      .then(() => {
        if (cancelled) return;
        markLegacyDecksMigrated(
          window.localStorage,
          extracted.flatMap((d) => d.sourceNoteIds)
        );
      })
      .catch(() => {
        migratedSignatureRef.current = null;
      });

    return () => {
      cancelled = true;
    };
  }, [migrationSignature, allNotes]);

  const allCards = studyDeck?.cards || [];
  const totalCloudCards = allCards.length;
  const dueTodayCount = useMemo(() => countDueSrsCards(allCards), [allCards]);

  const recentAttempts = useMemo(() => {
    const attempts = studyDeck?.recentAttempts || [];
    return [...attempts].slice(-4).reverse();
  }, [studyDeck?.recentAttempts]);

  const moduleNoteCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const mod of course.modules) {
      const linkedSet = new Set(mod.linkedNoteIds || []);
      const count = courseNotes.filter(
        (n) => n.linkedModuleId === mod.id || linkedSet.has(n.id)
      ).length;
      counts.set(mod.id, count);
    }
    return counts;
  }, [course.modules, courseNotes]);

  const activeScopeId = selectedModuleId === 'ALL' ? undefined : selectedModuleId;
  const activeScopeNoteCount = useMemo(() => {
    if (!activeScopeId) return courseNotes.length;
    return moduleNoteCounts.get(activeScopeId) ?? 0;
  }, [activeScopeId, courseNotes.length, moduleNoteCounts]);

  return (
    <section
      aria-label="Active Recall Study Hub"
      className="bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl p-4 sm:p-5 space-y-4"
    >
      {/* Top Hub Header & Cloud SRS Stats */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#2D4A3E]">
              <Sparkles className="w-3.5 h-3.5 text-[#A84B2F]" />
              Active Recall Study Hub
            </span>
            {showDevanagari && (
              <span className="font-devanagari text-[#A84B2F] text-xs">· स्मृति अभ्यास</span>
            )}
          </div>
          <p className="text-xs text-[#5E635C]">
            Launch spaced flashcards, mock exams, or closed-book recall directly from this track&apos;s notes.
          </p>
        </div>

        {/* Due Today & Cloud Card Counters */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="px-3 py-1.5 rounded-lg bg-[#FFFDF9] border border-[#E2DBD0] text-center min-w-[84px]">
            <p className="text-[10px] uppercase tracking-wider text-[#5E635C]">Due Today</p>
            <p
              className={`text-sm font-semibold tabular-nums-mono ${
                dueTodayCount > 0 ? 'text-[#A84B2F]' : 'text-[#2D4A3E]'
              }`}
            >
              {dueTodayCount}
            </p>
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-[#FFFDF9] border border-[#E2DBD0] text-center min-w-[84px]">
            <p className="text-[10px] uppercase tracking-wider text-[#5E635C]">Cloud Cards</p>
            <p className="text-sm font-semibold tabular-nums-mono text-[#1E221F]">
              {totalCloudCards}
            </p>
          </div>
        </div>
      </div>

      {/* Recent Session Mastery Badges */}
      {recentAttempts.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-[#5E635C] font-medium mr-1">Recent Mastery:</span>
          {recentAttempts.map((att) => (
            <span
              key={att.id}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FFFDF9] border border-[#E2DBD0] text-[#1E221F] tabular-nums-mono"
            >
              <span className="text-[#2D4A3E] font-medium">
                {METHOD_DISPLAY_LABEL[att.method]}
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  att.scorePct >= 80
                    ? 'text-[#2E6F40] font-semibold'
                    : att.scorePct >= 60
                      ? 'text-[#A84B2F] font-semibold'
                      : 'text-[#B03A3A] font-semibold'
                }
              >
                {att.scorePct}%
              </span>
            </span>
          ))}
        </div>
      )}

      {/* Optional Module Scope Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1 border-t border-[#E2DBD0]/80">
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor={`course-study-scope-${course.id}`}
            className="text-xs font-medium text-[#5E635C]"
          >
            Study Scope:
          </label>
          <select
            id={`course-study-scope-${course.id}`}
            value={selectedModuleId}
            onChange={(e) => onSelectModuleId(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium bg-[#FFFDF9] border border-[#E2DBD0] hover:border-[#2D4A3E] text-[#1E221F] rounded-lg max-w-xs focus:outline-none focus:border-[#2D4A3E]"
          >
            <option value="ALL">All Course Notes ({courseNotes.length})</option>
            {course.modules.map((mod, idx) => (
              <option key={mod.id} value={mod.id}>
                {idx + 1}. {mod.title} ({moduleNoteCounts.get(mod.id) ?? 0} notes)
              </option>
            ))}
          </select>
        </div>

        <span className="text-[11px] text-[#5E635C] tabular-nums-mono">
          {activeScopeNoteCount} note source{activeScopeNoteCount === 1 ? '' : 's'} in scope
        </span>
      </div>

      {/* 5-Method Active Recall Launcher */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
        {LAUNCHER_METHODS.map((m) => {
          const Icon = m.icon;
          const isFlashcards = m.id === 'flashcards';
          return (
            <motion.button
              key={m.id}
              type="button"
              whileTap={TACTILE_TAP}
              onClick={() => onLaunchMethod(m.id, activeScopeId)}
              className={`min-h-[58px] p-2.5 rounded-xl border text-left transition-colors flex flex-col justify-between gap-1 ${
                isFlashcards && dueTodayCount > 0
                  ? 'bg-[#FFFDF9] border-[#A84B2F]/45 hover:border-[#A84B2F] shadow-2xs'
                  : 'bg-[#FFFDF9] border-[#E2DBD0] hover:border-[#2D4A3E] hover:bg-[#FAF7F0]'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <Icon
                  className={`w-3.5 h-3.5 ${
                    isFlashcards && dueTodayCount > 0 ? 'text-[#A84B2F]' : 'text-[#2D4A3E]'
                  }`}
                />
                {isFlashcards && dueTodayCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-[#F6E9E4] text-[#A84B2F] text-[10px] font-semibold tabular-nums-mono">
                    {dueTodayCount} due
                  </span>
                )}
              </div>
              <div>
                <p className="text-xs font-semibold text-[#1E221F] leading-tight">{m.label}</p>
                <p className="text-[10.5px] text-[#5E635C] leading-tight mt-0.5">{m.caption}</p>
              </div>
            </motion.button>
          );
        })}
      </div>
    </section>
  );
}
