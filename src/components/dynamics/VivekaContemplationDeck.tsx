import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  RefreshCw,
  RotateCw,
  Sparkles,
} from 'lucide-react';
import type { LifeLesson } from '../../types/aranya';
import { ARANYA_FLIP_SPRING, TACTILE_TAP } from '../MotionPrimitives';
import { LotusDivider } from '../SacredMotifs';

const SOURCE_KIND_LABELS: Record<NonNullable<LifeLesson['sourceKind']>, string> = {
  reflection: 'Reflection',
  book: 'Book',
  note: 'Note',
  experience: 'Experience',
};

export function computeLessonFreshnessPct(lesson: LifeLesson, todayKey: string): number {
  if (lesson.nextRevisitAt <= todayKey) return 100; // Ready/due for resurfacing
  const targetMs = new Date(`${lesson.nextRevisitAt}T00:00:00`).getTime();
  const nowMs = new Date(`${todayKey}T00:00:00`).getTime();
  if (Number.isNaN(targetMs) || Number.isNaN(nowMs)) return 50;
  const daysRemaining = Math.max(0, Math.round((targetMs - nowMs) / 86_400_000));
  const interval = Math.max(1, lesson.revisitIntervalDays || 30);
  const elapsedRatio = 1 - Math.min(1, daysRemaining / interval);
  return Math.max(8, Math.round(elapsedRatio * 100));
}

interface VivekaContemplationDeckProps {
  lessons: LifeLesson[];
  todayKey: string;
  showDevanagari: boolean;
  onReviewLesson: (lesson: LifeLesson) => Promise<void>;
}

export function VivekaContemplationDeck({
  lessons,
  todayKey,
  showDevanagari,
  onReviewLesson,
}: VivekaContemplationDeckProps) {
  const orderedDeck = useMemo(() => {
    return [...lessons].sort((a, b) => {
      const aDue = a.nextRevisitAt <= todayKey ? 1 : 0;
      const bDue = b.nextRevisitAt <= todayKey ? 1 : 0;
      if (aDue !== bDue) return bDue - aDue;
      if (a.pinned !== b.pinned) return Number(b.pinned) - Number(a.pinned);
      return a.nextRevisitAt.localeCompare(b.nextRevisitAt);
    });
  }, [lessons, todayKey]);

  const dueCount = useMemo(
    () => lessons.filter((l) => l.nextRevisitAt <= todayKey).length,
    [lessons, todayKey]
  );

  const [collapsed, setCollapsed] = useState(false);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [reviewing, setReviewing] = useState(false);

  const safeIdx = orderedDeck.length > 0 ? index % orderedDeck.length : 0;
  const activeLesson = orderedDeck[safeIdx] || null;

  // Reset flip when active card changes
  useEffect(() => {
    setFlipped(false);
  }, [activeLesson?.id]);

  // Keyboard support (Space to flip, Left/Right arrows to navigate when not in an input)
  useEffect(() => {
    if (collapsed || !activeLesson) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (e.key === 'ArrowRight' && orderedDeck.length > 1) {
        setFlipped(false);
        setIndex((i) => (i + 1) % orderedDeck.length);
      } else if (e.key === 'ArrowLeft' && orderedDeck.length > 1) {
        setFlipped(false);
        setIndex((i) => (i - 1 + orderedDeck.length) % orderedDeck.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [collapsed, activeLesson, orderedDeck.length]);

  if (!activeLesson) return null;

  const isDue = activeLesson.nextRevisitAt <= todayKey;

  const handleMarkReflected = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (reviewing) return;
    setReviewing(true);
    try {
      await onReviewLesson(activeLesson);
      setFlipped(false);
      setIndex((i) => (orderedDeck.length > 1 ? i % Math.max(1, orderedDeck.length - 1) : 0));
    } finally {
      setReviewing(false);
    }
  };

  return (
    <section className="bg-[#EFEAE0]/65 border border-[#E2DBD0] rounded-2xl p-5 md:p-6 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-xs font-medium text-[#A84B2F]">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Smriti Contemplation Deck</span>
            {showDevanagari && (
              <span className="font-devanagari text-[#5E635C] font-normal">· स्मृति मनन</span>
            )}
            <span className="tabular-nums-mono text-[#5E635C]">
              · {dueCount > 0 ? `${dueCount} due today` : 'All reflections current'}
            </span>
          </div>
          <p className="text-xs text-[#5E635C]">
            Contemplate the principle first, then click or press Space to unfold your written insight
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-[#5E635C] hover:text-[#1E221F] hover:bg-[#FFFDF9] rounded-lg transition-colors shrink-0"
        >
          {collapsed ? (
            <>
              Open Deck <ChevronDown className="w-3.5 h-3.5" />
            </>
          ) : (
            <>
              Fold <ChevronUp className="w-3.5 h-3.5" />
            </>
          )}
        </button>
      </div>

      {!collapsed && (
        <div className="max-w-2xl mx-auto pt-2 pb-3 space-y-4">
          {/* Tactile Stacked Parchment Depth */}
          <div className="relative perspective-1000 h-[290px] sm:h-[310px]">
            {orderedDeck.length > 2 && (
              <div
                aria-hidden="true"
                className="absolute inset-0 translate-y-3.5 scale-[0.95] bg-[#F7F4EC] border border-[#DFD7CA] rounded-2xl pointer-events-none"
              />
            )}
            {orderedDeck.length > 1 && (
              <div
                aria-hidden="true"
                className="absolute inset-0 translate-y-2 scale-[0.975] bg-[#FAF7F0] border border-[#E2DBD0] rounded-2xl pointer-events-none"
              />
            )}

            {/* 3D Flipping Active Parchment Card */}
            <motion.div
              animate={{ rotateY: flipped ? 180 : 0 }}
              transition={ARANYA_FLIP_SPRING}
              onClick={() => {
                if (typeof window !== 'undefined' && window.getSelection()?.toString()) return;
                setFlipped((f) => !f);
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setFlipped((f) => !f);
              }}
              aria-label={
                flipped
                  ? 'Reflection insight shown — click to flip back to principle'
                  : `Principle: ${activeLesson.title} — click to unfold insight`
              }
              className="relative w-full h-full preserve-3d cursor-pointer select-none focus:outline-none"
            >
              {/* FRONT FACE: Principle Prompt */}
              <div className="absolute inset-0 backface-hidden bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-6 sm:p-7 flex flex-col justify-between shadow-[0_6px_24px_rgba(30,34,31,0.05)] overflow-hidden">
                <div className="flex items-center justify-between gap-2 text-xs shrink-0">
                  <span className="inline-flex flex-wrap items-center gap-1.5 font-medium text-[#2D4A3E]">
                    <span className="px-2 py-0.5 bg-[#E5EFE9] rounded-md">
                      {activeLesson.pillar}
                    </span>
                    {activeLesson.sourceKind && (
                      <span className="px-2 py-0.5 bg-[#EFEAE0] text-[#5E635C] rounded-md">
                        {SOURCE_KIND_LABELS[activeLesson.sourceKind]}
                      </span>
                    )}
                    {isDue && (
                      <span className="text-[#A84B2F] font-medium">Due for reflection</span>
                    )}
                  </span>
                  <span className="tabular-nums-mono text-[#5E635C] shrink-0">
                    Card {safeIdx + 1} / {orderedDeck.length}
                  </span>
                </div>

                <div className="my-auto py-4 text-center space-y-3 overflow-y-auto">
                  <h3 className="font-editorial text-xl sm:text-2xl font-medium text-[#1E221F] leading-snug max-w-lg mx-auto">
                    {activeLesson.title}
                  </h3>
                  {activeLesson.context && (
                    <p className="text-xs text-[#5E635C] italic">{activeLesson.context}</p>
                  )}
                </div>

                <div className="space-y-2 shrink-0">
                  <LotusDivider className="max-w-[160px] mx-auto" />
                  <p className="text-[11px] text-center text-[#5E635C] flex items-center justify-center gap-1.5">
                    <RotateCw className="w-3 h-3 text-[#A84B2F]" />
                    Pause &amp; reflect · Click card (or Space) to unfold insight
                  </p>
                </div>
              </div>

              {/* BACK FACE: Written Insight (Cleanly Scrollable up to 15,000 chars) & Spaced Resurfacing Action */}
              <div className="absolute inset-0 backface-hidden rotate-y-180 bg-[#FFFDF9] border border-[#2D4A3E]/35 rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-3 shadow-[0_8px_28px_rgba(30,34,31,0.07)] overflow-hidden">
                <div className="flex items-center justify-between gap-2 text-xs text-[#5E635C] shrink-0">
                  <span className="inline-flex flex-wrap items-center gap-1.5 font-semibold text-[#2D4A3E]">
                    <span>{activeLesson.pillar} · Recorded Insight</span>
                    {activeLesson.sourceKind && (
                      <span className="px-2 py-0.5 bg-[#EFEAE0] text-[#5E635C] font-medium rounded-md">
                        {SOURCE_KIND_LABELS[activeLesson.sourceKind]}
                      </span>
                    )}
                  </span>
                  <span className="tabular-nums-mono shrink-0">
                    Every {activeLesson.revisitIntervalDays}d
                  </span>
                </div>

                <div
                  onClick={(e) => e.stopPropagation()}
                  onWheel={(e) => e.stopPropagation()}
                  className="flex-1 min-h-0 overflow-y-auto pr-1.5 select-text cursor-text"
                >
                  <p className="text-sm text-[#1E221F] leading-relaxed whitespace-pre-wrap">
                    {activeLesson.insight}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#EFEAE0] shrink-0">
                  <span className="text-[11px] text-[#5E635C] tabular-nums-mono">
                    Next revisit: {activeLesson.nextRevisitAt}
                  </span>
                  <motion.button
                    type="button"
                    whileTap={TACTILE_TAP}
                    disabled={reviewing}
                    onClick={(e) => void handleMarkReflected(e)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3 h-3 ${reviewing ? 'animate-spin' : ''}`} />
                    Mark Reflected · +{activeLesson.revisitIntervalDays}d
                  </motion.button>
                </div>
              </div>
            </motion.div>
          </div>

          {/* Deck Navigation Controls */}
          {orderedDeck.length > 1 && (
            <div className="flex items-center justify-center gap-3 pt-1">
              <motion.button
                type="button"
                whileTap={TACTILE_TAP}
                onClick={() => {
                  setFlipped(false);
                  setIndex((i) => (i - 1 + orderedDeck.length) % orderedDeck.length);
                }}
                className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#5E635C] hover:text-[#1E221F] bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </motion.button>
              <motion.button
                type="button"
                whileTap={TACTILE_TAP}
                onClick={() => setFlipped((f) => !f)}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#2D4A3E] bg-[#FFFDF9] border border-[#E2DBD0] hover:border-[#2D4A3E] rounded-lg"
              >
                <RotateCw className="w-3 h-3" />
                {flipped ? 'Show Prompt' : 'Unfold Insight'}
              </motion.button>
              <motion.button
                type="button"
                whileTap={TACTILE_TAP}
                onClick={() => {
                  setFlipped(false);
                  setIndex((i) => (i + 1) % orderedDeck.length);
                }}
                className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#5E635C] hover:text-[#1E221F] bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </motion.button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
