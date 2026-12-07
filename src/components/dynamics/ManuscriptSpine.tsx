import React, { useMemo, useState } from 'react';
import { BookOpenText } from 'lucide-react';

export interface ParsedHeading {
  id: string;
  level: 1 | 2 | 3;
  text: string;
  charIndex: number;
  ratio: number;
}

export function extractManuscriptTelemetry(content: string) {
  const headings: ParsedHeading[] = [];
  const totalLen = Math.max(1, content.length);
  const lines = content.split('\n');
  let offset = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = line.match(/^(#{1,3})\s+(.+)$/);
    if (match) {
      const level = match[1].length as 1 | 2 | 3;
      const text = match[2].replace(/[*_`~]/g, '').trim();
      if (text) {
        headings.push({
          id: `h-${i}-${offset}`,
          level,
          text,
          charIndex: offset,
          ratio: Math.min(0.96, Math.max(0.04, offset / totalLen)),
        });
      }
    }
    offset += line.length + 1;
  }

  const displayMathMatches = content.match(/\$\$[\s\S]*?\$\$/g) || [];
  const inlineMathMatches = content.match(/(?<!\$)\$(?!\$)[^\n$]+?\$(?!\$)/g) || [];
  const equationCount = displayMathMatches.length + inlineMathMatches.length;

  const words = content.trim() ? content.trim().split(/\s+/).length : 0;
  const readMins = words > 0 ? Math.max(1, Math.ceil(words / 210)) : 0;

  return { headings, equationCount, readMins };
}

interface ManuscriptSpineProps {
  content: string;
  onJumpToHeading: (heading: ParsedHeading, index: number) => void;
}

export function ManuscriptSpine({ content, onJumpToHeading }: ManuscriptSpineProps) {
  const [openToc, setOpenToc] = useState(false);
  const { headings, equationCount, readMins } = useMemo(
    () => extractManuscriptTelemetry(content),
    [content]
  );

  if (headings.length === 0 && equationCount === 0 && readMins <= 1) {
    return null;
  }

  return (
    <div
      onMouseEnter={() => setOpenToc(true)}
      onMouseLeave={() => setOpenToc(false)}
      className="hidden md:flex flex-col items-end justify-between py-2 select-none relative shrink-0 w-9"
      aria-label="Manuscript section spine"
    >
      {/* Subtle Top Read-Time & Math Pill */}
      <button
        type="button"
        onClick={() => setOpenToc((o) => !o)}
        title={`${readMins}m read${equationCount > 0 ? ` · ${equationCount} equations` : ''} · Hover or click for section outline`}
        className="p-1.5 rounded-lg text-[#5E635C] hover:text-[#2D4A3E] hover:bg-[#EFEAE0] transition-colors"
      >
        <BookOpenText className="w-3.5 h-3.5" />
      </button>

      {/* Proportional Vertical Ink Spine Ticks */}
      {headings.length > 0 && (
        <div className="flex-1 w-full flex flex-col justify-center gap-2 py-4 items-end">
          {headings.slice(0, 18).map((h, idx) => {
            const widthClass =
              h.level === 1 ? 'w-5 bg-[#2D4A3E]' : h.level === 2 ? 'w-3.5 bg-[#A84B2F]/80' : 'w-2.5 bg-[#8D867A]';
            return (
              <button
                key={h.id}
                type="button"
                onClick={() => onJumpToHeading(h, idx)}
                title={h.text}
                className="py-1 px-1 flex items-center justify-end group"
              >
                <span
                  className={`h-[2px] rounded-full transition-transform group-hover:scale-x-125 ${widthClass}`}
                />
              </button>
            );
          })}
        </div>
      )}

      {/* Floating Manuscript Table of Contents Popover */}
      {openToc && (
        <div className="absolute right-9 top-0 z-20 w-60 bg-[#FFFDF9] border border-[#E2DBD0] rounded-xl p-3.5 shadow-[0_10px_28px_rgba(30,34,31,0.09)] space-y-2.5">
          <div className="flex items-center justify-between text-[11px] text-[#5E635C] pb-1.5 border-b border-[#EFEAE0] tabular-nums-mono">
            <span>{readMins} min read</span>
            {equationCount > 0 && <span className="text-[#2D4A3E]">{equationCount} LaTeX eq</span>}
          </div>

          {headings.length > 0 ? (
            <div className="space-y-1 max-h-60 overflow-y-auto">
              {headings.map((h, idx) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => {
                    onJumpToHeading(h, idx);
                    setOpenToc(false);
                  }}
                  style={{ paddingLeft: `${(h.level - 1) * 10}px` }}
                  className="w-full text-left py-1 text-xs text-[#1E221F] hover:text-[#2D4A3E] truncate block transition-colors"
                >
                  {h.text}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-[#5E635C]">
              Add Markdown headings (#, ##, ###) to populate quick section ticks along this margin.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
