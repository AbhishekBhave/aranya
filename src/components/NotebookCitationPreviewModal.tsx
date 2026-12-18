import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  FileText,
  Info,
  X,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import type { NotebookSource } from '../types/aranya';
import { findMatchingSourceExcerpt } from '../lib/notebookCitations';
import { AnimatedModal } from './MotionPrimitives';
import { RichMarkdown } from './RichMarkdown';

interface NotebookCitationPreviewModalProps {
  citedTitle: string | null;
  claimContext?: string;
  sources: NotebookSource[];
  onClose: () => void;
  onOpenNote?: (noteId: string) => void;
}

const SOURCE_KIND_LABELS: Record<NotebookSource['kind'], string> = {
  note: 'Note',
  course: 'Course',
  lesson: 'Life Lesson',
  custom: 'Reading',
};

function countWords(text: string): number {
  const trimmed = (text || '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function NotebookCitationPreviewModal({
  citedTitle,
  claimContext,
  sources,
  onClose,
  onOpenNote,
}: NotebookCitationPreviewModalProps) {
  const [showFullSource, setShowFullSource] = useState(false);

  useEffect(() => {
    setShowFullSource(false);
  }, [citedTitle]);

  useEffect(() => {
    if (!citedTitle) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [citedTitle, onClose]);

  const { source, excerpt } = useMemo(() => {
    if (!citedTitle) return { source: null, excerpt: '' };
    return findMatchingSourceExcerpt(sources, citedTitle, claimContext);
  }, [sources, citedTitle, claimContext]);

  const wordCount = useMemo(
    () => (source ? countWords(source.content) : 0),
    [source]
  );

  const hasMoreContent = Boolean(
    source && source.content.trim().length > excerpt.trim().length + 24
  );

  return (
    <AnimatePresence>
      {citedTitle !== null && (
        <AnimatedModal
          onClose={onClose}
          ariaLabel={`Source citation preview for ${citedTitle}`}
          maxWidthClass="max-w-2xl"
        >
          <div className="flex flex-col max-h-[85vh]">
            {/* Header */}
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#EFEAE0] bg-[#F7F4EC] rounded-t-2xl">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#E5EFE9] text-[#2D4A3E] border border-[#2D4A3E]/20">
                    <BookOpen className="w-3 h-3" aria-hidden="true" />
                    {source ? SOURCE_KIND_LABELS[source.kind] : 'Citation'}
                  </span>
                  {source && (
                    <span className="text-[11px] text-[#5E635C] tabular-nums-mono">
                      {wordCount.toLocaleString()} {wordCount === 1 ? 'word' : 'words'}
                    </span>
                  )}
                  {source && !source.enabled && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#EFEAE0] text-[#5E635C]">
                      Currently muted
                    </span>
                  )}
                </div>
                <h3 className="font-editorial text-lg font-medium text-[#1E221F] break-words">
                  {source ? source.title : citedTitle}
                </h3>
                {source && source.title.trim().toLowerCase() !== citedTitle.trim().toLowerCase() && (
                  <p className="text-[11px] text-[#5E635C]">
                    Cited as &ldquo;{citedTitle}&rdquo;
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close citation preview"
                className="p-1.5 rounded-lg text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D4A3E]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 overflow-y-auto space-y-4">
              {source ? (
                <>
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#2D4A3E]">
                      Best-Matching Excerpt
                    </p>
                    <div className="p-4 rounded-xl bg-[#E5EFE9]/55 border border-[#2D4A3E]/20 text-sm text-[#1E221F]">
                      <RichMarkdown compact>{excerpt || '(No text content)'}</RichMarkdown>
                    </div>
                  </div>

                  {hasMoreContent && (
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => setShowFullSource((prev) => !prev)}
                        aria-expanded={showFullSource}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2D4A3E] hover:text-[#223A30] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D4A3E] rounded"
                      >
                        <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{showFullSource ? 'Hide Full Source' : 'View Full Source'}</span>
                        {showFullSource ? (
                          <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>

                      {showFullSource && (
                        <div className="p-4 rounded-xl bg-[#F7F4EC] border border-[#E2DBD0] max-h-72 overflow-y-auto text-xs text-[#1E221F]">
                          <RichMarkdown compact>{source.content}</RichMarkdown>
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-start gap-2.5 p-4 rounded-xl bg-[#F7F4EC] border border-[#E2DBD0] text-xs text-[#5E635C]">
                    <Info className="w-4 h-4 text-[#A84B2F] shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-1">
                      <p className="font-medium text-[#1E221F]">
                        No exact source matched &ldquo;{citedTitle}&rdquo;
                      </p>
                      <p>
                        The citation title may have been paraphrased or removed from this notebook.
                      </p>
                    </div>
                  </div>

                  {sources.length > 0 ? (
                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5E635C]">
                        Currently Attached Sources ({sources.length})
                      </p>
                      <ul className="space-y-1.5 max-h-56 overflow-y-auto">
                        {sources.map((src) => (
                          <li
                            key={src.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#FFFDF9] border border-[#E2DBD0] text-xs"
                          >
                            <span className="truncate text-[#1E221F] font-medium">
                              {src.title}
                            </span>
                            <span className="shrink-0 text-[10px] px-2 py-0.5 rounded-full bg-[#F7F4EC] text-[#5E635C] border border-[#E2DBD0]">
                              {SOURCE_KIND_LABELS[src.kind]}
                              {!src.enabled ? ' · muted' : ''}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <p className="text-xs text-[#5E635C]">
                      No sources are currently attached to this notebook.
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[#EFEAE0] bg-[#FFFDF9] rounded-b-2xl">
              {source?.kind === 'note' && source.refId && onOpenNote && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenNote(source.refId!);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] active:scale-[0.96] rounded-lg transition-[background-color,transform] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D4A3E]"
                >
                  Open Full Note
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-medium text-[#5E635C] hover:text-[#1E221F] bg-[#F7F4EC] hover:bg-[#EFEAE0] border border-[#E2DBD0] rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D4A3E]"
              >
                Close
              </button>
            </div>
          </div>
        </AnimatedModal>
      )}
    </AnimatePresence>
  );
}
