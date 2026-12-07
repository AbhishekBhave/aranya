import React, { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, BookMarked, Check, Quote, X } from 'lucide-react';
import type { NoteItem } from '../../types/aranya';
import { ARANYA_SPRING, TACTILE_TAP } from '../MotionPrimitives';
import { RichMarkdown } from '../RichMarkdown';

interface FolioReferencePaneProps {
  notes: NoteItem[];
  referenceNote: NoteItem;
  activeNoteId: string;
  onChangeReferenceId: (noteId: string) => void;
  onCloseReference: () => void;
  onQuoteSelection: (markdownQuote: string) => void;
}

export function FolioReferencePane({
  notes,
  referenceNote,
  activeNoteId,
  onChangeReferenceId,
  onCloseReference,
  onQuoteSelection,
}: FolioReferencePaneProps) {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [selectedExcerpt, setSelectedExcerpt] = useState('');
  const [justQuoted, setJustQuoted] = useState(false);

  const captureSelection = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !contentRef.current) {
      setSelectedExcerpt('');
      return;
    }
    const anchorInRef = sel.anchorNode && contentRef.current.contains(sel.anchorNode);
    const focusInRef = sel.focusNode && contentRef.current.contains(sel.focusNode);
    if (!anchorInRef && !focusInRef) {
      return;
    }
    const text = sel.toString().trim();
    setSelectedExcerpt(text.length >= 4 ? text.slice(0, 1200) : '');
  };

  const handleInsertQuote = () => {
    if (!selectedExcerpt) return;
    const blockLines = selectedExcerpt
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n');
    const formatted = `\n${blockLines}\n> — *Ref: ${referenceNote.title}*\n\n`;
    onQuoteSelection(formatted);
    setSelectedExcerpt('');
    window.getSelection()?.removeAllRanges();
    setJustQuoted(true);
    window.setTimeout(() => setJustQuoted(false), 1600);
  };

  const switchableNotes = notes.filter((n) => n.id !== activeNoteId);

  return (
    <motion.div
      initial={{ opacity: 0, x: -12 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -12 }}
      transition={ARANYA_SPRING}
      className="bg-[#FAF6EE] border border-[#DFD7C8] rounded-xl p-5 flex flex-col min-h-[540px] max-h-[760px] shadow-[inset_-10px_0_18px_-14px_rgba(30,34,31,0.12)]"
    >
      {/* Top Stitch-Bound Reference Leaf Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E5DEC9]">
        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
          <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-semibold text-[#A84B2F] shrink-0">
            <BookMarked className="w-3.5 h-3.5" />
            Reference Leaf
          </span>
          {switchableNotes.length > 1 ? (
            <select
              value={referenceNote.id}
              onChange={(e) => onChangeReferenceId(e.target.value)}
              aria-label="Select pinned reference note"
              className="px-2.5 py-1 pr-7 text-xs font-medium text-[#1E221F] bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg truncate max-w-[240px] focus:outline-none focus:border-[#2D4A3E]"
            >
              {switchableNotes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.title}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-xs font-medium text-[#1E221F] truncate">
              · {referenceNote.title}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onCloseReference}
          title="Close Reference Leaf"
          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#5E635C] hover:text-[#1E221F] bg-[#FFFDF9] border border-[#E2DBD0] hover:bg-[#EFEAE0] rounded-md transition-colors shrink-0"
        >
          <X className="w-3 h-3" />
          Unpin
        </button>
      </div>

      {/* Floating Selection-to-Quote Quill Ribbon */}
      <AnimatePresence initial={false}>
        {(selectedExcerpt || justQuoted) && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={ARANYA_SPRING}
            className="mt-2.5 px-3 py-2 bg-[#FFFDF9] border border-[#2D4A3E]/35 rounded-lg flex items-center justify-between gap-2 shadow-xs"
          >
            {justQuoted ? (
              <span className="text-xs font-medium text-[#2E6F40] flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" />
                Quoted excerpt inserted into your active draft
              </span>
            ) : (
              <>
                <span className="text-xs text-[#5E635C] truncate flex items-center gap-1.5 min-w-0">
                  <Quote className="w-3 h-3 text-[#A84B2F] shrink-0" />
                  <span className="truncate italic">&ldquo;{selectedExcerpt}&rdquo;</span>
                </span>
                <motion.button
                  type="button"
                  whileTap={TACTILE_TAP}
                  onClick={handleInsertQuote}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-md whitespace-nowrap shrink-0"
                >
                  Quote into Draft
                  <ArrowRight className="w-3 h-3" />
                </motion.button>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Reference Title & Rendered Prose */}
      <div
        ref={contentRef}
        onMouseUp={captureSelection}
        onKeyUp={captureSelection}
        className="flex-1 overflow-y-auto pt-4 pr-1 space-y-3"
      >
        <div className="space-y-0.5">
          <p className="text-[11px] text-[#5E635C]">{referenceNote.collection}</p>
          <h3 className="font-editorial text-xl font-medium text-[#1E221F]">
            {referenceNote.title}
          </h3>
          <p className="text-[11px] text-[#5E635C]">
            Highlight any sentence or equation below to quote it directly into your active note
          </p>
        </div>

        <div className="pt-2 border-t border-[#EAE3D5]">
          <RichMarkdown className="text-sm text-[#1E221F]">
            {referenceNote.content || '*This reference note is currently empty.*'}
          </RichMarkdown>
        </div>
      </div>
    </motion.div>
  );
}
