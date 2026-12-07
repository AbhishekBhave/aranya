import React, { useMemo } from 'react';
import { motion } from 'motion/react';
import { Check, Crosshair, Layers, Plus, Sparkles } from 'lucide-react';
import type { NotebookItem, NotebookSource } from '../../types/aranya';
import { TACTILE_TAP } from '../MotionPrimitives';
import { BinduMark } from '../SacredMotifs';

interface SutraSynthesisLoomProps {
  mode: 'notebook' | 'chat';
  showDevanagari: boolean;
  // Notebook mode props
  notebook: NotebookItem | null;
  isNotebookSynthesizing: boolean;
  onToggleSource: (sourceId: string) => void;
  onSetAllSources: (nextSources: NotebookSource[]) => void;
  onOpenAddSource: () => void;
  // Chat mode props
  includeWorkspaceContext: boolean;
  isChatSynthesizing: boolean;
  counts: {
    sankalpas: number;
    openTasks: number;
    activeGoals: number;
    courses: number;
    triage: number;
  };
  onToggleWorkspaceContext?: () => void;
  onQuickDomainPrompt: (prompt: string) => void;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function SutraSynthesisLoom({
  mode,
  showDevanagari,
  notebook,
  isNotebookSynthesizing,
  onToggleSource,
  onSetAllSources,
  onOpenAddSource,
  includeWorkspaceContext,
  isChatSynthesizing,
  counts,
  onToggleWorkspaceContext,
  onQuickDomainPrompt,
}: SutraSynthesisLoomProps) {
  const sourceStats = useMemo(() => {
    if (!notebook) return { items: [], totalEnabledWords: 0, soloedId: null as string | null };
    const withWords = notebook.sources.map((s) => ({
      ...s,
      words: countWords(s.content),
    }));
    const totalEnabledWords = withWords
      .filter((s) => s.enabled)
      .reduce((acc, s) => acc + Math.max(1, s.words), 0);
    const enabledList = withWords.filter((s) => s.enabled);
    const soloedId =
      withWords.length > 1 && enabledList.length === 1 ? enabledList[0].id : null;
    return { items: withWords, totalEnabledWords, soloedId };
  }, [notebook]);

  const chatStreams = useMemo(
    () => [
      {
        id: 'sankalpas',
        label: 'Sankalpas',
        countLabel: `${counts.sankalpas}/3`,
        prompt:
          'Review my pinned Sankalpas today and help me sequence them into clean deep-work blocks.',
      },
      {
        id: 'tasks',
        label: 'Open Tasks',
        countLabel: `${counts.openTasks}`,
        prompt:
          'Audit my open tasks and suggest the top 3 high-leverage items to execute vs. defer.',
      },
      {
        id: 'goals',
        label: '90d Goals',
        countLabel: `${counts.activeGoals}`,
        prompt:
          'Compare my active quarterly goals’ Effort Rhythm blocks against Outcome Milestones—where should I invest focus next?',
      },
      {
        id: 'courses',
        label: 'Study Tracks',
        countLabel: `${counts.courses}`,
        prompt:
          'Design a focused active-recall study session across my current courses and skill tracks.',
      },
      {
        id: 'triage',
        label: 'Triage Queue',
        countLabel: `${counts.triage}`,
        prompt:
          'Help me apply Neti Neti to my incoming Canvas & email triage items.',
      },
    ],
    [counts]
  );

  if (mode === 'notebook' && !notebook) {
    return null;
  }

  const synthesizing = mode === 'notebook' ? isNotebookSynthesizing : isChatSynthesizing;

  return (
    <section className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-4 sm:p-5 space-y-3 shadow-[0_2px_12px_rgba(30,34,31,0.03)]">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-medium text-[#2D4A3E]">
          <Layers className="w-3.5 h-3.5 text-[#A84B2F]" />
          <span>
            {mode === 'notebook'
              ? 'Sutra Synthesis Loom · Source Grounding Conduit'
              : 'Sutra Context Lens · Live Workspace Grounding'}
          </span>
          {showDevanagari && (
            <span className="font-devanagari text-[#5E635C] font-normal">· सूत्र तन्तु</span>
          )}
        </div>

        {mode === 'notebook' && notebook && (
          <div className="flex items-center gap-3 text-[11px] text-[#5E635C]">
            <span className="tabular-nums-mono">
              {sourceStats.items.filter((s) => s.enabled).length}/{sourceStats.items.length} sources active ·{' '}
              {sourceStats.totalEnabledWords.toLocaleString()} grounding words
            </span>
            {sourceStats.soloedId && (
              <button
                type="button"
                onClick={() =>
                  onSetAllSources(notebook.sources.map((s) => ({ ...s, enabled: true })))
                }
                className="font-semibold text-[#A84B2F] hover:underline"
              >
                Enable All Sources
              </button>
            )}
          </div>
        )}

        {mode === 'chat' && (
          <span className="text-[11px] text-[#5E635C]">
            Click any live workspace stream below to interrogate that domain
          </span>
        )}
      </div>

      {/* Loom Body */}
      {mode === 'notebook' && notebook ? (
        notebook.sources.length === 0 ? (
          <div className="py-3 px-4 bg-[#F7F4EC] border border-dashed border-[#D6CEC1] rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs text-[#5E635C]">
            <span>
              No grounding threads spun yet — attach course notes, readings, or Google Drive docs to ground Gemini.
            </span>
            <button
              type="button"
              onClick={onOpenAddSource}
              className="inline-flex items-center gap-1 px-3 py-1.5 font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-lg whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Attach First Source
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl p-3.5">
            {/* Left Bank: Interactive Source Spools with Mute & Solo */}
            <div className="lg:col-span-7 flex flex-wrap gap-2">
              {sourceStats.items.slice(0, 8).map((src) => {
                const sharePct =
                  src.enabled && sourceStats.totalEnabledWords > 0
                    ? Math.max(6, Math.round((src.words / sourceStats.totalEnabledWords) * 100))
                    : 0;
                const isSolo = sourceStats.soloedId === src.id;

                return (
                  <div
                    key={src.id}
                    className={`inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1.5 rounded-lg border text-xs transition-colors max-w-[235px] ${
                      src.enabled
                        ? 'bg-[#FFFDF9] border-[#2D4A3E]/45 text-[#1E221F]'
                        : 'bg-[#EFEAE0]/60 border-[#E2DBD0] text-[#5E635C] opacity-70'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onToggleSource(src.id)}
                      title={`${src.title} (${src.words} words) · Click to ${
                        src.enabled ? 'mute' : 'enable'
                      }`}
                      className="flex items-center gap-1.5 min-w-0 text-left"
                    >
                      <span
                        className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center shrink-0 ${
                          src.enabled
                            ? 'bg-[#2D4A3E] border-[#2D4A3E] text-[#FFFDF9]'
                            : 'border-[#C5BDB0]'
                        }`}
                      >
                        {src.enabled && <Check className="w-2.5 h-2.5" />}
                      </span>
                      <span className="truncate font-medium">{src.title}</span>
                    </button>

                    {src.enabled && (
                      <span className="text-[10px] tabular-nums-mono text-[#5E635C] shrink-0">
                        {sharePct}%
                      </span>
                    )}

                    {notebook.sources.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isSolo) {
                            onSetAllSources(
                              notebook.sources.map((s) => ({ ...s, enabled: true }))
                            );
                          } else {
                            onSetAllSources(
                              notebook.sources.map((s) => ({ ...s, enabled: s.id === src.id }))
                            );
                          }
                        }}
                        title={isSolo ? 'Restore all sources' : `Solo "${src.title}" only`}
                        className={`p-1 rounded transition-colors shrink-0 ${
                          isSolo
                            ? 'bg-[#A84B2F] text-[#FFFDF9]'
                            : 'text-[#5E635C] hover:text-[#A84B2F] hover:bg-[#EFEAE0]'
                        }`}
                      >
                        <Crosshair className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Right Conduit SVG: Threads converging into the Gemini Bindu Prism */}
            <div className="lg:col-span-5 flex items-center justify-between gap-3">
              <svg
                viewBox="0 0 210 74"
                className="flex-1 h-[68px] select-none overflow-visible"
                aria-hidden="true"
              >
                {sourceStats.items.slice(0, 6).map((src, i, arr) => {
                  const y =
                    arr.length === 1
                      ? 37
                      : 10 + (i / Math.max(1, arr.length - 1)) * 54;
                  return (
                    <path
                      key={src.id}
                      d={`M 4 ${y.toFixed(1)} C 62 ${y.toFixed(1)}, 78 37, 134 37`}
                      fill="none"
                      stroke={
                        !src.enabled
                          ? '#D5CEC2'
                          : synthesizing
                            ? '#A84B2F'
                            : '#2D4A3E'
                      }
                      strokeWidth={src.enabled ? '1.8' : '1'}
                      strokeOpacity={src.enabled ? 0.78 : 0.45}
                      strokeDasharray={!src.enabled ? '3 3' : synthesizing ? '5 4' : undefined}
                      className={src.enabled && synthesizing ? 'animate-sutra-flow-fast' : ''}
                    />
                  );
                })}

                {/* Output rays to Studio */}
                {[-16, 0, 16].map((dy, idx) => (
                  <path
                    key={idx}
                    d={`M 134 37 Q 168 37, 204 ${(37 + dy).toFixed(1)}`}
                    fill="none"
                    stroke={synthesizing ? '#C2851E' : '#2D4A3E'}
                    strokeOpacity="0.45"
                    strokeWidth="1.4"
                    strokeDasharray={synthesizing ? '4 4' : undefined}
                    className={synthesizing ? 'animate-sutra-flow-fast' : ''}
                  />
                ))}

                {/* Central Gemini Bindu Core */}
                <circle
                  cx="134"
                  cy="37"
                  r="14"
                  fill="#FFFDF9"
                  stroke={synthesizing ? '#A84B2F' : '#2D4A3E'}
                  strokeWidth="1.6"
                />
                <circle
                  cx="134"
                  cy="37"
                  r="4.5"
                  fill={synthesizing ? '#A84B2F' : '#2D4A3E'}
                  className={synthesizing ? 'animate-bindu-breathe' : ''}
                />
              </svg>

              <div className="text-right shrink-0 space-y-0.5">
                <p className="text-[11px] font-semibold text-[#1E221F]">
                  {synthesizing ? 'Synthesizing…' : 'Grounded Core'}
                </p>
                <p className="text-[10px] tabular-nums-mono text-[#5E635C]">
                  {notebook.artifacts.length} studio outputs
                </p>
              </div>
            </div>
          </div>
        )
      ) : (
        /* WORKSPACE CHAT MODE: 5-Stream Context Conduit */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl p-3.5">
          <div className="lg:col-span-8 flex flex-wrap gap-2">
            {chatStreams.map((st) => (
              <motion.button
                key={st.id}
                type="button"
                whileTap={TACTILE_TAP}
                onClick={() => onQuickDomainPrompt(st.prompt)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                  includeWorkspaceContext
                    ? 'bg-[#FFFDF9] border-[#2D4A3E]/35 hover:border-[#2D4A3E] text-[#1E221F]'
                    : 'bg-[#EFEAE0]/60 border-[#E2DBD0] text-[#5E635C]'
                }`}
              >
                <Sparkles className="w-3 h-3 text-[#2D4A3E]" />
                <span className="font-medium">{st.label}</span>
                <span className="text-[10px] tabular-nums-mono px-1.5 py-0.5 rounded bg-[#EFEAE0] text-[#1E221F]">
                  {st.countLabel}
                </span>
              </motion.button>
            ))}
          </div>

          <div className="lg:col-span-4 flex items-center justify-end gap-3">
            <svg viewBox="0 0 130 50" className="w-28 h-11 overflow-visible" aria-hidden="true">
              {[8, 19, 25, 31, 42].map((y, idx) => (
                <path
                  key={idx}
                  d={`M 2 ${y} C 45 ${y}, 68 25, 108 25`}
                  fill="none"
                  stroke={
                    !includeWorkspaceContext
                      ? '#D5CEC2'
                      : synthesizing
                        ? '#A84B2F'
                        : '#2D4A3E'
                  }
                  strokeWidth="1.5"
                  strokeOpacity={includeWorkspaceContext ? 0.72 : 0.4}
                  strokeDasharray={!includeWorkspaceContext ? '3 3' : synthesizing ? '4 3' : undefined}
                  className={includeWorkspaceContext && synthesizing ? 'animate-sutra-flow-fast' : ''}
                />
              ))}
              <circle
                cx="108"
                cy="25"
                r="11"
                fill="#FFFDF9"
                stroke={includeWorkspaceContext ? '#2D4A3E' : '#C5BDB0'}
                strokeWidth="1.5"
              />
            </svg>

            {onToggleWorkspaceContext && (
              <button
                type="button"
                onClick={onToggleWorkspaceContext}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2D4A3E] hover:underline shrink-0"
              >
                <BinduMark size={14} className="text-[#A84B2F]" />
                {includeWorkspaceContext ? 'Context Live' : 'Enable Context'}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
