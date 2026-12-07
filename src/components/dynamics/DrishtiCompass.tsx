import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronDown, ChevronUp, Compass, Plus, Sparkles } from 'lucide-react';
import {
  LIFE_PILLARS,
  type ExternalEvent,
  type FocusBlock,
  type GoalItem,
  type LifePillar,
  type TaskItem,
} from '../../types/aranya';
import { ARANYA_SPRING, TACTILE_TAP } from '../MotionPrimitives';
import { getTaskBoardDayKey } from '../../lib/taskRollover';

type HorizonTab = 'weekly' | 'quarterly' | 'yearly';

interface WeekDayInfo {
  key: string;
  weekday: string;
  dayNum: number;
  isToday: boolean;
}

interface DrishtiCompassProps {
  tab: HorizonTab;
  selectedPillar: LifePillar | 'All';
  highlightedGoalId: string | null;
  showDevanagari: boolean;
  weekDays: WeekDayInfo[];
  tasks: TaskItem[];
  focusBlocks: FocusBlock[];
  goals: GoalItem[];
  externalEvents: ExternalEvent[];
  onSelectTab: (tab: HorizonTab) => void;
  onSelectPillar: (pillar: LifePillar | 'All') => void;
  onHighlightGoal: (goalId: string | null) => void;
  onFocusDayKey: (dayKey: string) => void;
  onSeedObjectiveForPillar: (pillar: LifePillar) => void;
  onLinkTaskToGoal?: (taskId: string, goalId: string) => void;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeAnnularSector(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startAngle: number,
  endAngle: number
): string {
  const startOuter = polarToCartesian(cx, cy, outerR, endAngle);
  const endOuter = polarToCartesian(cx, cy, outerR, startAngle);
  const startInner = polarToCartesian(cx, cy, innerR, endAngle);
  const endInner = polarToCartesian(cx, cy, innerR, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';

  return [
    `M ${endOuter.x.toFixed(2)} ${endOuter.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${startOuter.x.toFixed(2)} ${startOuter.y.toFixed(2)}`,
    `L ${startInner.x.toFixed(2)} ${startInner.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${endInner.x.toFixed(2)} ${endInner.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function describeArcStroke(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
): string {
  const clampedEnd = Math.min(startAngle + 359.2, Math.max(startAngle + 0.5, endAngle));
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, clampedEnd);
  const largeArc = clampedEnd - startAngle > 180 ? '1' : '0';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export function computeEventDurationMins(ev: ExternalEvent): number {
  if (ev.allDay) return 0;
  const s = new Date(ev.startIso).getTime();
  const e = new Date(ev.endIso).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return 45;
  return Math.min(240, Math.round((e - s) / 60000));
}

export function DrishtiCompass({
  tab,
  selectedPillar,
  highlightedGoalId,
  showDevanagari,
  weekDays,
  tasks,
  focusBlocks,
  goals,
  externalEvents,
  onSelectTab,
  onSelectPillar,
  onHighlightGoal,
  onFocusDayKey,
  onSeedObjectiveForPillar,
  onLinkTaskToGoal,
}: DrishtiCompassProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [dragOverGoalId, setDragOverGoalId] = useState<string | null>(null);

  // Compute 5-Pillar vitality, Quarterly Effort/Outcome ratios, and 7-Day capacity
  const telemetry = useMemo(() => {
    const pillarStats = LIFE_PILLARS.map((p, idx) => {
      const pGoals = goals.filter((g) => g.pillar === p.id && g.status !== 'archived');
      const pOpenTasks = tasks.filter((t) => t.pillar === p.id && t.status === 'todo');
      const pEffortBlocks = pGoals.reduce((acc, g) => acc + g.completedFocusBlocks, 0);
      const rawScore = pGoals.length * 2.2 + pOpenTasks.length * 1.1 + pEffortBlocks * 0.35;
      return {
        ...p,
        idx,
        goalCount: pGoals.length,
        taskCount: pOpenTasks.length,
        effortBlocks: pEffortBlocks,
        rawScore,
      };
    });

    const maxScore = Math.max(4, ...pillarStats.map((p) => p.rawScore));
    const pillars = pillarStats.map((p) => ({
      ...p,
      vitality: Math.min(1, p.rawScore / maxScore),
      neglected: p.goalCount === 0 && p.taskCount === 0,
    }));

    const qGoals = goals.filter((g) => g.horizon === 'quarterly' && g.status !== 'archived');
    const totalTargetBlocks = qGoals.reduce((s, g) => s + Math.max(1, g.targetFocusBlocks), 0);
    const totalDoneBlocks = qGoals.reduce((s, g) => s + g.completedFocusBlocks, 0);
    const effortRatio =
      qGoals.length > 0 ? Math.min(1, totalDoneBlocks / Math.max(1, totalTargetBlocks)) : 0.08;

    const totalMs = qGoals.reduce((s, g) => s + g.milestones.length, 0);
    const doneMs = qGoals.reduce((s, g) => s + g.milestones.filter((m) => m.completed).length, 0);
    const outcomeRatio = totalMs > 0 ? Math.min(1, doneMs / totalMs) : 0.08;

    const activeTodayKey = weekDays.find((d) => d.isToday)?.key ?? weekDays[0]?.key ?? '';

    const dayLoads = weekDays.map((d) => {
      const blockMins = focusBlocks
        .filter((b) => b.dateKey === d.key && b.status !== 'cancelled')
        .reduce((acc, b) => acc + b.durationMins, 0);
      const evMins = externalEvents
        .filter((ev) => ev.startIso.slice(0, 10) === d.key)
        .reduce((acc, ev) => acc + computeEventDurationMins(ev), 0);
      const taskCount = tasks.filter(
        (t) =>
          t.status === 'todo' &&
          getTaskBoardDayKey(t, activeTodayKey) === d.key
      ).length;
      const totalMins = blockMins + evMins;
      return {
        ...d,
        totalMins,
        hours: Math.round((totalMins / 60) * 10) / 10,
        loadRatio: Math.min(1, (totalMins + taskCount * 25) / 360),
        overloaded: totalMins > 360,
      };
    });

    return {
      pillars,
      qGoals,
      effortRatio,
      outcomeRatio,
      totalDoneBlocks,
      totalTargetBlocks,
      doneMs,
      totalMs,
      dayLoads,
      neglectedPillars: pillars.filter((p) => p.neglected),
    };
  }, [goals, tasks, focusBlocks, externalEvents, weekDays]);

  const cx = 150;
  const cy = 150;

  return (
    <section className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-5 md:p-6 space-y-5 shadow-[0_2px_12px_rgba(30,34,31,0.03)]">
      {/* Top Bar */}
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-xs text-[#2D4A3E] font-medium">
            <Compass className="w-3.5 h-3.5 text-[#A84B2F]" />
            <span>Drishti Chakra · Tree-Ring Horizon &amp; Pillar Astrolabe</span>
            {showDevanagari && (
              <span className="font-devanagari text-[#5E635C] font-normal">· दृष्टि चक्र</span>
            )}
          </div>
          <p className="text-xs text-[#5E635C]">
            Click concentric growth rings to zoom horizons (7d · 90d · 1yr) or click a Life Pillar petal to filter alignment
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-[#5E635C] hover:text-[#1E221F] hover:bg-[#EFEAE0] rounded-lg transition-colors shrink-0"
        >
          {collapsed ? (
            <>
              Expand Compass <ChevronDown className="w-3.5 h-3.5" />
            </>
          ) : (
            <>
              Fold <ChevronUp className="w-3.5 h-3.5" />
            </>
          )}
        </button>
      </div>

      {!collapsed && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center pt-1">
          {/* Left: Interactive 3-Ring Tree-Growth SVG Astrolabe */}
          <div className="lg:col-span-5 flex flex-col items-center">
            <svg
              viewBox="0 0 300 300"
              className="w-full max-w-[276px] h-auto select-none overflow-visible"
              role="group"
              aria-label="Interactive Three-Ring Horizon and Life Pillar Compass"
            >
              {/* Subtle tree-bark outer botanical aura */}
              <circle
                cx={cx}
                cy={cy}
                r="141"
                fill="none"
                stroke="#E2DBD0"
                strokeWidth="1"
                strokeDasharray="3 4"
              />

              {/* OUTER RING: 5 Life Pillars (Yearly Vision & Balance) */}
              {telemetry.pillars.map((p, i) => {
                const startA = i * 72 + 2.5;
                const endA = (i + 1) * 72 - 2.5;
                const midA = (startA + endA) / 2;
                const isSelected = selectedPillar === p.id;
                const outerDynamicR = 109 + Math.round(p.vitality * 27);
                const labelPos = polarToCartesian(cx, cy, 123, midA);

                return (
                  <g
                    key={p.id}
                    onClick={() => onSelectPillar(isSelected ? 'All' : p.id)}
                    className="cursor-pointer group"
                  >
                    <title>
                      {`${p.id}: ${p.goalCount} goals, ${p.taskCount} open tasks · Click to ${
                        isSelected ? 'clear filter' : 'filter by ' + p.id
                      }`}
                    </title>
                    {/* Base sandstone slot */}
                    <path
                      d={describeAnnularSector(cx, cy, 102, 136, startA, endA)}
                      fill={isSelected ? '#E5EFE9' : '#F7F4EC'}
                      stroke={isSelected ? '#2D4A3E' : '#E2DBD0'}
                      strokeWidth={isSelected ? '1.6' : '1'}
                    />
                    {/* Living botanical growth fill */}
                    <path
                      d={describeAnnularSector(cx, cy, 102, outerDynamicR, startA, endA)}
                      fill={
                        isSelected
                          ? '#2D4A3E'
                          : p.neglected
                            ? '#F6E9E4'
                            : '#2D4A3E'
                      }
                      fillOpacity={isSelected ? 0.28 : p.neglected ? 0.75 : 0.16}
                    />
                    <text
                      x={labelPos.x}
                      y={labelPos.y}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      className="text-[9.5px] font-semibold fill-[#1E221F] pointer-events-none"
                    >
                      {p.id}
                    </text>
                  </g>
                );
              })}

              {/* MIDDLE SAPWOOD RING: Quarterly 90-Day Dual Effort vs. Outcome */}
              <g
                onClick={() => onSelectTab('quarterly')}
                className="cursor-pointer"
              >
                <title>
                  {`Quarterly (90-Day) Ring · Effort ${telemetry.totalDoneBlocks}/${telemetry.totalTargetBlocks} blocks, Milestones ${telemetry.doneMs}/${telemetry.totalMs} · Click to view Quarterly Objectives`}
                </title>
                <circle
                  cx={cx}
                  cy={cy}
                  r="82"
                  fill="none"
                  stroke={tab === 'quarterly' ? '#DFECE4' : '#EFEAE0'}
                  strokeWidth="22"
                />
                {/* Effort Rhythm Arc (Kumkum) */}
                <path
                  d={describeArcStroke(cx, cy, 88, 0, Math.max(12, telemetry.effortRatio * 359))}
                  fill="none"
                  stroke="#A84B2F"
                  strokeWidth="5.5"
                  strokeLinecap="round"
                />
                {/* Outcome Milestones Arc (Tulsi) */}
                <path
                  d={describeArcStroke(cx, cy, 76, 0, Math.max(12, telemetry.outcomeRatio * 359))}
                  fill="none"
                  stroke="#2D4A3E"
                  strokeWidth="5.5"
                  strokeLinecap="round"
                />
              </g>

              {/* INNER HEARTWOOD RING: Weekly Rolling 7-Day Capacity */}
              {telemetry.dayLoads.map((d, idx) => {
                const segSpan = 360 / 7;
                const sA = idx * segSpan + 2;
                const eA = (idx + 1) * segSpan - 2;
                const midA = (sA + eA) / 2;
                const dynamicR = 36 + Math.round(d.loadRatio * 26);
                const lbl = polarToCartesian(cx, cy, 49, midA);

                return (
                  <g
                    key={d.key}
                    onClick={() => {
                      onSelectTab('weekly');
                      onFocusDayKey(d.key);
                    }}
                    className="cursor-pointer"
                  >
                    <title>{`${d.weekday} ${d.dayNum}: ${d.hours}h scheduled · Click to inspect day`}</title>
                    <path
                      d={describeAnnularSector(cx, cy, 34, 63, sA, eA)}
                      fill={tab === 'weekly' && d.isToday ? '#E5EFE9' : '#F7F4EC'}
                      stroke={d.isToday ? '#2D4A3E' : '#E2DBD0'}
                      strokeWidth={d.isToday ? '1.4' : '0.9'}
                    />
                    <path
                      d={describeAnnularSector(cx, cy, 34, dynamicR, sA, eA)}
                      fill={d.overloaded ? '#A84B2F' : '#2D4A3E'}
                      fillOpacity={d.overloaded ? 0.35 : 0.22}
                    />
                    <text
                      x={lbl.x}
                      y={lbl.y}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      className="text-[8px] font-mono fill-[#1E221F] pointer-events-none"
                    >
                      {d.weekday.slice(0, 2)}
                    </text>
                  </g>
                );
              })}

              {/* CENTER HEARTWOOD BINDU CORE */}
              <g
                onClick={() => {
                  if (selectedPillar !== 'All') {
                    onSelectPillar('All');
                  } else {
                    const next: HorizonTab =
                      tab === 'weekly' ? 'quarterly' : tab === 'quarterly' ? 'yearly' : 'weekly';
                    onSelectTab(next);
                  }
                }}
                className="cursor-pointer"
              >
                <title>
                  {selectedPillar !== 'All'
                    ? `Filtered by ${selectedPillar} · Click center to reset to All Pillars`
                    : 'Click center to cycle horizon (7d → 90d → 1yr)'}
                </title>
                <circle
                  cx={cx}
                  cy={cy}
                  r="27"
                  fill="#FFFDF9"
                  stroke="#A84B2F"
                  strokeOpacity="0.5"
                  strokeWidth="1.3"
                />
                <text
                  x={cx}
                  y={cy - 4}
                  textAnchor="middle"
                  className="text-[10px] font-mono font-semibold fill-[#A84B2F]"
                >
                  {tab === 'weekly' ? '7D' : tab === 'quarterly' ? '90D' : '1YR'}
                </text>
                <text
                  x={cx}
                  y={cy + 9}
                  textAnchor="middle"
                  className="text-[8px] fill-[#5E635C]"
                >
                  {selectedPillar === 'All' ? 'All 5' : selectedPillar}
                </text>
              </g>
            </svg>

            {/* Ring Legend */}
            <div className="flex flex-wrap items-center justify-center gap-3 text-[11px] text-[#5E635C] mt-1">
              <button
                type="button"
                onClick={() => onSelectTab('weekly')}
                className={`inline-flex items-center gap-1.5 hover:text-[#1E221F] ${
                  tab === 'weekly' ? 'font-semibold text-[#1E221F]' : ''
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-[#2D4A3E]/60" />
                Inner: 7d Load
              </button>
              <button
                type="button"
                onClick={() => onSelectTab('quarterly')}
                className={`inline-flex items-center gap-1.5 hover:text-[#1E221F] ${
                  tab === 'quarterly' ? 'font-semibold text-[#1E221F]' : ''
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-[#A84B2F]" />
                Mid: 90d Effort
              </button>
              <button
                type="button"
                onClick={() => onSelectTab('yearly')}
                className={`inline-flex items-center gap-1.5 hover:text-[#1E221F] ${
                  tab === 'yearly' ? 'font-semibold text-[#1E221F]' : ''
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-[#2D4A3E]" />
                Outer: 5 Pillars
              </button>
            </div>
          </div>

          {/* Right: Live 5-Pillar Balance Bars + Neglected Pillar Prompt + Goal Threading */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-[#1E221F]">
                Five-Pillar Vitality &amp; Filter
              </p>
              {selectedPillar !== 'All' && (
                <button
                  type="button"
                  onClick={() => onSelectPillar('All')}
                  className="text-xs font-medium text-[#A84B2F] hover:underline"
                >
                  Clear {selectedPillar} filter
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
              {telemetry.pillars.map((p) => {
                const active = selectedPillar === p.id;
                return (
                  <motion.button
                    key={p.id}
                    type="button"
                    whileTap={TACTILE_TAP}
                    transition={ARANYA_SPRING}
                    onClick={() => onSelectPillar(active ? 'All' : p.id)}
                    className={`p-2.5 rounded-xl border text-left space-y-1.5 transition-colors ${
                      active
                        ? 'bg-[#2D4A3E] border-[#2D4A3E] text-[#FFFDF9]'
                        : p.neglected
                          ? 'bg-[#F6E9E4]/55 border-[#E2DBD0] hover:border-[#A84B2F]/50 text-[#1E221F]'
                          : 'bg-[#F7F4EC] border-[#E2DBD0] hover:border-[#2D4A3E]/50 text-[#1E221F]'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-1">
                      <span className="text-xs font-semibold">{p.id}</span>
                      {showDevanagari && (
                        <span
                          className={`font-devanagari text-[10px] ${
                            active ? 'text-[#E5EFE9]' : 'text-[#A84B2F]'
                          }`}
                        >
                          {p.devanagari}
                        </span>
                      )}
                    </div>
                    <div className="h-1 rounded-full bg-black/10 overflow-hidden">
                      <div
                        style={{ width: `${Math.max(10, Math.round(p.vitality * 100))}%` }}
                        className={`h-full rounded-full ${
                          active ? 'bg-[#FFFDF9]' : p.neglected ? 'bg-[#A84B2F]/60' : 'bg-[#2D4A3E]'
                        }`}
                      />
                    </div>
                    <p
                      className={`text-[10px] tabular-nums-mono ${
                        active ? 'text-[#E5EFE9]' : 'text-[#5E635C]'
                      }`}
                    >
                      {p.goalCount}g · {p.taskCount}t
                    </p>
                  </motion.button>
                );
              })}
            </div>

            {/* Neglected-Pillar Drift Alert */}
            {telemetry.neglectedPillars.length > 0 && (
              <div className="p-3 bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#5E635C] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#A84B2F] shrink-0" />
                  <span>
                    Unseeded pillars:{' '}
                    <strong className="text-[#1E221F]">
                      {telemetry.neglectedPillars.map((p) => p.id).join(', ')}
                    </strong>{' '}
                    have 0 active goals or open tasks.
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onSeedObjectiveForPillar(telemetry.neglectedPillars[0].id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 font-medium text-[#2D4A3E] bg-[#E5EFE9] hover:bg-[#D5E6DC] rounded-lg transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" />
                  Seed {telemetry.neglectedPillars[0].id} Objective
                </button>
              </div>
            )}

            {/* Interactive Goal-to-Task Alignment Strip (Click to highlight or Drag a task onto a Goal to link!) */}
            {telemetry.qGoals.length > 0 && (
              <div className="space-y-1.5 pt-1 border-t border-[#EFEAE0]">
                <p className="text-[11px] text-[#5E635C]">
                  {tab === 'weekly'
                    ? 'Hover/click a 90-day objective to illuminate linked tasks — or drag any task card here to link it:'
                    : 'Active 90-Day Effort vs. Outcome Alignment:'}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {telemetry.qGoals.slice(0, 6).map((g) => {
                    const isHighlighted = highlightedGoalId === g.id;
                    const isDragTarget = dragOverGoalId === g.id;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onMouseEnter={() => onHighlightGoal(g.id)}
                        onMouseLeave={() => onHighlightGoal(null)}
                        onClick={() => onHighlightGoal(isHighlighted ? null : g.id)}
                        onDragOver={(e) => {
                          if (!onLinkTaskToGoal) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'link';
                          setDragOverGoalId(g.id);
                        }}
                        onDragLeave={() =>
                          setDragOverGoalId((prev) => (prev === g.id ? null : prev))
                        }
                        onDrop={(e) => {
                          e.preventDefault();
                          setDragOverGoalId(null);
                          const taskId = e.dataTransfer.getData('text/plain');
                          if (taskId && onLinkTaskToGoal) {
                            onLinkTaskToGoal(taskId, g.id);
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition-colors max-w-[240px] ${
                          isDragTarget
                            ? 'bg-[#E5EFE9] border-[#2D4A3E] ring-2 ring-[#2D4A3E]/25 text-[#1E221F]'
                            : isHighlighted
                              ? 'bg-[#F6E9E4] border-[#A84B2F] text-[#1E221F]'
                              : 'bg-[#FFFDF9] border-[#E2DBD0] hover:border-[#2D4A3E] text-[#1E221F]'
                        }`}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-[#A84B2F] shrink-0" />
                        <span className="truncate font-medium">{g.title}</span>
                        <span className="text-[10px] tabular-nums-mono text-[#5E635C] shrink-0">
                          {g.completedFocusBlocks}/{g.targetFocusBlocks}b
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
