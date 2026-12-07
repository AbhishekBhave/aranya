import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Plus, Sun, Sunset } from 'lucide-react';
import type { ExternalEvent, FocusBlock } from '../../types/aranya';
import { TACTILE_TAP } from '../MotionPrimitives';

const DAY_START_MINS = 6 * 60; // 06:00
const DAY_END_MINS = 22 * 60; // 22:00
const SPAN_MINS = DAY_END_MINS - DAY_START_MINS; // 960 mins

interface BusyInterval {
  startMins: number;
  endMins: number;
  kind: 'focus' | 'event';
  label: string;
  completed?: boolean;
}

interface ClearingSlot {
  startMins: number;
  endMins: number;
  durationMins: number;
  suggestedBlockMins: number;
  startHHMM: string;
  endHHMM: string;
}

function minsToHHMM(totalMins: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMins)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function parseHHMM(hhmm: string): number | null {
  const parts = hhmm.split(':').map(Number);
  if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return null;
  return parts[0] * 60 + parts[1];
}

function isoToLocalMins(iso: string): number | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.getHours() * 60 + d.getMinutes();
}

interface SolarDayArcProps {
  focusBlocks: FocusBlock[];
  timelineEvents: ExternalEvent[];
  onSelectClearing: (startHHMM: string, durationMins: number) => void;
}

export function SolarDayArc({
  focusBlocks,
  timelineEvents,
  onSelectClearing,
}: SolarDayArcProps) {
  const [nowMins, setNowMins] = useState(() => {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  });

  useEffect(() => {
    const id = window.setInterval(() => {
      const now = new Date();
      setNowMins(now.getHours() * 60 + now.getMinutes());
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const { segments, clearings } = useMemo(() => {
    const raw: BusyInterval[] = [];

    for (const b of focusBlocks) {
      const start = parseHHMM(b.startTime);
      if (start === null) continue;
      const s = Math.max(DAY_START_MINS, start);
      const e = Math.min(DAY_END_MINS, start + b.durationMins);
      if (e > s) {
        raw.push({
          startMins: s,
          endMins: e,
          kind: 'focus',
          label: b.title,
          completed: b.status === 'completed',
        });
      }
    }

    for (const ev of timelineEvents) {
      if (ev.allDay) continue;
      const sRaw = isoToLocalMins(ev.startIso);
      const eRaw = isoToLocalMins(ev.endIso);
      if (sRaw === null) continue;
      const fallbackEnd = eRaw !== null && eRaw > sRaw ? eRaw : sRaw + 60;
      const s = Math.max(DAY_START_MINS, sRaw);
      const e = Math.min(DAY_END_MINS, fallbackEnd);
      if (e > s) {
        raw.push({
          startMins: s,
          endMins: e,
          kind: 'event',
          label: ev.title,
        });
      }
    }

    // Merge intervals to detect open sunlit clearings >= 45 mins
    const sorted = [...raw].sort((a, b) => a.startMins - b.startMins);
    const merged: { s: number; e: number }[] = [];
    for (const item of sorted) {
      const last = merged[merged.length - 1];
      if (!last || item.startMins > last.e) {
        merged.push({ s: item.startMins, e: item.endMins });
      } else {
        last.e = Math.max(last.e, item.endMins);
      }
    }

    // Round search start up to next 15-min mark if within today's window; otherwise show full day clearings
    const roundedNow = Math.ceil(nowMins / 15) * 15;
    const windowStart =
      roundedNow >= DAY_START_MINS && roundedNow <= DAY_END_MINS - 60
        ? Math.max(8 * 60, roundedNow)
        : 8 * 60;
    const windowEnd = 21 * 60 + 30;

    const openSlots: ClearingSlot[] = [];
    let cursor = windowStart;

    for (const m of merged) {
      if (m.e <= cursor) continue;
      if (m.s > cursor) {
        const gapEnd = Math.min(m.s, windowEnd);
        const gap = gapEnd - cursor;
        if (gap >= 45) {
          openSlots.push({
            startMins: cursor,
            endMins: gapEnd,
            durationMins: gap,
            suggestedBlockMins: gap >= 90 ? 90 : gap >= 60 ? 60 : 45,
            startHHMM: minsToHHMM(cursor),
            endHHMM: minsToHHMM(gapEnd),
          });
        }
      }
      cursor = Math.max(cursor, m.e);
      if (cursor >= windowEnd) break;
    }

    if (cursor < windowEnd && windowEnd - cursor >= 45) {
      const gap = windowEnd - cursor;
      openSlots.push({
        startMins: cursor,
        endMins: windowEnd,
        durationMins: gap,
        suggestedBlockMins: gap >= 90 ? 90 : gap >= 60 ? 60 : 45,
        startHHMM: minsToHHMM(cursor),
        endHHMM: minsToHHMM(windowEnd),
      });
    }

    return { segments: raw, clearings: openSlots };
  }, [focusBlocks, timelineEvents, nowMins]);

  const sunPct = Math.max(0, Math.min(100, ((nowMins - DAY_START_MINS) / SPAN_MINS) * 100));
  const isEvening = nowMins >= 18 * 60;

  return (
    <div className="p-3.5 bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl space-y-3">
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 text-[#1E221F] font-medium">
          {isEvening ? (
            <Sunset className="w-3.5 h-3.5 text-[#A84B2F]" />
          ) : (
            <Sun className="w-3.5 h-3.5 text-[#C2851E]" />
          )}
          <span>Surya-Patha · Solar Clearing Finder</span>
        </div>
        <span className="tabular-nums-mono text-[11px] text-[#5E635C]">
          Now {minsToHHMM(nowMins)}
        </span>
      </div>

      {/* Interactive Horizon Timeline Bar (06:00 – 22:00) */}
      <div className="space-y-1.5">
        <div className="relative h-7 bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg overflow-hidden">
          {/* Subtle sunlight arc gradient */}
          <div
            className="absolute inset-0 opacity-45 pointer-events-none"
            style={{
              background:
                'linear-gradient(90deg, #EFEAE0 0%, #FFF8E8 35%, #FFFDF9 55%, #F6E9E4 85%, #EFEAE0 100%)',
            }}
          />

          {/* Clickable Open Clearings */}
          {clearings.map((slot) => {
            const left = ((slot.startMins - DAY_START_MINS) / SPAN_MINS) * 100;
            const width = ((slot.endMins - slot.startMins) / SPAN_MINS) * 100;
            return (
              <button
                key={`clear-${slot.startMins}`}
                type="button"
                onClick={() => onSelectClearing(slot.startHHMM, slot.suggestedBlockMins)}
                title={`Open clearing ${slot.startHHMM}–${slot.endHHMM} (${slot.durationMins}m free) · Click to schedule ${slot.suggestedBlockMins}m Focus Block`}
                style={{ left: `${left}%`, width: `${Math.max(width, 2.5)}%` }}
                className="absolute inset-y-1 bg-[#E5EFE9]/85 hover:bg-[#CFE4D7] border border-dashed border-[#2D4A3E]/40 rounded-sm transition-colors cursor-pointer"
              />
            );
          })}

          {/* Busy Calendar Events & Scheduled Focus Blocks */}
          {segments.map((seg, idx) => {
            const left = ((seg.startMins - DAY_START_MINS) / SPAN_MINS) * 100;
            const width = ((seg.endMins - seg.startMins) / SPAN_MINS) * 100;
            return (
              <div
                key={`${seg.kind}-${idx}-${seg.startMins}`}
                title={`${seg.kind === 'focus' ? 'Ekagrata' : 'Calendar'}: ${seg.label}`}
                style={{ left: `${left}%`, width: `${Math.max(width, 1.4)}%` }}
                className={`absolute inset-y-1 rounded-sm pointer-events-none ${
                  seg.kind === 'focus'
                    ? seg.completed
                      ? 'bg-[#2D4A3E]'
                      : 'bg-[#A84B2F]'
                    : 'bg-[#B9B0A0]/85'
                }`}
              />
            );
          })}

          {/* Live Solar Marker */}
          {nowMins >= DAY_START_MINS && nowMins <= DAY_END_MINS && (
            <div
              style={{ left: `${sunPct}%` }}
              className="absolute inset-y-0 -translate-x-1/2 flex flex-col items-center justify-center pointer-events-none"
            >
              <span className="w-0.5 h-full bg-[#C2851E]" />
              <span className="absolute w-2.5 h-2.5 rounded-full bg-[#C2851E] ring-2 ring-[#FFFDF9]" />
            </div>
          )}
        </div>

        <div className="flex items-center justify-between text-[10px] tabular-nums-mono text-[#5E635C]">
          <span>06:00 Dawn</span>
          <span>12:00 Meridian</span>
          <span>18:00 Sandhya</span>
          <span>22:00 Rest</span>
        </div>
      </div>

      {/* 1-Click Sunlit Clearing Pills */}
      {clearings.length > 0 && (
        <div className="space-y-1.5 pt-0.5">
          <p className="text-[11px] text-[#5E635C]">
            Click an open clearing to pre-fill an Ekagrata block:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {clearings.slice(0, 3).map((slot) => (
              <motion.button
                key={slot.startHHMM}
                type="button"
                whileTap={TACTILE_TAP}
                onClick={() => onSelectClearing(slot.startHHMM, slot.suggestedBlockMins)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] tabular-nums-mono font-medium text-[#223A30] bg-[#E5EFE9] hover:bg-[#D5E6DC] border border-[#2D4A3E]/25 rounded-md transition-colors"
              >
                <Plus className="w-3 h-3 text-[#2D4A3E]" />
                {slot.startHHMM} · {slot.suggestedBlockMins}m
              </motion.button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
