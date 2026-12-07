import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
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
import type { CourseItem, NoteItem } from '../../types/aranya';
import type { StudyNoteSource } from '../../lib/activeRecallEngine';
import { ARANYA_EASE, ARANYA_SPRING, TACTILE_TAP } from '../MotionPrimitives';
import { BinduMark } from '../SacredMotifs';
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

interface ActiveRecallSessionModalProps {
  primaryNote: NoteItem;
  liveTitle: string;
  liveContent: string;
  allNotes: NoteItem[];
  linkedCourse?: CourseItem;
  showDevanagari: boolean;
  initialMethod?: ActiveRecallMethodId;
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
  showDevanagari,
  initialMethod = 'blurting',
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

  // Sibling notes (prioritize same course, then same collection)
  const siblingCandidates = useMemo(() => {
    return allNotes
      .filter((n) => n.id !== primaryNote.id && n.content.trim().length > 0)
      .sort((a, b) => {
        const aSameCourse =
          primaryNote.linkedCourseId && a.linkedCourseId === primaryNote.linkedCourseId ? 1 : 0;
        const bSameCourse =
          primaryNote.linkedCourseId && b.linkedCourseId === primaryNote.linkedCourseId ? 1 : 0;
        if (aSameCourse !== bSameCourse) return bSameCourse - aSameCourse;
        const aSameCol = a.collection === primaryNote.collection ? 1 : 0;
        const bSameCol = b.collection === primaryNote.collection ? 1 : 0;
        return bSameCol - aSameCol;
      });
  }, [allNotes, primaryNote]);

  const activeSources = useMemo<StudyNoteSource[]>(() => {
    const base: StudyNoteSource = {
      id: primaryNote.id,
      title: liveTitle.trim() || primaryNote.title,
      content: liveContent,
    };
    const extras = extraNoteIds
      .map((id) => allNotes.find((n) => n.id === id))
      .filter((n): n is NoteItem => Boolean(n))
      .map((n) => ({
        id: n.id,
        title: n.title,
        content: n.content,
      }));
    return [base, ...extras];
  }, [primaryNote, liveTitle, liveContent, extraNoteIds, allNotes]);

  const formatClock = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const elapsedMins = Math.max(1, Math.round(elapsedSec / 60));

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
                {liveTitle.trim() || primaryNote.title}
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
          {method === 'blurting' && (
            <BlurtingStudio
              sources={activeSources}
              onSaveAsNote={onSaveRevisionAsNote}
            />
          )}
          {method === 'practice-exam' && (
            <PracticeExamStudio sources={activeSources} />
          )}
          {method === 'flashcards' && (
            <SpacedFlashcardsStudio
              primaryNoteId={primaryNote.id}
              sources={activeSources}
            />
          )}
          {method === 'feynman' && <FeynmanStudio sources={activeSources} />}
          {method === 'concept-map' && (
            <ConceptMapStudio sources={activeSources} />
          )}
        </div>
      </main>
    </motion.div>
  );
}
