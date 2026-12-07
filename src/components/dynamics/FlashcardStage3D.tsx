import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Check, ChevronLeft, ChevronRight, List, RotateCcw, RotateCw } from 'lucide-react';
import type { FlashcardItem } from '../../types/aranya';
import { ARANYA_FLIP_SPRING, TACTILE_TAP } from '../MotionPrimitives';
import { RichMarkdown } from '../RichMarkdown';

interface FlashcardStage3DProps {
  cards: FlashcardItem[];
}

export function FlashcardStage3D({ cards }: FlashcardStage3DProps) {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [masteredIndices, setMasteredIndices] = useState<number[]>([]);
  const [missedOnly, setMissedOnly] = useState(false);
  const [listView, setListView] = useState(false);

  const activeDeck = useMemo(() => {
    const mapped = cards.map((card, origIdx) => ({ card, origIdx }));
    if (!missedOnly) return mapped;
    const missed = mapped.filter((item) => !masteredIndices.includes(item.origIdx));
    return missed.length > 0 ? missed : mapped;
  }, [cards, masteredIndices, missedOnly]);

  if (cards.length === 0) return null;

  const safeIdx = index % activeDeck.length;
  const current = activeDeck[safeIdx];
  const masteredPct = Math.round((masteredIndices.length / cards.length) * 100);
  const isCurrentMastered = masteredIndices.includes(current.origIdx);

  const advance = () => {
    setFlipped(false);
    setIndex((i) => (i + 1) % activeDeck.length);
  };

  const handleMarkMastered = () => {
    setMasteredIndices((prev) =>
      prev.includes(current.origIdx) ? prev : [...prev, current.origIdx]
    );
    advance();
  };

  const handleMarkNeedsReview = () => {
    setMasteredIndices((prev) => prev.filter((x) => x !== current.origIdx));
    advance();
  };

  return (
    <div className="space-y-3">
      {/* Mastery Progress & View Controls */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="tabular-nums-mono text-[#5E635C]">
            <strong className="text-[#2E6F40]">{masteredIndices.length}</strong>/{cards.length} mastered
          </span>
          <div className="flex items-center gap-1.5">
            {masteredIndices.length > 0 && masteredIndices.length < cards.length && (
              <button
                type="button"
                onClick={() => {
                  setMissedOnly((m) => !m);
                  setIndex(0);
                  setFlipped(false);
                }}
                className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors ${
                  missedOnly
                    ? 'bg-[#A84B2F] text-[#FFFDF9] border-[#A84B2F]'
                    : 'bg-[#FFFDF9] text-[#5E635C] border-[#E2DBD0]'
                }`}
              >
                {missedOnly ? 'Showing Missed' : 'Drill Missed'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setListView((v) => !v)}
              title={listView ? 'Switch to 3D Card Stage' : 'View all cards in list'}
              className="p-1 text-[#5E635C] hover:text-[#1E221F] bg-[#FFFDF9] border border-[#E2DBD0] rounded"
            >
              <List className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div className="h-1 bg-[#E2DBD0] rounded-full overflow-hidden">
          <div
            style={{ width: `${masteredPct}%` }}
            className="h-full bg-[#2E6F40] transition-[width] duration-300"
          />
        </div>
      </div>

      {listView ? (
        <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
          {cards.map((fc, idx) => (
            <div
              key={idx}
              className="p-2.5 bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg space-y-1 text-xs"
            >
              <p className="font-semibold text-[#1E221F]">{fc.front}</p>
              <div className="text-[#5E635C]">
                <RichMarkdown compact>{fc.back}</RichMarkdown>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* 3D Perspective Card Flip Stage */}
          <div className="relative perspective-1000 min-h-[176px]">
            <motion.div
              animate={{ rotateY: flipped ? 180 : 0 }}
              transition={ARANYA_FLIP_SPRING}
              onClick={() => setFlipped((f) => !f)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  setFlipped((f) => !f);
                }
              }}
              className="relative w-full min-h-[176px] preserve-3d cursor-pointer select-none focus:outline-none"
            >
              {/* Front (Prompt) */}
              <div className="absolute inset-0 backface-hidden bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-3.5 flex flex-col justify-between shadow-2xs overflow-y-auto">
                <div className="flex items-center justify-between text-[10px] text-[#5E635C] tabular-nums-mono">
                  <span className="uppercase tracking-wider text-[#A84B2F] font-semibold">
                    Prompt · {safeIdx + 1}/{activeDeck.length}
                  </span>
                  {isCurrentMastered && (
                    <span className="text-[#2E6F40] font-medium">Mastered</span>
                  )}
                </div>

                <div className="py-2 text-xs text-[#1E221F] font-medium leading-relaxed">
                  <RichMarkdown compact>{current.card.front}</RichMarkdown>
                </div>

                <p className="text-[10px] text-[#5E635C] flex items-center gap-1">
                  <RotateCw className="w-2.5 h-2.5 text-[#A84B2F]" />
                  Click card to flip answer
                </p>
              </div>

              {/* Back (Answer + Source Citation) */}
              <div className="absolute inset-0 backface-hidden rotate-y-180 bg-[#FFFDF9] border border-[#2D4A3E]/40 rounded-xl p-3.5 flex flex-col justify-between shadow-2xs overflow-y-auto">
                <span className="text-[10px] uppercase tracking-wider text-[#2D4A3E] font-semibold">
                  Answer
                </span>

                <div className="py-1.5 text-xs text-[#1E221F] leading-relaxed">
                  <RichMarkdown compact>{current.card.back}</RichMarkdown>
                </div>

                {current.card.sourceRef && (
                  <p className="text-[10px] text-[#5E635C] truncate border-t border-[#EFEAE0] pt-1">
                    Source: {current.card.sourceRef}
                  </p>
                )}
              </div>
            </motion.div>
          </div>

          {/* Active-Recall Sorting Controls */}
          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => {
                setFlipped(false);
                setIndex((i) => (i - 1 + activeDeck.length) % activeDeck.length);
              }}
              aria-label="Previous card"
              className="p-1.5 text-[#5E635C] hover:text-[#1E221F] bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>

            <motion.button
              type="button"
              whileTap={TACTILE_TAP}
              onClick={handleMarkNeedsReview}
              className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 text-[11px] font-medium text-[#A84B2F] bg-[#FFFDF9] border border-[#A84B2F]/35 hover:bg-[#F6E9E4] rounded-lg transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              Review Again
            </motion.button>

            <motion.button
              type="button"
              whileTap={TACTILE_TAP}
              onClick={handleMarkMastered}
              className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 text-[11px] font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg transition-colors"
            >
              <Check className="w-3 h-3" />
              Got It
            </motion.button>

            <button
              type="button"
              onClick={() => {
                setFlipped(false);
                setIndex((i) => (i + 1) % activeDeck.length);
              }}
              aria-label="Next card"
              className="p-1.5 text-[#5E635C] hover:text-[#1E221F] bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
