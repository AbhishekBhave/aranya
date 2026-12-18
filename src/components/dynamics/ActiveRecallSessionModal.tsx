import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpen,
  BookOpenCheck,
  Check,
  Clock,
  FileText,
  GitFork,
  Layers,
  Mic,
  PenLine,
  Plus,
  X,
} from 'lucide-react';
import type {
  CourseItem,
  NoteItem,
  SrsCardItem,
  StudyAttemptSummary,
  StudyDeckItem,
} from '../../types/aranya';
import type { StudyNoteSource } from '../../lib/activeRecallEngine';
import { ARANYA_EASE, ARANYA_SPRING, TACTILE_TAP } from '../MotionPrimitives';
import { BinduMark } from '../SacredMotifs';
import { getCanonicalStudyDeckId } from '../../lib/studyDeckSync';
import { makeSafeId } from '../../lib/firestore';
import { BlurtingStudio } from './study/BlurtingStudio';
import { PracticeExamStudio } from './study/PracticeExamStudio';
import { SpacedFlashcardsStudio } from './study/SpacedFlashcardsStudio';
import { FeynmanStudio } from './study/FeynmanStudio';
import { ConceptMapStudio } from './study/ConceptMapStudio';

export type ActiveRecallMethodId =
  | 'blurting'
  | 'practice-exam'
  | 'flashcards'
  | 'feynman'
  | 'concept-map';

const STUDY_METHODS: {
  id: ActiveRecallMethodId;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'blurting',
    label: 'Blurting',
    subtitle: 'Blank sheet → Red-pen gaps',
    icon: PenLine,
  },
  {
    id: 'practice-exam',
    label: 'Self-Test & Exam',
    subtitle: 'Note prompts & timed paper',
    icon: BookOpenCheck,
  },
  {
    id: 'flashcards',
    label: 'Spaced Flashcards',
    subtitle: 'SM-2 interval queue',
    icon: Layers,
  },
  {
    id: 'feynman',
    label: 'Feynman Teach',
    subtitle: 'Speak aloud in plain words',
    icon: Mic,
  },
  {
    id: 'concept-map',
    label: 'Memory Map',
    subtitle: 'Draw links from scratch',
    icon: GitFork,
  },
];

export type RecordStudyAttemptInputHandler = (input: {
  deckId?: string;
  title?: string;
  courseId?: string;
  moduleId?: string;
  primaryNoteId?: string;
  attempt: StudyAttemptSummary;
  updatedCards?: SrsCardItem[];
}) => Promise<string | void>;

export type RecordStudyAttemptSummaryHandler = (
  attempt: Omit<StudyAttemptSummary, 'id' | 'completedAtIso'>
) => Promise<void>;

interface ActiveRecallSessionModalProps {
  primaryNote?: NoteItem;
  liveTitle?: string;
  liveContent?: string;
  allNotes: NoteItem[];
  linkedCourse?: CourseItem;
  courseNotes?: NoteItem[];
  initialSources?: StudyNoteSource[];
  studyDeck?: StudyDeckItem;
  studyDecks?: StudyDeckItem[];
  moduleScopeId?: string;
  showDevanagari: boolean;
  initialMethod?: ActiveRecallMethodId;
  onSaveStudyCards?: (cards: SrsCardItem[]) => Promise<void>;
  onUpsertStudyDeck?: (input: {
    deckId?: string;
    title: string;
    courseId?: string;
    moduleId?: string;
    primaryNoteId?: string;
    cards: SrsCardItem[];
    recentAttempts?: StudyAttemptSummary[];
  }) => Promise<string | void>;
  onRecordStudyAttempt?: RecordStudyAttemptSummaryHandler | RecordStudyAttemptInputHandler;
  onSaveRevisionAsNote?: (title: string, content: string) => Promise<void>;
  onLogCourseMinutes?: (courseId: string, minutes: number) => Promise<void>;
  onClose: () => void;
}

export function ActiveRecallSessionModal({
  primaryNote,
  liveTitle,
  liveContent,
  allNotes,
  linkedCourse,
  courseNotes,
  initialSources,
  studyDeck,
  studyDecks,
  moduleScopeId,
  showDevanagari,
  initialMethod = 'blurting',
  onSaveStudyCards,
  onUpsertStudyDeck,
  onRecordStudyAttempt,
  onSaveRevisionAsNote,
  onLogCourseMinutes,
  onClose,
}: ActiveRecallSessionModalProps) {
  const [method, setMethod] = useState<ActiveRecallMethodId>(initialMethod);
  const [extraNoteIds, setExtraNoteIds] = useState<string[]>([]);
  const [showScopeDrawer, setShowScopeDrawer] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [loggingExit, setLoggingExit] = useState(false);

  // Live session timer
  useEffect(() => {
    const id = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Prevent background page scroll while full-screen study session is open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Escape key closes modal when not focused inside an input/textarea
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const baseSources = useMemo<StudyNoteSource[]>(() => {
    if (primaryNote) {
      return [
        {
          id: primaryNote.id,
          title: (liveTitle || '').trim() || primaryNote.title,
          content: liveContent ?? primaryNote.content,
        },
      ];
    }
    if (initialSources) {
      return initialSources.filter((s) => s.content.trim().length > 0);
    }
    const resolvedNotes =
      courseNotes ??
      (linkedCourse ? allNotes.filter((n) => n.linkedCourseId === linkedCourse.id) : []);
    return resolvedNotes
      .filter((n) => n.content.trim().length > 0)
      .map((n) => ({
        id: n.id,
        title: n.title,
        content: n.content,
      }));
  }, [primaryNote, liveTitle, liveContent, initialSources, courseNotes, linkedCourse, allNotes]);

  const baseSourceIds = useMemo(
    () => new Set(baseSources.map((s) => s.id)),
    [baseSources]
  );

  // Sibling notes (prioritize same course, then same collection)
  const siblingCandidates = useMemo(() => {
    const targetCourseId = primaryNote?.linkedCourseId || linkedCourse?.id;
    return allNotes
      .filter((n) => !baseSourceIds.has(n.id) && n.content.trim().length > 0)
      .sort((a, b) => {
        const aSameCourse = targetCourseId && a.linkedCourseId === targetCourseId ? 1 : 0;
        const bSameCourse = targetCourseId && b.linkedCourseId === targetCourseId ? 1 : 0;
        if (aSameCourse !== bSameCourse) return bSameCourse - aSameCourse;
        if (primaryNote) {
          const aSameCol = a.collection === primaryNote.collection ? 1 : 0;
          const bSameCol = b.collection === primaryNote.collection ? 1 : 0;
          return bSameCol - aSameCol;
        }
        return 0;
      });
  }, [allNotes, baseSourceIds, primaryNote, linkedCourse]);

  const activeSources = useMemo<StudyNoteSource[]>(() => {
    const extras = extraNoteIds
      .map((id) => allNotes.find((n) => n.id === id))
      .filter((n): n is NoteItem => Boolean(n) && !baseSourceIds.has(n!.id))
      .map((n) => ({
        id: n.id,
        title: n.title,
        content: n.content,
      }));
    return [...baseSources, ...extras];
  }, [baseSources, extraNoteIds, allNotes, baseSourceIds]);

  const hasStudySources = useMemo(
    () => activeSources.some((s) => s.content.trim().length > 0),
    [activeSources]
  );

  const resolvedCourseId = linkedCourse?.id || primaryNote?.linkedCourseId || undefined;
  const resolvedModuleScopeId = moduleScopeId ?? primaryNote?.linkedModuleId ?? undefined;

  const canonicalDeckId = useMemo(
    () =>
      getCanonicalStudyDeckId({
        courseId: resolvedCourseId,
        noteId: primaryNote?.id,
      }),
    [resolvedCourseId, primaryNote?.id]
  );

  const resolvedStudyDeck = useMemo(
    () =>
      studyDeck ??
      studyDecks?.find(
        (d) =>
          d.id === canonicalDeckId ||
          (resolvedCourseId && d.courseId === resolvedCourseId) ||
          (primaryNote?.id && d.primaryNoteId === primaryNote.id)
      ),
    [studyDeck, studyDecks, canonicalDeckId, resolvedCourseId, primaryNote?.id]
  );

  const scopedModule = useMemo(
    () =>
      resolvedModuleScopeId && linkedCourse
        ? linkedCourse.modules.find((m) => m.id === resolvedModuleScopeId) || null
        : null,
    [resolvedModuleScopeId, linkedCourse]
  );

  const sessionTitle = useMemo(() => {
    if (primaryNote) {
      return (liveTitle || '').trim() || primaryNote.title;
    }
    if (scopedModule && linkedCourse) {
      return `${linkedCourse.code || linkedCourse.title} · ${scopedModule.title}`;
    }
    if (linkedCourse) {
      return linkedCourse.title;
    }
    return initialSources?.[0]?.title || 'Active Recall Session';
  }, [primaryNote, liveTitle, scopedModule, linkedCourse, initialSources]);

  const resolvedSaveStudyCards = useMemo(() => {
    if (onSaveStudyCards) return onSaveStudyCards;
    if (!onUpsertStudyDeck) return undefined;
    return async (cards: SrsCardItem[]) => {
      await onUpsertStudyDeck({
        deckId: canonicalDeckId,
        title: linkedCourse
          ? `${linkedCourse.code ? `${linkedCourse.code} · ` : ''}${linkedCourse.title}`
          : sessionTitle,
        courseId: resolvedCourseId,
        moduleId: resolvedModuleScopeId,
        primaryNoteId: primaryNote?.id,
        cards,
      });
    };
  }, [
    onSaveStudyCards,
    onUpsertStudyDeck,
    canonicalDeckId,
    linkedCourse,
    sessionTitle,
    resolvedCourseId,
    resolvedModuleScopeId,
    primaryNote?.id,
  ]);

  const resolvedRecordAttempt = useMemo<RecordStudyAttemptSummaryHandler | undefined>(() => {
    if (!onRecordStudyAttempt) return undefined;
    if (onUpsertStudyDeck && !onSaveStudyCards) {
      const inputHandler = onRecordStudyAttempt as RecordStudyAttemptInputHandler;
      return async (attempt) => {
        const fullAttempt: StudyAttemptSummary = {
          id: makeSafeId('att'),
          method: attempt.method,
          scorePct: attempt.scorePct,
          durationMins: attempt.durationMins,
          completedAtIso: new Date().toISOString(),
        };
        await inputHandler({
          deckId: canonicalDeckId,
          title: linkedCourse
            ? `${linkedCourse.code ? `${linkedCourse.code} · ` : ''}${linkedCourse.title}`
            : sessionTitle,
          courseId: resolvedCourseId,
          moduleId: resolvedModuleScopeId,
          primaryNoteId: primaryNote?.id,
          attempt: fullAttempt,
        });
      };
    }
    return onRecordStudyAttempt as RecordStudyAttemptSummaryHandler;
  }, [
    onRecordStudyAttempt,
    onUpsertStudyDeck,
    onSaveStudyCards,
    canonicalDeckId,
    linkedCourse,
    sessionTitle,
    resolvedCourseId,
    resolvedModuleScopeId,
    primaryNote?.id,
  ]);

  const formatClock = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const elapsedMins = Math.max(1, Math.round(elapsedSec / 60));
  const cloudCardCount = resolvedStudyDeck?.cards.length || 0;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.985 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.985 }}
      transition={{ duration: 0.24, ease: ARANYA_EASE }}
      role="dialog"
      aria-modal="true"
      aria-label="Full-Screen Active Recall Study Session"
      className="fixed inset-0 z-50 bg-[#F7F4EC] text-[#1E221F] flex flex-col overflow-hidden"
    >
      {/* Full-Screen Top Study Session Bar */}
      <header className="px-5 md:px-8 py-3.5 bg-[#EFEAE0]/95 border-b border-[#E2DBD0] flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#FFFDF9] border border-[#E2DBD0] flex items-center justify-center shrink-0">
            <BinduMark size={18} className="text-[#A84B2F] animate-bindu-breathe" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] text-[#5E635C]">
              <span className="font-semibold text-[#2D4A3E] uppercase tracking-wider">
                Active Recall Session
              </span>
              {showDevanagari && (
                <span className="font-devanagari text-[#A84B2F]">· अभ्यास मण्डप</span>
              )}
              {linkedCourse && (
                <span>
                  · {linkedCourse.code || linkedCourse.title}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <h2 className="font-editorial text-lg sm:text-xl font-medium text-[#1E221F] truncate max-w-md">
                {sessionTitle}
                {extraNoteIds.length > 0 && ` + ${extraNoteIds.length} more`}
              </h2>

              {siblingCandidates.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowScopeDrawer((s) => !s)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap ${
                    showScopeDrawer || extraNoteIds.length > 0
                      ? 'bg-[#E5EFE9] border-[#2D4A3E]/40 text-[#223A30]'
                      : 'bg-[#FFFDF9] border-[#E2DBD0] text-[#5E635C] hover:text-[#1E221F]'
                  }`}
                >
                  <Plus className="w-3 h-3" />
                  {extraNoteIds.length > 0
                    ? `${activeSources.length} Notes in Session`
                    : 'Combine Notes'}
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FFFDF9] border border-[#E2DBD0] text-xs font-medium tabular-nums-mono text-[#1E221F]">
            <Clock className="w-3.5 h-3.5 text-[#2D4A3E]" />
            {formatClock(elapsedSec)}
          </span>

          {linkedCourse && onLogCourseMinutes && elapsedSec >= 45 && (
            <motion.button
              type="button"
              whileTap={TACTILE_TAP}
              disabled={loggingExit}
              onClick={async () => {
                setLoggingExit(true);
                try {
                  await onLogCourseMinutes(linkedCourse.id, elapsedMins);
                } finally {
                  onClose();
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-xl whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              Log {elapsedMins}m to {linkedCourse.code || 'Course'} &amp; Finish
            </motion.button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#5E635C] hover:text-[#1E221F] bg-[#FFFDF9] border border-[#E2DBD0] hover:bg-[#FAF6EE] rounded-xl transition-colors"
          >
            <X className="w-4 h-4" />
            Exit Session
          </button>
        </div>
      </header>

      {/* Expandable Multi-Note Session Scope Drawer */}
      <AnimatePresence initial={false}>
        {showScopeDrawer && siblingCandidates.length > 0 && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="bg-[#FAF6EE] border-b border-[#DFD7C8] px-5 md:px-8 py-3 overflow-hidden shrink-0"
          >
            <div className="max-w-[1320px] mx-auto space-y-2">
              <p className="text-xs font-medium text-[#5E635C]">
                Include additional lecture notes in this study session (great for unit quizzes &amp; synthesis):
              </p>
              <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto">
                {siblingCandidates.slice(0, 16).map((cand) => {
                  const included = extraNoteIds.includes(cand.id);
                  return (
                    <button
                      key={cand.id}
                      type="button"
                      onClick={() =>
                        setExtraNoteIds((prev) =>
                          prev.includes(cand.id)
                            ? prev.filter((x) => x !== cand.id)
                            : [...prev, cand.id]
                        )
                      }
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                        included
                          ? 'bg-[#2D4A3E] text-[#FFFDF9] border-[#2D4A3E]'
                          : 'bg-[#FFFDF9] text-[#1E221F] border-[#E2DBD0] hover:border-[#2D4A3E]'
                      }`}
                    >
                      <FileText className="w-3 h-3 shrink-0" />
                      <span className="truncate max-w-[220px]">{cand.title}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 5-Method Active Recall Navigation Ribbon */}
      <div className="px-5 md:px-8 py-3 bg-[#F7F4EC] border-b border-[#E2DBD0] shrink-0 overflow-x-auto">
        <div className="max-w-[1320px] mx-auto flex items-center gap-2 min-w-max">
          {STUDY_METHODS.map((m) => {
            const Icon = m.icon;
            const active = method === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setMethod(m.id)}
                className={`relative flex items-center gap-2.5 px-4 py-2.5 rounded-xl text-left transition-colors ${
                  active ? 'text-[#1E221F]' : 'text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0]/60'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="active-recall-method-pill"
                    transition={ARANYA_SPRING}
                    className="absolute inset-0 bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl shadow-xs"
                  />
                )}
                <Icon
                  className={`w-4 h-4 relative z-10 shrink-0 ${
                    active ? 'text-[#A84B2F]' : 'text-[#5E635C]'
                  }`}
                />
                <div className="relative z-10 leading-tight">
                  <p className="text-xs font-semibold whitespace-nowrap">{m.label}</p>
                  <p className="text-[10.5px] text-[#5E635C] whitespace-nowrap">{m.subtitle}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Full-Screen Active Recall Arena */}
      <main className="flex-1 overflow-y-auto px-5 md:px-8 py-6">
        <div className="max-w-[1320px] mx-auto pb-12">
          {!hasStudySources && method !== 'flashcards' ? (
            <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-10 text-center space-y-4 max-w-xl mx-auto mt-6">
              <BookOpen className="w-7 h-7 text-[#A84B2F] mx-auto" />
              <h3 className="font-editorial text-2xl font-medium text-[#1E221F]">
                No Study Notes in This Scope Yet
              </h3>
              <p className="text-sm text-[#5E635C] leading-relaxed">
                {scopedModule
                  ? `Module "${scopedModule.title}" doesn't have any linked notes yet. Link a note to this module or combine other notes to practice ${STUDY_METHODS.find((m) => m.id === method)?.label}.`
                  : 'Connect or write at least one course note to unlock Blurting, Mock Exams, Feynman teaching, and Memory Mapping.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                {cloudCardCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setMethod('flashcards')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-xl"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Review Cloud Flashcards ({cloudCardCount})
                  </button>
                )}
                {siblingCandidates.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowScopeDrawer(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#1E221F] bg-[#EFEAE0] hover:bg-[#E2DBD0] rounded-xl"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Combine Notes
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {method === 'blurting' && (
                <BlurtingStudio
                  sources={activeSources}
                  onSaveAsNote={onSaveRevisionAsNote}
                  onRecordAttempt={resolvedRecordAttempt}
                />
              )}
              {method === 'practice-exam' && (
                <PracticeExamStudio
                  sources={activeSources}
                  onRecordAttempt={resolvedRecordAttempt}
                />
              )}
              {method === 'flashcards' && (
                <SpacedFlashcardsStudio
                  primaryNoteId={primaryNote?.id}
                  sources={activeSources}
                  studyDeck={resolvedStudyDeck}
                  moduleScopeId={resolvedModuleScopeId}
                  onSaveStudyCards={resolvedSaveStudyCards}
                  onRecordAttempt={resolvedRecordAttempt}
                />
              )}
              {method === 'feynman' && (
                <FeynmanStudio
                  sources={activeSources}
                  onRecordAttempt={resolvedRecordAttempt}
                />
              )}
              {method === 'concept-map' && (
                <ConceptMapStudio
                  sources={activeSources}
                  onRecordAttempt={resolvedRecordAttempt}
                />
              )}
            </>
          )}
        </div>
      </main>
    </motion.div>
  );
}
