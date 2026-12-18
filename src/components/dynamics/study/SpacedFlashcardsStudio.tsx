import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  RotateCcw,
  RotateCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  extractInstantFlashcards,
  previewSrsIntervalLabel,
  scheduleSrsReview,
  type SrsRating,
  type StudyNoteSource,
} from '../../../lib/activeRecallEngine';
import { generateStudySessionMaterial } from '../../../lib/api';
import { countDueSrsCards, mergeAndDedupeSrsCards } from '../../../lib/studyDeckSync';
import type { SrsCardItem, StudyAttemptSummary, StudyDeckItem } from '../../../types/aranya';
import { ARANYA_FLIP_SPRING, TACTILE_TAP } from '../../MotionPrimitives';
import { RichMarkdown } from '../../RichMarkdown';

interface SpacedFlashcardsStudioProps {
  primaryNoteId?: string;
  sources: StudyNoteSource[];
  studyDeck?: StudyDeckItem;
  moduleScopeId?: string;
  onSaveStudyCards?: (cards: SrsCardItem[]) => Promise<void>;
  onRecordAttempt?: (attempt: Omit<StudyAttemptSummary, 'id' | 'completedAtIso'>) => Promise<void>;
}

function readLocalDeck(storageKey: string): SrsCardItem[] {
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (saved) {
      const parsed = JSON.parse(saved) as SrsCardItem[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // Fall back cleanly
  }
  return [];
}

function filterCardsForScope(
  cards: SrsCardItem[],
  sources: StudyNoteSource[],
  moduleScopeId?: string
): SrsCardItem[] {
  if (!moduleScopeId) return cards;
  const sourceIds = new Set(sources.map((s) => s.id));
  const scoped = cards.filter(
    (c) => c.moduleId === moduleScopeId || (c.noteId && sourceIds.has(c.noteId))
  );
  // If no card has module/note metadata yet, fall back to full deck when sources are empty
  if (scoped.length === 0 && sources.length === 0) return cards;
  return scoped;
}

export function SpacedFlashcardsStudio({
  primaryNoteId,
  sources,
  studyDeck,
  moduleScopeId,
  onSaveStudyCards,
  onRecordAttempt,
}: SpacedFlashcardsStudioProps) {
  const storageKey = `aranya_srs_deck_v1_${primaryNoteId || studyDeck?.id || 'course_general'}`;

  const [deck, setDeck] = useState<SrsCardItem[]>(() => {
    if (studyDeck?.cards && studyDeck.cards.length > 0) {
      return studyDeck.cards;
    }
    const localCards = readLocalDeck(storageKey);
    if (localCards.length > 0) return localCards;
    if (sources.length === 0) return [];
    const instant = extractInstantFlashcards(sources).map((c) => ({
      ...c,
      ...(sources.length === 1 ? { noteId: sources[0].id } : {}),
      ...(moduleScopeId ? { moduleId: moduleScopeId } : {}),
    }));
    return mergeAndDedupeSrsCards([], instant);
  });

  const buildInitialQueue = useCallback(
    (cards: SrsCardItem[]) => {
      const scoped = filterCardsForScope(cards, sources, moduleScopeId);
      const due = scoped.filter((c) => c.nextDueMs <= Date.now());
      return (due.length > 0 ? due : scoped).map((c) => c.id);
    },
    [sources, moduleScopeId]
  );

  // Session queue holds card IDs in review order (missed cards re-insert 2 slots ahead)
  const [queue, setQueue] = useState<string[]>(() => buildInitialQueue(deck));
  const [graduatedCount, setGraduatedCount] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [scratchAttempt, setScratchAttempt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showManageDeck, setShowManageDeck] = useState(false);

  const hasUserInteractedRef = useRef(false);
  const sessionStatsRef = useRef({
    totalRatings: 0,
    againCount: 0,
    startedAtMs: Date.now(),
    recorded: false,
  });

  const persistDeck = useCallback(
    (nextDeck: SrsCardItem[]) => {
      if (onSaveStudyCards) {
        void onSaveStudyCards(nextDeck).catch((err) => {
          setError(err instanceof Error ? err.message : 'Failed to sync flashcards to cloud.');
        });
      } else {
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(nextDeck));
        } catch {
          // Ignore storage quota errors
        }
      }
    },
    [onSaveStudyCards, storageKey]
  );

  // Sync cleanly when Firestore studyDeck updates without clobbering active flip state
  useEffect(() => {
    if (!studyDeck) return;
    const cloudCards = studyDeck.cards || [];
    if (cloudCards.length === 0) return;

    setDeck((prevDeck) => {
      // Initial hydration from cloud or merge updates
      if (prevDeck.length === 0) {
        return cloudCards;
      }
      const cloudById = new Map(cloudCards.map((c) => [c.id, c]));
      const prevIds = new Set(prevDeck.map((c) => c.id));
      const updatedExisting = prevDeck
        .filter((c) => cloudById.has(c.id))
        .map((c) => cloudById.get(c.id)!);
      const newlyAdded = cloudCards.filter((c) => !prevIds.has(c.id));
      return [...updatedExisting, ...newlyAdded];
    });

    setQueue((prevQueue) => {
      const cloudIds = new Set(cloudCards.map((c) => c.id));
      const filtered = prevQueue.filter((id) => cloudIds.has(id));
      if (!hasUserInteractedRef.current && prevQueue.length === 0) {
        return buildInitialQueue(cloudCards);
      }
      return filtered;
    });
  }, [studyDeck, buildInitialQueue]);

  // If moduleScopeId changes and we have sources with no cards yet for this module, seed instant cards
  useEffect(() => {
    if (!moduleScopeId || sources.length === 0) return;
    const scopedExisting = filterCardsForScope(deck, sources, moduleScopeId);
    if (scopedExisting.length > 0) return;

    const instant = extractInstantFlashcards(sources).map((c) => ({
      ...c,
      ...(sources.length === 1 ? { noteId: sources[0].id } : {}),
      moduleId: moduleScopeId,
    }));
    if (instant.length === 0) return;

    const merged = mergeAndDedupeSrsCards(deck, instant);
    if (merged.length > deck.length) {
      const existingIds = new Set(deck.map((c) => c.id));
      const addedIds = merged.filter((c) => !existingIds.has(c.id)).map((c) => c.id);
      setDeck(merged);
      setQueue((prev) => [...prev, ...addedIds]);
      persistDeck(merged);
    }
  }, [moduleScopeId, sources]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fallback localStorage persistence only when cloud callback is absent
  useEffect(() => {
    if (onSaveStudyCards) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(deck));
    } catch {
      // Ignore storage quota errors
    }
  }, [deck, storageKey, onSaveStudyCards]);

  const cardMap = useMemo(() => new Map(deck.map((c) => [c.id, c])), [deck]);
  const activeCardId = queue[0] || null;
  const activeCard = activeCardId ? cardMap.get(activeCardId) || null : null;

  const scopedDeck = useMemo(
    () => filterCardsForScope(deck, sources, moduleScopeId),
    [deck, sources, moduleScopeId]
  );
  const dueCount = useMemo(() => countDueSrsCards(scopedDeck), [scopedDeck]);

  const handleGradeCard = useCallback(
    (rating: SrsRating) => {
      if (!activeCard) return;
      hasUserInteractedRef.current = true;

      const { updated, requeueInSession } = scheduleSrsReview(activeCard, rating);
      const updatedCard: SrsCardItem = {
        ...activeCard,
        ...updated,
      };

      const nextDeck = deck.map((c) => (c.id === updatedCard.id ? updatedCard : c));
      setDeck(nextDeck);
      persistDeck(nextDeck);

      setFlipped(false);
      setScratchAttempt('');
      setStatusNote(null);

      sessionStatsRef.current.totalRatings += 1;
      if (rating === 'again') {
        sessionStatsRef.current.againCount += 1;
      }

      setQueue((prev) => {
        const rest = prev.slice(1);
        if (requeueInSession) {
          const insertAt = Math.min(2, rest.length);
          const nextQ = [...rest];
          nextQ.splice(insertAt, 0, updatedCard.id);
          return nextQ;
        }
        setGraduatedCount((g) => g + 1);
        if (rest.length === 0 && !sessionStatsRef.current.recorded) {
          sessionStatsRef.current.recorded = true;
          const { totalRatings, againCount, startedAtMs } = sessionStatsRef.current;
          const scorePct = Math.round(((totalRatings - againCount) / Math.max(1, totalRatings)) * 100);
          const durationMins = Math.max(1, Math.round((Date.now() - startedAtMs) / 60000));
          void onRecordAttempt?.({
            method: 'flashcards',
            scorePct: Math.max(0, Math.min(100, scorePct)),
            durationMins,
          });
        }
        return rest;
      });
    },
    [activeCard, deck, persistDeck, onRecordAttempt]
  );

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
  }, [activeCard, flipped, handleGradeCard]);

  const handleDeleteCard = (cardId: string) => {
    hasUserInteractedRef.current = true;
    const nextDeck = deck.filter((c) => c.id !== cardId);
    setDeck(nextDeck);
    persistDeck(nextDeck);
    setQueue((prev) => prev.filter((id) => id !== cardId));
    if (cardId === activeCardId) {
      setFlipped(false);
      setScratchAttempt('');
    }
  };

  const handleGenerateGeminiDeck = async () => {
    if (generating || sources.length === 0) return;
    setGenerating(true);
    setError(null);
    setStatusNote(null);
    try {
      const res = await generateStudySessionMaterial({
        mode: 'flashcards',
        sources: sources.map((s) => ({ title: s.title, content: s.content })),
        count: 10,
      });
      if (res.cards && res.cards.length > 0) {
        const now = Date.now();
        const incoming = res.cards.map((c) => ({
          front: c.front,
          back: c.back,
          topic: c.topic || 'Concept',
          sourceRef: c.sourceRef || sources[0]?.title,
          ...(sources.length === 1 ? { noteId: sources[0].id } : {}),
          ...(moduleScopeId ? { moduleId: moduleScopeId } : {}),
          repetitions: 0,
          intervalDays: 0,
          easeFactor: 2.5,
          nextDueMs: now,
          lapses: 0,
        }));

        const merged = mergeAndDedupeSrsCards(deck, incoming, now);
        const existingIds = new Set(deck.map((c) => c.id));
        const addedIds = merged.filter((c) => !existingIds.has(c.id)).map((c) => c.id);

        setDeck(merged);
        persistDeck(merged);

        if (addedIds.length > 0) {
          sessionStatsRef.current.recorded = false;
          setQueue((prev) => [...prev, ...addedIds]);
          setStatusNote(
            `Appended ${addedIds.length} new card${addedIds.length === 1 ? '' : 's'} (existing SM-2 intervals preserved).`
          );
        } else {
          setStatusNote('All generated cards matched concepts already in your deck.');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate Gemini flashcards.');
    } finally {
      setGenerating(false);
    }
  };

  const handleResetQueue = (onlyDue = false) => {
    hasUserInteractedRef.current = true;
    const now = Date.now();
    const targetIds = (
      onlyDue ? scopedDeck.filter((c) => c.nextDueMs <= now) : scopedDeck
    ).map((c) => c.id);
    setQueue(targetIds);
    setGraduatedCount(0);
    setFlipped(false);
    setScratchAttempt('');
    setStatusNote(null);
    sessionStatsRef.current = {
      totalRatings: 0,
      againCount: 0,
      startedAtMs: Date.now(),
      recorded: false,
    };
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
              <strong className="text-[#2D4A3E]">{dueCount}</strong> due ·{' '}
              <strong className="text-[#A84B2F]">
                {scopedDeck.filter((c) => c.lapses > 0).length}
              </strong>{' '}
              lapsed
            </span>
          </div>
          <p className="text-xs text-[#5E635C]">
            Formulate your answer before flipping. Cards marked <strong>Again</strong> stay in this session until mastered; mastered cards schedule over growing multi-day intervals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {scopedDeck.length > 0 && (
            <button
              type="button"
              onClick={() => handleResetQueue(false)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1E221F] bg-[#F7F4EC] border border-[#E2DBD0] hover:bg-[#EFEAE0] rounded-xl"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Re-Drill All ({scopedDeck.length})
            </button>
          )}

          <motion.button
            type="button"
            whileTap={TACTILE_TAP}
            disabled={generating || sources.length === 0}
            title={
              sources.length === 0
                ? 'Connect at least one note to this course to generate AI flashcards'
                : 'Append new AI flashcards without overwriting existing SM-2 progress'
            }
            onClick={() => void handleGenerateGeminiDeck()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-xl disabled:opacity-55"
          >
            {generating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            {generating ? 'Generating Cards…' : 'Generate High-Rigor Gemini Deck'}
          </motion.button>
        </div>
      </div>

      {statusNote && (
        <div className="px-4 py-2.5 text-xs text-[#223A30] bg-[#E5EFE9] border border-[#2D4A3E]/25 rounded-xl">
          {statusNote}
        </div>
      )}

      {error && (
        <div className="px-4 py-2.5 text-xs text-[#B03A3A] bg-[#F6E9E4] border border-[#E2DBD0] rounded-xl">
          {error}
        </div>
      )}

      {!activeCard ? (
        <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-12 text-center space-y-4 max-w-xl mx-auto">
          <CheckCircle2 className="w-8 h-8 text-[#2E6F40] mx-auto" />
          <h3 className="font-editorial text-2xl font-medium text-[#1E221F]">
            {scopedDeck.length === 0
              ? 'No Flashcards in This Scope Yet'
              : 'Session Queue Complete'}
          </h3>
          <p className="text-sm text-[#5E635C]">
            {scopedDeck.length === 0
              ? sources.length === 0
                ? 'This course has no linked notes yet. Connect a note to generate flashcards, or switch to Course Sources to add material.'
                : 'Generate a high-rigor Gemini deck from your notes above to begin spaced repetition.'
              : 'Every due card in this queue has graduated with spaced intervals saved. You can re-drill the deck or append new Gemini questions.'}
          </p>
          {scopedDeck.length > 0 && (
            <div className="flex justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => handleResetQueue(false)}
                className="px-4 py-2 text-xs font-medium text-[#1E221F] bg-[#EFEAE0] hover:bg-[#E2DBD0] rounded-xl"
              >
                Drill Queue Again ({scopedDeck.length})
              </button>
            </div>
          )}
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
              aria-label={
                flipped
                  ? 'Flashcard answer shown — click to flip back to prompt'
                  : `Flashcard topic ${activeCard.topic} — click or press Space to flip`
              }
              className="relative w-full min-h-[300px] preserve-3d cursor-pointer select-none focus:outline-none"
            >
              {/* FRONT FACE */}
              <div className="absolute inset-0 backface-hidden bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-7 sm:p-9 flex flex-col justify-between shadow-[0_10px_32px_rgba(30,34,31,0.06)] overflow-y-auto">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="px-2.5 py-0.5 rounded-md bg-[#EFEAE0] text-[#2D4A3E] font-medium">
                    {activeCard.topic}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums-mono text-[#5E635C]">
                      Ease {activeCard.easeFactor} · {queue.length} left
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteCard(activeCard.id);
                      }}
                      title="Delete this flashcard from deck"
                      aria-label="Delete flashcard"
                      className="p-1 text-[#5E635C] hover:text-[#B03A3A] rounded-md transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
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
                <div className="flex items-center justify-between gap-2 text-xs text-[#5E635C]">
                  <span className="uppercase tracking-wider font-semibold text-[#2D4A3E]">
                    Grounded Answer
                  </span>
                  <div className="flex items-center gap-2">
                    {activeCard.sourceRef && (
                      <span className="truncate max-w-[220px]">Source: {activeCard.sourceRef}</span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteCard(activeCard.id);
                      }}
                      title="Delete this flashcard from deck"
                      aria-label="Delete flashcard"
                      className="p-1 text-[#5E635C] hover:text-[#B03A3A] rounded-md transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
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

      {/* Collapsible Cloud Deck Manager */}
      {deck.length > 0 && (
        <div className="max-w-2xl mx-auto">
          <button
            type="button"
            onClick={() => setShowManageDeck((v) => !v)}
            className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-medium text-[#5E635C] hover:text-[#1E221F] bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl transition-colors"
          >
            <span>Manage Deck Cards ({deck.length} total)</span>
            {showManageDeck ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          {showManageDeck && (
            <div className="mt-2 bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl divide-y divide-[#EFEAE0] max-h-64 overflow-y-auto">
              {deck.map((c) => {
                const isDue = c.nextDueMs <= Date.now();
                return (
                  <div
                    key={c.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-[#1E221F] truncate">{c.front}</p>
                      <p className="text-[11px] text-[#5E635C] tabular-nums-mono">
                        {c.topic} · {c.intervalDays}d interval ·{' '}
                        {isDue ? 'Due now' : 'Scheduled'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteCard(c.id)}
                      aria-label={`Delete card ${c.topic}`}
                      className="p-1.5 text-[#5E635C] hover:text-[#B03A3A] rounded-lg transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
