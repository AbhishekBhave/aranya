import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  EyeOff,
  FilePlus2,
  Loader2,
  Lock,
  PenLine,
  RotateCcw,
  Sparkles,
  Unlock,
} from 'lucide-react';
import {
  computeInstantBlurtAudit,
  splitNotesIntoStudySections,
  type StudyNoteSource,
} from '../../../lib/activeRecallEngine';
import { evaluateStudyAttempt, type BlurtEvaluationDto } from '../../../lib/api';
import type { StudyAttemptSummary } from '../../../types/aranya';
import { TACTILE_TAP } from '../../MotionPrimitives';
import { RichMarkdown } from '../../RichMarkdown';

interface BlurtingStudioProps {
  sources: StudyNoteSource[];
  onSaveAsNote?: (title: string, content: string) => Promise<void>;
  onRecordAttempt?: (attempt: Omit<StudyAttemptSummary, 'id' | 'completedAtIso'>) => Promise<void>;
}

export function BlurtingStudio({ sources, onSaveAsNote, onRecordAttempt }: BlurtingStudioProps) {
  const sections = useMemo(() => splitNotesIntoStudySections(sources), [sources]);
  const [selectedSectionId, setSelectedSectionId] = useState<string>('ALL');
  const [phase, setPhase] = useState<'peek' | 'blurt' | 'audit'>('blurt');
  const [peekSecondsLeft, setPeekSecondsLeft] = useState(90);
  const [blurtText, setBlurtText] = useState('');
  const [aiAudit, setAiAudit] = useState<BlurtEvaluationDto | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const [localScoreLogged, setLocalScoreLogged] = useState(false);
  const startedAtRef = useRef<number>(Date.now());

  const targetMaterial = useMemo(() => {
    if (selectedSectionId === 'ALL' || sections.length === 0) {
      return {
        label:
          sources.length === 1
            ? sources[0].title
            : `All ${sources.length} Selected Notes`,
        content: sources.map((s) => `# ${s.title}\n\n${s.content}`).join('\n\n---\n\n'),
      };
    }
    const found = sections.find((s) => s.id === selectedSectionId) || sections[0];
    return {
      label: `${found.heading} (${found.noteTitle})`,
      content: `## ${found.heading}\n\n${found.content}`,
    };
  }, [selectedSectionId, sections, sources]);

  // Countdown timer when in 90-second Study Peek phase
  useEffect(() => {
    if (phase !== 'peek') return;
    const timer = window.setInterval(() => {
      setPeekSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          setPhase('blurt');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  const localAudit = useMemo(
    () => computeInstantBlurtAudit(targetMaterial.content, blurtText),
    [targetMaterial.content, blurtText]
  );

  const handleRunAiCritique = async () => {
    if (!blurtText.trim() || aiBusy) return;
    setAiBusy(true);
    setAiError(null);
    try {
      const res = await evaluateStudyAttempt<BlurtEvaluationDto>({
        mode: 'blurt',
        sources: [{ title: targetMaterial.label, content: targetMaterial.content }],
        payload: {
          sectionTitle: targetMaterial.label,
          blurtText,
        },
      });
      setAiAudit(res);
      const durationMins = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 60000));
      void onRecordAttempt?.({
        method: 'blurting',
        scorePct: Math.max(0, Math.min(100, Math.round(res.scorePct))),
        durationMins,
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Could not run Gemini gap critique.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleStampRedPenGaps = () => {
    const missedList =
      aiAudit && aiAudit.missedConcepts.length > 0
        ? aiAudit.missedConcepts.map((m) => `- [ ] **${m.concept}**: ${m.detail}`)
        : localAudit.missedConcepts.map(
            (c) => `- [ ] **${c}**: *(Fill in from source notes on the right)*`
          );
    if (missedList.length === 0) return;
    const addition = `\n\n### Kumkum Red-Pen Additions (Missed on First Pass)\n${missedList.join('\n')}\n`;
    setBlurtText((prev) => `${prev.trimEnd()}${addition}`);
  };

  return (
    <div className="space-y-6">
      {/* Top Blurting Protocol Header */}
      <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2.5 py-0.5 rounded-full bg-[#E5EFE9] text-[#2D4A3E] font-semibold">
              Method · Blurting
            </span>
            <span className="text-[#5E635C]">
              Close your notes, dump everything you remember onto a blank sheet, then audit missed gaps in red ink
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <label htmlFor="blurt-section-select" className="text-xs font-medium text-[#5E635C]">
              Target Segment:
            </label>
            <select
              id="blurt-section-select"
              value={selectedSectionId}
              onChange={(e) => {
                setSelectedSectionId(e.target.value);
                setAiAudit(null);
              }}
              className="px-3 py-1.5 text-xs font-medium text-[#1E221F] bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg max-w-md focus:outline-none focus:border-[#2D4A3E]"
            >
              <option value="ALL">
                Entire Scope ({sources.length} {sources.length === 1 ? 'note' : 'notes'})
              </option>
              {sections.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  {sec.heading} ({sec.wordCount}w · {sec.noteTitle})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 3-Phase Step Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setPeekSecondsLeft(90);
              setPhase('peek');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border transition-colors ${
              phase === 'peek'
                ? 'bg-[#2D4A3E] text-[#FFFDF9] border-[#2D4A3E]'
                : 'bg-[#F7F4EC] text-[#5E635C] border-[#E2DBD0] hover:text-[#1E221F]'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            1. 90s Peek
          </button>

          <button
            type="button"
            onClick={() => setPhase('blurt')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl border transition-colors ${
              phase === 'blurt'
                ? 'bg-[#2D4A3E] text-[#FFFDF9] border-[#2D4A3E]'
                : 'bg-[#F7F4EC] text-[#5E635C] border-[#E2DBD0] hover:text-[#1E221F]'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            2. Blank-Sheet Blurt
          </button>

          <button
            type="button"
            disabled={!blurtText.trim()}
            onClick={() => setPhase('audit')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl border transition-colors disabled:opacity-45 ${
              phase === 'audit'
                ? 'bg-[#A84B2F] text-[#FFFDF9] border-[#A84B2F]'
                : 'bg-[#F7F4EC] text-[#A84B2F] border-[#A84B2F]/35 hover:bg-[#F6E9E4]'
            }`}
          >
            <Unlock className="w-3.5 h-3.5" />
            3. Reveal &amp; Spot Gaps
          </button>
        </div>
      </div>

      {/* PHASE 1: TIMED 90-SECOND SOURCE SCAN */}
      {phase === 'peek' && (
        <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-6 md:p-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EFEAE0]">
            <div>
              <p className="text-xs font-semibold text-[#A84B2F] uppercase tracking-wider">
                Step 1 · Timed Source Scan
              </p>
              <h3 className="font-editorial text-2xl font-medium text-[#1E221F]">
                Read actively — notes will lock automatically when the timer ends
              </h3>
            </div>
            <div className="flex items-center gap-3">
              <span className="px-3.5 py-1.5 rounded-xl bg-[#F6E9E4] text-[#A84B2F] font-semibold tabular-nums-mono text-base">
                {Math.floor(peekSecondsLeft / 60)}:
                {String(peekSecondsLeft % 60).padStart(2, '0')}
              </span>
              <motion.button
                type="button"
                whileTap={TACTILE_TAP}
                onClick={() => setPhase('blurt')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-xl"
              >
                <EyeOff className="w-3.5 h-3.5" />
                Lock Notes &amp; Blurt Now
              </motion.button>
            </div>
          </div>

          <div className="max-h-[58vh] overflow-y-auto pr-2 max-w-3xl">
            <RichMarkdown className="text-sm text-[#1E221F]">{targetMaterial.content}</RichMarkdown>
          </div>
        </div>
      )}

      {/* PHASE 2: FULL-SCREEN LOCKED BLANK WHITEBOARD */}
      {phase === 'blurt' && (
        <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-6 md:p-8 space-y-4 shadow-[0_8px_32px_rgba(30,34,31,0.04)]">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EFEAE0]">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FAF6EE] border border-[#DFD7C8] text-xs font-medium text-[#A84B2F]">
                <Lock className="w-3.5 h-3.5" />
                Notes Locked
              </span>
              <h3 className="font-editorial text-xl font-medium text-[#1E221F]">
                {targetMaterial.label}
              </h3>
            </div>

            <div className="flex items-center gap-3 text-xs text-[#5E635C]">
              <span className="tabular-nums-mono">{localAudit.blurtWordCount} words dumped</span>
              <motion.button
                type="button"
                whileTap={TACTILE_TAP}
                disabled={!blurtText.trim()}
                onClick={() => setPhase('audit')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-xl disabled:opacity-45"
              >
                <Unlock className="w-3.5 h-3.5" />
                Reveal Source &amp; Spot Gaps
              </motion.button>
            </div>
          </div>

          <textarea
            autoFocus
            value={blurtText}
            onChange={(e) => setBlurtText(e.target.value)}
            placeholder="Write down EVERYTHING you remember about this topic without peeking — definitions, code invariants, method complexities, equations, edge cases, and examples..."
            className="w-full min-h-[52vh] p-4 bg-[#FAF8F2] border border-[#E2DBD0] rounded-xl text-[15px] leading-relaxed text-[#1E221F] focus:outline-none focus:border-[#2D4A3E] resize-y"
          />
        </div>
      )}

      {/* PHASE 3: SIDE-BY-SIDE RED-PEN GAP AUDIT */}
      {phase === 'audit' && (
        <div className="space-y-5">
          {/* Gap Summary Banner */}
          <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="px-4 py-2.5 rounded-xl bg-[#F7F4EC] border border-[#E2DBD0] text-center">
                  <p className="text-[11px] text-[#5E635C]">Anchor Recall</p>
                  <p className="text-2xl font-semibold tabular-nums-mono text-[#2D4A3E]">
                    {aiAudit ? `${aiAudit.scorePct}%` : `${localAudit.coveragePct}%`}
                  </p>
                </div>
                <div className="space-y-0.5">
                  <h3 className="font-editorial text-xl font-medium text-[#1E221F]">
                    Red-Pen Gap Comparison
                  </h3>
                  <p className="text-xs text-[#5E635C]">
                    Recalled{' '}
                    <strong className="text-[#2E6F40]">{localAudit.recalledConcepts.length}</strong>{' '}
                    key anchors · Missed{' '}
                    <strong className="text-[#A84B2F]">{localAudit.missedConcepts.length}</strong>{' '}
                    anchors from source notes
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <motion.button
                  type="button"
                  whileTap={TACTILE_TAP}
                  disabled={aiBusy}
                  onClick={() => void handleRunAiCritique()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#2D4A3E] bg-[#E5EFE9] hover:bg-[#D5E6DC] rounded-xl disabled:opacity-55"
                >
                  {aiBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {aiBusy ? 'Auditing with Gemini…' : 'Deep Gemini Gap Critique'}
                </motion.button>

                {(localAudit.missedConcepts.length > 0 ||
                  (aiAudit?.missedConcepts.length ?? 0) > 0) && (
                  <motion.button
                    type="button"
                    whileTap={TACTILE_TAP}
                    onClick={handleStampRedPenGaps}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#A84B2F] bg-[#F6E9E4] hover:bg-[#EEDAD1] border border-[#A84B2F]/30 rounded-xl"
                  >
                    <PenLine className="w-3.5 h-3.5" />
                    + Add Missed Gaps in Red Ink
                  </motion.button>
                )}

                {onRecordAttempt && !aiAudit && !localScoreLogged && (
                  <button
                    type="button"
                    onClick={() => {
                      setLocalScoreLogged(true);
                      const durationMins = Math.max(
                        1,
                        Math.round((Date.now() - startedAtRef.current) / 60000)
                      );
                      void onRecordAttempt({
                        method: 'blurting',
                        scorePct: Math.max(0, Math.min(100, Math.round(localAudit.coveragePct))),
                        durationMins,
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#2D4A3E] bg-[#FFFDF9] border border-[#E2DBD0] hover:border-[#2D4A3E] rounded-xl"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Log {localAudit.coveragePct}%
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setPhase('blurt');
                    setLocalScoreLogged(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1E221F] bg-[#EFEAE0] hover:bg-[#E2DBD0] rounded-xl"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Lock &amp; Continue Blurting
                </button>
              </div>
            </div>

            {aiError && <p className="text-xs text-[#B03A3A]">{aiError}</p>}

            {/* Recalled vs Missed Concept Pills */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#EFEAE0]">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#2E6F40] flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Recalled Anchors ({localAudit.recalledConcepts.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {localAudit.recalledConcepts.length > 0 ? (
                    localAudit.recalledConcepts.map((c) => (
                      <span
                        key={c}
                        className="px-2 py-0.5 text-[11px] font-mono bg-[#E5EFE9] text-[#223A30] rounded-md"
                      >
                        {c}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-[#5E635C]">No exact anchor terms matched yet.</span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#A84B2F] flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Missed Anchors — Re-Study Only These ({localAudit.missedConcepts.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {localAudit.missedConcepts.length > 0 ? (
                    localAudit.missedConcepts.map((c) => (
                      <span
                        key={c}
                        className="px-2 py-0.5 text-[11px] font-mono bg-[#F6E9E4] text-[#A84B2F] border border-[#A84B2F]/25 rounded-md"
                      >
                        {c}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-[#2E6F40]">
                      Every extracted key anchor was mentioned in your blurt!
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Deep Gemini Critique Card */}
            {aiAudit && (
              <div className="p-4 bg-[#FAF6EE] border border-[#DFD7C8] rounded-xl space-y-3 text-xs">
                <p className="font-semibold text-[#1E221F] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#A84B2F]" />
                  Gemini Semantic Blurt Audit
                </p>
                {aiAudit.missedConcepts.length > 0 && (
                  <div className="space-y-1">
                    <p className="font-medium text-[#A84B2F]">Omitted Details &amp; Invariants:</p>
                    <ul className="list-disc pl-5 space-y-1 text-[#1E221F]">
                      {aiAudit.missedConcepts.map((m, idx) => (
                        <li key={idx}>
                          <strong>{m.concept}:</strong> {m.detail}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {aiAudit.misconceptions.length > 0 && (
                  <div className="space-y-1">
                    <p className="font-medium text-[#B03A3A]">Misconceptions to Correct:</p>
                    <ul className="list-disc pl-5 space-y-1 text-[#1E221F]">
                      {aiAudit.misconceptions.map((mc, idx) => (
                        <li key={idx}>{mc}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 50 / 50 Split Comparison: Editable Blurt Sheet vs Source Notes */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
            <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-5 flex flex-col gap-3">
              <div className="flex items-center justify-between pb-2 border-b border-[#EFEAE0]">
                <span className="text-xs font-semibold text-[#1E221F]">
                  Your Blurt + Red-Pen Revisions (Editable)
                </span>
                {onSaveAsNote && (
                  <button
                    type="button"
                    disabled={savingNote}
                    onClick={async () => {
                      setSavingNote(true);
                      try {
                        await onSaveAsNote(`Blurt · ${targetMaterial.label}`, blurtText);
                      } finally {
                        setSavingNote(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#2D4A3E] hover:underline"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                    {savingNote ? 'Saving…' : 'Save Revision as Note'}
                  </button>
                )}
              </div>
              <textarea
                value={blurtText}
                onChange={(e) => setBlurtText(e.target.value)}
                className="flex-1 min-h-[46vh] p-3 bg-[#FAF8F2] border border-[#E2DBD0] rounded-xl text-sm leading-relaxed text-[#1E221F] focus:outline-none focus:border-[#A84B2F]"
              />
            </div>

            <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-5 flex flex-col gap-3 max-h-[56vh] overflow-y-auto">
              <div className="pb-2 border-b border-[#EFEAE0]">
                <span className="text-xs font-semibold text-[#2D4A3E]">
                  Original Source Notes · {targetMaterial.label}
                </span>
              </div>
              <RichMarkdown className="text-sm text-[#1E221F]">
                {targetMaterial.content}
              </RichMarkdown>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
