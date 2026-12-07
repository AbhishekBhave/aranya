import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Loader2, RotateCcw, RotateCw, Sparkles } from 'lucide-react';
import {
  extractInstantFlashcards,
  previewSrsIntervalLabel,
  scheduleSrsReview,
  type SrsFlashcard,
  type SrsRating,
  type StudyNoteSource,
} from '../../../lib/activeRecallEngine';
import { generateStudySessionMaterial } from '../../../lib/api';
import { ARANYA_FLIP_SPRING, TACTILE_TAP } from '../../MotionPrimitives';
import { RichMarkdown } from '../../RichMarkdown';

interface SpacedFlashcardsStudioProps {
  primaryNoteId: string;
  sources: StudyNoteSource[];
}

export function SpacedFlashcardsStudio({
  primaryNoteId,
  sources,
}: SpacedFlashcardsStudioProps) {
  const storageKey = `aranya_srs_deck_v1_${primaryNoteId}`;

  const [deck, setDeck] = useState<SrsFlashcard[]>(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as SrsFlashcard[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Fall back to instant local extraction
    }
    return extractInstantFlashcards(sources);
  });

  // Session queue holds card IDs in review order (missed cards re-insert 2 slots ahead)
  const [queue, setQueue] = useState<string[]>(() => deck.map((c) => c.id));
  const [graduatedCount, setGraduatedCount] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [scratchAttempt, setScratchAttempt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Persist SRS intervals locally whenever deck updates
  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(deck));
    } catch {
      // Ignore storage quota errors
    }
  }, [deck, storageKey]);

  const cardMap = useMemo(() => new Map(deck.map((c) => [c.id, c])), [deck]);
  const activeCardId = queue[0] || null;
  const activeCard = activeCardId ? cardMap.get(activeCardId) || null : null;

  const handleGradeCard = (rating: SrsRating) => {
    if (!activeCard) return;
    const { updated, requeueInSession } = scheduleSrsReview(activeCard, rating);

    setDeck((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    setFlipped(false);
    setScratchAttempt('');

    setQueue((prev) => {
      const rest = prev.slice(1);
      if (requeueInSession) {
        const insertAt = Math.min(2, rest.length);
        const nextQ = [...rest];
        nextQ.splice(insertAt, 0, updated.id);
        return nextQ;
      }
      setGraduatedCount((g) => g + 1);
      return rest;
    });
  };

  // Keyboard shortcuts: Space flips, 1/2/3/4 rate card once flipped
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!activeCard) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (flipped) {
        if (e.key === '1') handleGradeCard('again');
        if (e.key === '2') handleGradeCard('hard');
        if (e.key === '3') handleGradeCard('good');
        if (e.key === '4') handleGradeCard('easy');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const handleGenerateGeminiDeck = async () => {
    if (generating) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await generateStudySessionMaterial({
        mode: 'flashcards',
        sources: sources.map((s) => ({ title: s.title, content: s.content })),
        count: 10,
      });
      if (res.cards && res.cards.length > 0) {
        const now = Date.now();
        const fresh: SrsFlashcard[] = res.cards.map((c, idx) => ({
          id: `ai-srs-${now}-${idx}`,
          front: c.front,
          back: c.back,
          topic: c.topic || 'Concept',
          sourceRef: c.sourceRef || sources[0]?.title,
          repetitions: 0,
          intervalDays: 0,
          easeFactor: 2.5,
          nextDueMs: now,
          lapses: 0,
        }));
        setDeck(fresh);
        setQueue(fresh.map((c) => c.id));
        setGraduatedCount(0);
        setFlipped(false);
        setScratchAttempt('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate Gemini flashcards.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top SRS Status & Gemini Deck Bar */}
      <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span className="px-2.5 py-0.5 rounded-full bg-[#E5EFE9] text-[#2D4A3E] font-semibold">
              Method · Spaced Repetition (SM-2)
            </span>
            <span className="tabular-nums-mono text-[#5E635C]">
              <strong className="text-[#1E221F]">{queue.length}</strong> in queue ·{' '}
              <strong className="text-[#2E6F40]">{graduatedCount}</strong> graduated ·{' '}
              <strong className="text-[#A84B2F]">
                {deck.filter((c) => c.lapses > 0).length}
              </strong>{' '}
              lapsed
            </span>
          </div>
          <p className="text-xs text-[#5E635C]">
            Formulate your answer before flipping. Cards marked <strong>Again</strong> stay in this session until mastered; mastered cards schedule over growing multi-day intervals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setQueue(deck.map((c) => c.id));
              setGraduatedCount(0);
              setFlipped(false);
              setScratchAttempt('');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1E221F] bg-[#F7F4EC] border border-[#E2DBD0] hover:bg-[#EFEAE0] rounded-xl"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Re-Drill All ({deck.length})
          </button>

          <motion.button
            type="button"
            whileTap={TACTILE_TAP}
            disabled={generating}
            onClick={() => void handleGenerateGeminiDeck()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-xl disabled:opacity-55"
          >
            {generating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            {generating ? 'Generating Deck…' : 'Generate High-Rigor Gemini Deck'}
          </motion.button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-2.5 text-xs text-[#B03A3A] bg-[#F6E9E4] border border-[#E2DBD0] rounded-xl">
          {error}
        </div>
      )}

      {!activeCard ? (
        <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-12 text-center space-y-4 max-w-xl mx-auto">
          <CheckCircle2 className="w-8 h-8 text-[#2E6F40] mx-auto" />
          <h3 className="font-editorial text-2xl font-medium text-[#1E221F]">
            Session Queue Complete
          </h3>
          <p className="text-sm text-[#5E635C]">
            Every card in this queue has graduated with spaced intervals saved. You can re-drill the deck or generate a fresh set of Gemini questions.
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                setQueue(deck.map((c) => c.id));
                setGraduatedCount(0);
              }}
              className="px-4 py-2 text-xs font-medium text-[#1E221F] bg-[#EFEAE0] hover:bg-[#E2DBD0] rounded-xl"
            >
              Drill Queue Again
            </button>
          </div>
        </div>
      ) : (
        <div className="max-w-2xl mx-auto space-y-4">
          {/* Large-Format 3D Flipping Study Card */}
          <div className="relative perspective-1000 min-h-[300px]">
            {queue.length > 1 && (
              <div
                aria-hidden="true"
                className="absolute inset-0 translate-y-2.5 scale-[0.975] bg-[#FAF6EE] border border-[#DFD7C8] rounded-2xl pointer-events-none"
              />
            )}

            <motion.div
              animate={{ rotateY: flipped ? 180 : 0 }}
              transition={ARANYA_FLIP_SPRING}
              onClick={() => setFlipped((f) => !f)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setFlipped((f) => !f);
              }}
              className="relative w-full min-h-[300px] preserve-3d cursor-pointer select-none focus:outline-none"
            >
              {/* FRONT FACE */}
              <div className="absolute inset-0 backface-hidden bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-7 sm:p-9 flex flex-col justify-between shadow-[0_10px_32px_rgba(30,34,31,0.06)] overflow-y-auto">
                <div className="flex items-center justify-between text-xs">
                  <span className="px-2.5 py-0.5 rounded-md bg-[#EFEAE0] text-[#2D4A3E] font-medium">
                    {activeCard.topic}
                  </span>
                  <span className="tabular-nums-mono text-[#5E635C]">
                    Ease {activeCard.easeFactor} · {queue.length} left
                  </span>
                </div>

                <div className="my-auto py-6 text-lg sm:text-xl font-medium text-[#1E221F] leading-relaxed">
                  <RichMarkdown>{activeCard.front}</RichMarkdown>
                </div>

                <p className="text-xs text-[#5E635C] flex items-center justify-center gap-1.5 pt-3 border-t border-[#EFEAE0]">
                  <RotateCw className="w-3.5 h-3.5 text-[#A84B2F]" />
                  Answer first, then click card or press Space to flip
                </p>
              </div>

              {/* BACK FACE */}
              <div className="absolute inset-0 backface-hidden rotate-y-180 bg-[#FFFDF9] border-2 border-[#2D4A3E]/35 rounded-2xl p-7 sm:p-9 flex flex-col justify-between shadow-[0_10px_32px_rgba(30,34,31,0.07)] overflow-y-auto">
                <div className="flex items-center justify-between text-xs text-[#5E635C]">
                  <span className="uppercase tracking-wider font-semibold text-[#2D4A3E]">
                    Grounded Answer
                  </span>
                  {activeCard.sourceRef && (
                    <span className="truncate max-w-[240px]">Source: {activeCard.sourceRef}</span>
                  )}
                </div>

                <div className="my-auto py-4 text-sm sm:text-base text-[#1E221F] leading-relaxed">
                  <RichMarkdown>{activeCard.back}</RichMarkdown>
                </div>

                {scratchAttempt.trim() && (
                  <div className="p-2.5 bg-[#FAF6EE] border border-[#E5DEC9] rounded-lg text-xs text-[#5E635C]">
                    <strong className="text-[#1E221F]">Your pre-flip attempt:</strong>{' '}
                    {scratchAttempt}
                  </div>
                )}
              </div>
            </motion.div>
          </div>

          {/* Pre-Flip Active Commit Input OR Post-Flip 4-Interval Grading Bar */}
          {!flipped ? (
            <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-3 flex items-center gap-2">
              <input
                type="text"
                value={scratchAttempt}
                onChange={(e) => setScratchAttempt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    setFlipped(true);
                  }
                }}
                placeholder="Type a quick pre-flip answer here (or answer aloud) and press Enter to flip…"
                className="flex-1 px-3 py-1.5 text-sm bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
              />
              <motion.button
                type="button"
                whileTap={TACTILE_TAP}
                onClick={() => setFlipped(true)}
                className="px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg whitespace-nowrap"
              >
                Flip Answer
              </motion.button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {(
                [
                  {
                    rating: 'again',
                    keyHint: '1',
                    label: 'Again (Missed)',
                    cls: 'bg-[#FFFDF9] border-[#B03A3A]/45 text-[#B03A3A] hover:bg-[#F6E9E4]',
                  },
                  {
                    rating: 'hard',
                    keyHint: '2',
                    label: 'Hard',
                    cls: 'bg-[#FFFDF9] border-[#C2851E]/45 text-[#C2851E] hover:bg-[#FAF3E3]',
                  },
                  {
                    rating: 'good',
                    keyHint: '3',
                    label: 'Good',
                    cls: 'bg-[#2D4A3E] border-[#2D4A3E] text-[#FFFDF9] hover:bg-[#223A30]',
                  },
                  {
                    rating: 'easy',
                    keyHint: '4',
                    label: 'Easy',
                    cls: 'bg-[#E5EFE9] border-[#2E6F40]/40 text-[#223A30] hover:bg-[#D5E6DC]',
                  },
                ] as { rating: SrsRating; keyHint: string; label: string; cls: string }[]
              ).map((btn) => (
                <motion.button
                  key={btn.rating}
                  type="button"
                  whileTap={TACTILE_TAP}
                  onClick={() => handleGradeCard(btn.rating)}
                  className={`py-2.5 px-3 rounded-xl border text-center transition-colors ${btn.cls}`}
                >
                  <span className="block text-xs font-semibold">{btn.label}</span>
                  <span className="block text-[10.5px] font-mono opacity-80 mt-0.5">
                    [{btn.keyHint}] · {previewSrsIntervalLabel(activeCard, btn.rating)}
                  </span>
                </motion.button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
