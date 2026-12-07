import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpRight,
  BookOpen,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { ARANYA_SPRING, TACTILE_TAP } from '../MotionPrimitives';

export interface UncheckedNoteAction {
  lineIndex: number;
  text: string;
  rawLine: string;
}

/**
 * Extracts unchecked Markdown tasks (`- [ ] ...` or `* [ ] ...`) while skipping fenced code blocks.
 */
export function extractUncheckedNoteActions(markdown: string): UncheckedNoteAction[] {
  if (!markdown) return [];
  const lines = markdown.split('\n');
  const results: UncheckedNoteAction[] = [];
  let inFence = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^[ \t]*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const match = line.match(/^([ \t]*[-*+]\s+\[ \]\s+)(.+)$/);
    if (match) {
      const cleaned = match[2].replace(/[*_`~]/g, '').trim();
      if (cleaned.length > 0) {
        results.push({
          lineIndex: i,
          text: cleaned.slice(0, 220),
          rawLine: line,
        });
      }
    }
  }
  return results;
}

/**
 * Marks one or more line indices from `- [ ]` to `- [x]` deterministically.
 */
export function stampNoteActionsCompleted(markdown: string, lineIndices: number[]): string {
  if (!markdown || lineIndices.length === 0) return markdown;
  const indexSet = new Set(lineIndices);
  return markdown
    .split('\n')
    .map((line, idx) =>
      indexSet.has(idx) ? line.replace(/^([ \t]*[-*+]\s+)\[ \](\s+)/, '$1[x]$2') : line
    )
    .join('\n');
}

export interface SlashTrigger {
  query: string;
  lineStart: number;
  cursorEnd: number;
}

export function detectSlashCommandTrigger(
  content: string,
  cursorPos: number
): SlashTrigger | null {
  if (cursorPos < 1 || cursorPos > content.length) return null;
  const beforeCursor = content.slice(0, cursorPos);
  const lastNewline = beforeCursor.lastIndexOf('\n');
  const lineStart = lastNewline + 1;
  const currentLineSlice = beforeCursor.slice(lineStart);
  const match = currentLineSlice.match(/^\/([a-zA-Z0-9-]{0,18})$/);
  if (!match) return null;
  return {
    query: match[1].toLowerCase(),
    lineStart,
    cursorEnd: cursorPos,
  };
}

export interface SlashTemplateItem {
  id: string;
  command: string;
  label: string;
  hint: string;
  snippet: string;
  cursorOffsetFromEnd?: number;
}

export const SLASH_TEMPLATES: SlashTemplateItem[] = [
  {
    id: 'todo',
    command: '/todo',
    label: 'Harvestable Task Checkbox',
    hint: 'Can be promoted to Today in 1 click',
    snippet: '- [ ] ',
  },
  {
    id: 'math',
    command: '/math',
    label: 'Display LaTeX Equation',
    hint: 'KaTeX centered math block',
    snippet: '$$\n\n$$',
    cursorOffsetFromEnd: 3,
  },
  {
    id: 'cornell',
    command: '/cornell',
    label: 'Cornell Lecture Ledger',
    hint: 'Concepts, detailed notes & synthesis',
    snippet:
      '## Key Concepts & Cues\n- **Term:** Definition\n\n## Lecture Notes & Derivations\n\n\n## Synthesis Summary\n> ',
  },
  {
    id: 'meeting',
    command: '/meeting',
    label: 'Meeting & Action Ledger',
    hint: 'Decisions + harvestable action items',
    snippet:
      '## Context & Attendees\n- \n\n## Key Decisions\n- \n\n## Action Items\n- [ ] ',
  },
  {
    id: 'principle',
    command: '/principle',
    label: 'Operating Principle Callout',
    hint: 'Highlightable for Viveka Life Lessons',
    snippet: '> **Operating Principle:** ',
  },
];

interface SlashCommandRibbonProps {
  query: string;
  selectedIndex: number;
  onSelectTemplate: (tpl: SlashTemplateItem) => void;
}

export function SlashCommandRibbon({
  query,
  selectedIndex,
  onSelectTemplate,
}: SlashCommandRibbonProps) {
  const matches = useMemo(
    () =>
      SLASH_TEMPLATES.filter(
        (t) =>
          !query ||
          t.id.includes(query) ||
          t.label.toLowerCase().includes(query)
      ),
    [query]
  );

  if (matches.length === 0) return null;
  const safeIndex = selectedIndex % matches.length;

  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={ARANYA_SPRING}
      className="p-2 bg-[#FFFDF9] border border-[#2D4A3E]/35 rounded-xl shadow-[0_8px_24px_rgba(30,34,31,0.08)] space-y-1.5"
      role="listbox"
      aria-label="Manuscript slash templates"
    >
      <div className="flex items-center justify-between px-2 text-[10.5px] text-[#5E635C]">
        <span className="font-semibold text-[#2D4A3E]">Manuscript Blocks</span>
        <span className="font-mono">↑↓ navigate · Enter insert · Esc dismiss</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1">
        {matches.map((tpl, idx) => {
          const active = idx === safeIndex;
          return (
            <button
              key={tpl.id}
              type="button"
              onMouseDown={(e) => {
                // Prevent textarea blur before insertion
                e.preventDefault();
                onSelectTemplate(tpl);
              }}
              className={`text-left px-2.5 py-1.5 rounded-lg border transition-colors ${
                active
                  ? 'bg-[#E5EFE9] border-[#2D4A3E] text-[#1E221F]'
                  : 'bg-[#F7F4EC]/70 border-transparent hover:border-[#E2DBD0] text-[#1E221F]'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-medium truncate">{tpl.label}</span>
                <span className="text-[10px] font-mono text-[#A84B2F] shrink-0">
                  {tpl.command}
                </span>
              </div>
              <p className="text-[10.5px] text-[#5E635C] truncate">{tpl.hint}</p>
            </button>
          );
        })}
      </div>
    </motion.div>
  );
}

interface NoteActionHarvesterProps {
  content: string;
  selectedText: string;
  hasContent: boolean;
  onClearSelection: () => void;
  onPromoteTodoLine: (action: UncheckedNoteAction) => Promise<void>;
  onPromoteAllTodos: (actions: UncheckedNoteAction[]) => Promise<void>;
  onPromoteSelectionToTask: (text: string) => Promise<void>;
  onDistillSelectionToLesson: (text: string) => Promise<void>;
  onOpenInNotebook: () => Promise<void>;
}

export function NoteActionHarvester({
  content,
  selectedText,
  hasContent,
  onClearSelection,
  onPromoteTodoLine,
  onPromoteAllTodos,
  onPromoteSelectionToTask,
  onDistillSelectionToLesson,
  onOpenInNotebook,
}: NoteActionHarvesterProps) {
  const actions = useMemo(() => extractUncheckedNoteActions(content), [content]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const trimmedSelection = selectedText.trim();

  const runAction = async (key: string, fn: () => Promise<void>) => {
    if (busyKey) return;
    setBusyKey(key);
    try {
      await fn();
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-2">
      {/* Live Selection Quill Ribbon whenever text is highlighted */}
      <AnimatePresence initial={false}>
        {trimmedSelection.length >= 4 && (
          <motion.div
            key="selection-quill"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={ARANYA_SPRING}
            className="px-3.5 py-2 bg-[#F6E9E4]/65 border border-[#A84B2F]/35 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <span className="text-[#1E221F] truncate max-w-md">
              <strong className="text-[#A84B2F] font-semibold">Selection:</strong>{' '}
              <span className="italic">&ldquo;{trimmedSelection.slice(0, 90)}&rdquo;</span>
            </span>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <motion.button
                type="button"
                whileTap={TACTILE_TAP}
                disabled={Boolean(busyKey)}
                onClick={() =>
                  void runAction('sel-task', async () => {
                    await onPromoteSelectionToTask(trimmedSelection.slice(0, 220));
                    onClearSelection();
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-md whitespace-nowrap"
              >
                <CheckSquare className="w-3 h-3" />
                + Today Task
              </motion.button>
              <motion.button
                type="button"
                whileTap={TACTILE_TAP}
                disabled={Boolean(busyKey)}
                onClick={() =>
                  void runAction('sel-lesson', async () => {
                    await onDistillSelectionToLesson(trimmedSelection.slice(0, 2800));
                    onClearSelection();
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#A84B2F] bg-[#FFFDF9] border border-[#A84B2F]/35 hover:bg-[#F6E9E4] rounded-md whitespace-nowrap"
              >
                <Sparkles className="w-3 h-3" />
                + Viveka Lesson
              </motion.button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Compact Ink-to-Action & Notebook Bridge Strip */}
      <div className="px-3.5 py-2 bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          {actions.length > 0 ? (
            <button
              type="button"
              onClick={() => setDrawerOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 font-medium text-[#2D4A3E] hover:text-[#1E221F]"
            >
              <CheckSquare className="w-3.5 h-3.5 text-[#A84B2F]" />
              <span>
                <span className="tabular-nums-mono font-semibold">{actions.length}</span>{' '}
                unchecked action {actions.length === 1 ? 'item' : 'items'} in note
              </span>
              {drawerOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          ) : (
            <span className="text-[11px] text-[#5E635C]">
              Type <code className="font-mono bg-[#EFEAE0] px-1 py-0.5 rounded">/</code> at line start for blocks ·{' '}
              <code className="font-mono bg-[#EFEAE0] px-1 py-0.5 rounded">- [ ]</code> for harvestable tasks · Highlight text to promote
            </span>
          )}

          <div className="flex items-center gap-2 shrink-0">
            {actions.length > 1 && (
              <motion.button
                type="button"
                whileTap={TACTILE_TAP}
                disabled={Boolean(busyKey)}
                onClick={() =>
                  void runAction('all-todos', () => onPromoteAllTodos(actions))
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#A84B2F] bg-[#FFFDF9] border border-[#A84B2F]/35 hover:bg-[#F6E9E4] rounded-md whitespace-nowrap disabled:opacity-50"
              >
                {busyKey === 'all-todos' ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <CheckSquare className="w-3 h-3" />
                )}
                Harvest All ({actions.length})
              </motion.button>
            )}

            <motion.button
              type="button"
              whileTap={TACTILE_TAP}
              disabled={!hasContent || Boolean(busyKey)}
              onClick={() => void runAction('notebook', onOpenInNotebook)}
              title="Open or create a Grounded Gemini Research Notebook with this note attached"
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#2D4A3E] bg-[#E5EFE9] hover:bg-[#D5E6DC] rounded-md whitespace-nowrap disabled:opacity-50"
            >
              {busyKey === 'notebook' ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <BookOpen className="w-3 h-3" />
              )}
              Study in Gemini Notebook
              <ArrowUpRight className="w-3 h-3" />
            </motion.button>
          </div>
        </div>

        {/* Expandable Harvestable `- [ ]` Checkboxes List */}
        {drawerOpen && actions.length > 0 && (
          <div className="pt-2 border-t border-[#E2DBD0] divide-y divide-[#EFEAE0]">
            {actions.map((act) => (
              <div
                key={`${act.lineIndex}-${act.text}`}
                className="py-1.5 flex items-center justify-between gap-3 text-xs"
              >
                <span className="text-[#1E221F] truncate">{act.text}</span>
                <motion.button
                  type="button"
                  whileTap={TACTILE_TAP}
                  disabled={Boolean(busyKey)}
                  onClick={() =>
                    void runAction(`line-${act.lineIndex}`, () => onPromoteTodoLine(act))
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-md whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  Promote to Today
                </motion.button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
