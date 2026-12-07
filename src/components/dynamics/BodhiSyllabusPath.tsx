import React, { useMemo } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Play, Sparkles } from 'lucide-react';
import type { CourseItem } from '../../types/aranya';
import { ARANYA_SPRING, TACTILE_TAP } from '../MotionPrimitives';
import { BodhiBudGlyph } from '../SacredMotifs';

interface BodhiSyllabusPathProps {
  course: CourseItem;
  onToggleModule: (modId: string) => void;
  onStartStudyBlock: () => void;
  onFocusAddInput: () => void;
}

export function BodhiSyllabusPath({
  course,
  onToggleModule,
  onStartStudyBlock,
  onFocusAddInput,
}: BodhiSyllabusPathProps) {
  const modules = course.modules;
  const doneCount = modules.filter((m) => m.completed).length;
  const pct = modules.length > 0 ? Math.round((doneCount / modules.length) * 100) : 0;
  const frontierIdx = modules.findIndex((m) => !m.completed);
  const frontierMod = frontierIdx >= 0 ? modules[frontierIdx] : null;
  const hoursLogged = Math.round((course.studyMinutesLogged / 60) * 10) / 10;

  // Build winding sinusoidal botanical branch coordinates
  const branchGeometry = useMemo(() => {
    if (modules.length === 0) return null;
    const stepX = 118;
    const startX = 52;
    const width = Math.max(460, startX * 2 + (modules.length - 1) * stepX);
    const points = modules.map((m, idx) => ({
      mod: m,
      idx,
      x: startX + idx * stepX,
      y: idx % 2 === 0 ? 42 : 68,
    }));

    let fullPath = `M 16 55 Q ${points[0].x - 18} ${points[0].y}, ${points[0].x} ${points[0].y}`;
    for (let i = 0; i < points.length - 1; i++) {
      const curr = points[i];
      const next = points[i + 1];
      const midX = (curr.x + next.x) / 2;
      fullPath += ` C ${midX} ${curr.y}, ${midX} ${next.y}, ${next.x} ${next.y}`;
    }
    const last = points[points.length - 1];
    fullPath += ` Q ${last.x + 22} ${last.y}, ${last.x + 38} 55`;

    return { width, points, fullPath };
  }, [modules]);

  const circumference = 2 * Math.PI * 21;
  const dashOffset = circumference * (1 - pct / 100);

  return (
    <div className="p-4 sm:p-5 bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl space-y-4">
      {/* Top Mastery Ring + Frontier Callout */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          {/* Concentric Mastery SVG Ring */}
          <div className="relative w-13 h-13 shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 52 52" className="w-13 h-13 -rotate-90" aria-hidden="true">
              <circle cx="26" cy="26" r="21" fill="none" stroke="#E2DBD0" strokeWidth="4" />
              <circle
                cx="26"
                cy="26"
                r="21"
                fill="none"
                stroke="#2D4A3E"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="transition-[stroke-dashoffset] duration-500"
              />
            </svg>
            <span className="absolute text-[11px] font-semibold tabular-nums-mono text-[#1E221F]">
              {pct}%
            </span>
          </div>

          <div className="min-w-0 space-y-0.5">
            <p className="text-xs font-semibold text-[#2D4A3E]">
              Bodhi Syllabus Branch · {doneCount}/{modules.length} modules bloomed
            </p>
            {frontierMod ? (
              <p className="text-xs text-[#5E635C] truncate">
                Active Frontier:{' '}
                <strong className="text-[#1E221F] font-medium">{frontierMod.title}</strong>
              </p>
            ) : modules.length > 0 ? (
              <p className="text-xs text-[#2E6F40] flex items-center gap-1 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Every syllabus module in this track has bloomed ({hoursLogged}h invested)
              </p>
            ) : (
              <p className="text-xs text-[#5E635C]">
                Plant chapters or weekly milestones below to grow this track&apos;s branch
              </p>
            )}
          </div>
        </div>

        {frontierMod ? (
          <motion.button
            type="button"
            whileTap={TACTILE_TAP}
            onClick={onStartStudyBlock}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#FFFDF9] bg-[#A84B2F] hover:bg-[#8E3E26] rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Play className="w-3 h-3 fill-current" />
            Focus Frontier
          </motion.button>
        ) : modules.length === 0 ? (
          <button
            type="button"
            onClick={onFocusAddInput}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#2D4A3E] bg-[#E5EFE9] hover:bg-[#D5E6DC] rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Plant First Module
          </button>
        ) : null}
      </div>

      {/* Interactive Winding Botanical Branch */}
      {branchGeometry && (
        <div className="overflow-x-auto pb-1 -mx-1 px-1">
          <div
            style={{ width: `${branchGeometry.width}px` }}
            className="relative h-[116px] select-none"
          >
            <svg
              width={branchGeometry.width}
              height={116}
              viewBox={`0 0 ${branchGeometry.width} 116`}
              fill="none"
              aria-hidden="true"
              className="absolute inset-0 pointer-events-none"
            >
              {/* Sandstone Dormant Branch */}
              <path
                d={branchGeometry.fullPath}
                stroke="#D5CEC2"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              {/* Living Sap Overlay proportional to completion */}
              <path
                d={branchGeometry.fullPath}
                stroke="#2D4A3E"
                strokeWidth="2.8"
                strokeLinecap="round"
                pathLength={100}
                strokeDasharray="100"
                strokeDashoffset={100 - pct}
                className="transition-[stroke-dashoffset] duration-500"
              />
            </svg>

            {/* Interactive Leaf / Bud Nodes */}
            {branchGeometry.points.map(({ mod, idx, x, y }) => {
              const isFrontier = idx === frontierIdx;
              const state: 'dormant' | 'bud' | 'bloom' = mod.completed
                ? 'bloom'
                : isFrontier
                  ? 'bud'
                  : 'dormant';
              const labelAbove = idx % 2 === 0;

              return (
                <div
                  key={mod.id}
                  style={{ left: `${x}px`, top: `${y}px` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
                >
                  <motion.button
                    type="button"
                    role="checkbox"
                    aria-checked={mod.completed}
                    aria-label={`${mod.completed ? 'Completed' : 'Incomplete'} module: ${mod.title}`}
                    whileTap={TACTILE_TAP}
                    transition={ARANYA_SPRING}
                    onClick={() => onToggleModule(mod.id)}
                    title={`${idx + 1}. ${mod.title} — Click to mark ${
                      mod.completed ? 'incomplete' : 'complete'
                    }`}
                    className={`w-10 h-10 rounded-full border flex items-center justify-center shadow-2xs transition-colors ${
                      state === 'bloom'
                        ? 'bg-[#E5EFE9] border-[#2D4A3E] text-[#2D4A3E]'
                        : state === 'bud'
                          ? 'bg-[#FFFDF9] border-[#A84B2F] text-[#A84B2F] ring-4 ring-[#A84B2F]/15'
                          : 'bg-[#FFFDF9] border-[#D5CEC2] text-[#5E635C] hover:border-[#2D4A3E]'
                    }`}
                  >
                    <BodhiBudGlyph state={state} size={18} />
                  </motion.button>

                  <span
                    style={{ top: labelAbove ? '-24px' : '44px' }}
                    className={`absolute w-[106px] text-center text-[10.5px] leading-tight truncate pointer-events-none ${
                      state === 'bud'
                        ? 'font-semibold text-[#A84B2F]'
                        : mod.completed
                          ? 'text-[#2D4A3E] font-medium'
                          : 'text-[#5E635C]'
                    }`}
                  >
                    {idx + 1}. {mod.title}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
