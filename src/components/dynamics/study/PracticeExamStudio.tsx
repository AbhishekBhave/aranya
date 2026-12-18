import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  CheckCircle2,
  Clock,
  Eye,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Trophy,
  XCircle,
} from 'lucide-react';
import {
  extractInstantSelfTestQuestions,
  type PracticeQuestionItem,
  type StudyNoteSource,
} from '../../../lib/activeRecallEngine';
import {
  evaluateStudyAttempt,
  generateStudySessionMaterial,
  type ExamShortAnswerGradeDto,
} from '../../../lib/api';
import type { StudyAttemptSummary } from '../../../types/aranya';
import { TACTILE_TAP } from '../../MotionPrimitives';
import { RichMarkdown } from '../../RichMarkdown';

function computeExamScore(
  questions: PracticeQuestionItem[],
  mcqAnswers: Record<string, number>,
  aiWrittenGrades: Record<string, ExamShortAnswerGradeDto>,
  selfGrades: Record<string, 'missed' | 'partial' | 'solid'>,
  writtenAnswers: Record<string, string>
) {
  if (questions.length === 0) return { pct: 0, earned: 0, total: 0 };
  let totalPts = 0;
  let earnedPts = 0;
  for (const q of questions) {
    totalPts += 100;
    if (q.kind === 'mcq') {
      if (mcqAnswers[q.id] !== undefined && mcqAnswers[q.id] === q.correctOptionIndex) {
        earnedPts += 100;
      }
    } else if (aiWrittenGrades[q.id]) {
      earnedPts += Math.max(0, Math.min(100, aiWrittenGrades[q.id].scorePct));
    } else if (selfGrades[q.id] === 'solid') {
      earnedPts += 100;
    } else if (selfGrades[q.id] === 'partial') {
      earnedPts += 55;
    } else if ((writtenAnswers[q.id] || '').trim().length >= 25) {
      earnedPts += 60;
    }
  }
  return {
    pct: Math.round(earnedPts / Math.max(1, totalPts / 100) / questions.length),
    earned: Math.round(earnedPts / 100),
    total: questions.length,
  };
}

interface PracticeExamStudioProps {
  sources: StudyNoteSource[];
  onRecordAttempt?: (attempt: Omit<StudyAttemptSummary, 'id' | 'completedAtIso'>) => Promise<void>;
}

export function PracticeExamStudio({ sources, onRecordAttempt }: PracticeExamStudioProps) {
  const starterQuestions = useMemo(
    () => extractInstantSelfTestQuestions(sources),
    [sources]
  );

  const [examMode, setExamMode] = useState<'self-test' | 'timed-exam'>('self-test');
  const [questions, setQuestions] = useState<PracticeQuestionItem[]>(starterQuestions);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);

  // User answers: MCQ option index or written text
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, number>>({});
  const [writtenAnswers, setWrittenAnswers] = useState<Record<string, string>>({});
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [selfGrades, setSelfGrades] = useState<Record<string, 'missed' | 'partial' | 'solid'>>({});

  // Timed Exam state
  const [durationMins, setDurationMins] = useState<number>(12);
  const [examPhase, setExamPhase] = useState<'ready' | 'running' | 'submitted'>('ready');
  const [secondsLeft, setSecondsLeft] = useState(12 * 60);
  const [gradingExam, setGradingExam] = useState(false);
  const [aiWrittenGrades, setAiWrittenGrades] = useState<Record<string, ExamShortAnswerGradeDto>>({});
  const examStartRef = useRef<number>(Date.now());

  // Refresh local starter questions if sources change and no AI exam generated yet
  useEffect(() => {
    setQuestions(starterQuestions);
    setMcqAnswers({});
    setWrittenAnswers({});
    setRevealedIds({});
    setSelfGrades({});
    setExamPhase('ready');
    setAiWrittenGrades({});
  }, [starterQuestions]);

  // Countdown timer for Timed Mock Exam
  useEffect(() => {
    if (examMode !== 'timed-exam' || examPhase !== 'running') return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          void handleSubmitTimedExam();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [examMode, examPhase]);

  const handleGenerateAiQuestions = async (autoStartTimed = false) => {
    if (generating) return;
    setGenerating(true);
    setGenError(null);
    try {
      const res = await generateStudySessionMaterial({
        mode: 'exam',
        sources: sources.map((s) => ({ title: s.title, content: s.content })),
        count: 7,
      });
      if (res.questions && res.questions.length > 0) {
        const mapped: PracticeQuestionItem[] = res.questions.map((q, idx) => ({
          id: `ai-q-${idx}-${Date.now()}`,
          kind: q.kind === 'mcq' && Array.isArray(q.options) && q.options.length >= 2 ? 'mcq' : 'short-answer',
          topic: q.topic || 'Core Concept',
          prompt: q.prompt,
          options: q.options,
          correctOptionIndex: q.correctOptionIndex,
          modelAnswer: q.modelAnswer,
          sourceRef: q.sourceRef || sources[0]?.title || 'Notes',
        }));
        setQuestions(mapped);
        setMcqAnswers({});
        setWrittenAnswers({});
        setRevealedIds({});
        setSelfGrades({});
        setAiWrittenGrades({});
        if (autoStartTimed) {
          setSecondsLeft(durationMins * 60);
          examStartRef.current = Date.now();
          setExamPhase('running');
        }
      }
    } catch (err) {
      setGenError(
        err instanceof Error ? err.message : 'Could not synthesize Gemini practice paper.'
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleSubmitTimedExam = async () => {
    setExamPhase('submitted');
    const shortAnswerItems = questions
      .filter((q) => q.kind === 'short-answer' && (writtenAnswers[q.id] || '').trim().length > 0)
      .map((q) => ({
        id: q.id,
        question: q.prompt,
        modelAnswer: q.modelAnswer,
        userAnswer: writtenAnswers[q.id] || '',
      }));

    let resolvedGrades: Record<string, ExamShortAnswerGradeDto> = {};
    if (shortAnswerItems.length > 0) {
      setGradingExam(true);
      try {
        const res = await evaluateStudyAttempt<{ grades?: ExamShortAnswerGradeDto[] }>({
          mode: 'exam-grade',
          sources: sources.map((s) => ({ title: s.title, content: s.content })),
          payload: { submissions: shortAnswerItems },
        });
        for (const g of res.grades || []) {
          resolvedGrades[g.id] = g;
        }
        setAiWrittenGrades(resolvedGrades);
      } catch {
        // Fallback: user can still self-compare against modelAnswer
      } finally {
        setGradingExam(false);
      }
    }

    const summary = computeExamScore(
      questions,
      mcqAnswers,
      resolvedGrades,
      selfGrades,
      writtenAnswers
    );
    const elapsedMins = Math.max(1, Math.round((Date.now() - examStartRef.current) / 60000));
    void onRecordAttempt?.({
      method: 'practice-exam',
      scorePct: Math.max(0, Math.min(100, summary.pct)),
      durationMins: elapsedMins,
    });
  };

  // Compute overall Timed Exam score
  const examScoreSummary = useMemo(
    () => computeExamScore(questions, mcqAnswers, aiWrittenGrades, selfGrades, writtenAnswers),
    [questions, mcqAnswers, aiWrittenGrades, selfGrades, writtenAnswers]
  );

  return (
    <div className="space-y-6">
      {/* Header Controls */}
      <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex p-1 bg-[#EFEAE0] rounded-xl gap-1">
              <button
                type="button"
                onClick={() => {
                  setExamMode('self-test');
                  setExamPhase('ready');
                }}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                  examMode === 'self-test'
                    ? 'bg-[#FFFDF9] text-[#1E221F] shadow-2xs'
                    : 'text-[#5E635C] hover:text-[#1E221F]'
                }`}
              >
                Self-Testing from Notes
              </button>
              <button
                type="button"
                onClick={() => setExamMode('timed-exam')}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                  examMode === 'timed-exam'
                    ? 'bg-[#FFFDF9] text-[#1E221F] shadow-2xs'
                    : 'text-[#5E635C] hover:text-[#1E221F]'
                }`}
              >
                Timed Mock Exam
              </button>
            </div>

            <span className="text-[#5E635C]">
              {examMode === 'self-test'
                ? 'Answer questions from scratch before unfolding your notes'
                : 'Simulate exam conditions under a strict clock with zero peeking'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {examMode === 'timed-exam' && examPhase === 'ready' && (
            <div className="flex items-center gap-1.5">
              {[5, 12, 25].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setDurationMins(m);
                    setSecondsLeft(m * 60);
                  }}
                  className={`px-2.5 py-1.5 text-xs tabular-nums-mono rounded-lg border ${
                    durationMins === m
                      ? 'bg-[#2D4A3E] text-[#FFFDF9] border-[#2D4A3E]'
                      : 'bg-[#F7F4EC] text-[#5E635C] border-[#E2DBD0]'
                  }`}
                >
                  {m}m
                </button>
              ))}
              <motion.button
                type="button"
                whileTap={TACTILE_TAP}
                onClick={() => {
                  setSecondsLeft(durationMins * 60);
                  examStartRef.current = Date.now();
                  setExamPhase('running');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#FFFDF9] bg-[#A84B2F] hover:bg-[#8E3E26] rounded-xl"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Start Exam Clock
              </motion.button>
            </div>
          )}

          {examMode === 'timed-exam' && examPhase === 'running' && (
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#F6E9E4] text-[#A84B2F] font-semibold tabular-nums-mono text-sm">
                <Clock className="w-4 h-4" />
                {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
              </span>
              <motion.button
                type="button"
                whileTap={TACTILE_TAP}
                onClick={() => void handleSubmitTimedExam()}
                className="px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-xl"
              >
                Submit Exam Paper
              </motion.button>
            </div>
          )}

          <motion.button
            type="button"
            whileTap={TACTILE_TAP}
            disabled={generating || (examMode === 'timed-exam' && examPhase === 'running')}
            onClick={() => void handleGenerateAiQuestions(examMode === 'timed-exam')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#2D4A3E] bg-[#E5EFE9] hover:bg-[#D5E6DC] rounded-xl disabled:opacity-50"
          >
            {generating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            {generating ? 'Synthesizing Exam…' : 'Generate Gemini Mock Paper (MCQ + Written)'}
          </motion.button>
        </div>
      </div>

      {genError && (
        <div className="px-4 py-2.5 text-xs text-[#B03A3A] bg-[#F6E9E4] border border-[#E2DBD0] rounded-xl">
          {genError}
        </div>
      )}

      {/* Timed Exam Score Report Banner */}
      {examMode === 'timed-exam' && examPhase === 'submitted' && (
        <div className="bg-[#FFFDF9] border-2 border-[#2D4A3E]/35 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#E5EFE9] text-[#2D4A3E] flex flex-col items-center justify-center">
              <Trophy className="w-4 h-4 text-[#A84B2F]" />
              <span className="text-sm font-bold tabular-nums-mono">{examScoreSummary.pct}%</span>
            </div>
            <div>
              <h3 className="font-editorial text-xl font-medium text-[#1E221F]">
                Mock Paper Graded
              </h3>
              <p className="text-xs text-[#5E635C]">
                {gradingExam
                  ? 'Gemini is grading your written solutions against your lecture notes…'
                  : 'Review every question below against your source notes to lock in missed details.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setMcqAnswers({});
              setWrittenAnswers({});
              setAiWrittenGrades({});
              setSecondsLeft(durationMins * 60);
              setExamPhase('ready');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1E221F] bg-[#EFEAE0] hover:bg-[#E2DBD0] rounded-xl"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Retake / New Paper
          </button>
        </div>
      )}

      {/* Timed Exam Ready Gate */}
      {examMode === 'timed-exam' && examPhase === 'ready' ? (
        <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-10 text-center space-y-4 max-w-2xl mx-auto">
          <Clock className="w-7 h-7 text-[#A84B2F] mx-auto" />
          <h3 className="font-editorial text-2xl font-medium text-[#1E221F]">
            Ready for Timed Retrieval Practice ({questions.length} Questions)
          </h3>
          <p className="text-sm text-[#5E635C] leading-relaxed">
            Once you start the clock, solutions stay locked until you submit your paper—training real exam retrieval speed without safety-net peeking.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <motion.button
              type="button"
              whileTap={TACTILE_TAP}
              onClick={() => {
                setSecondsLeft(durationMins * 60);
                examStartRef.current = Date.now();
                setExamPhase('running');
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-xl"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Begin {durationMins}-Minute Paper Now
            </motion.button>
            <motion.button
              type="button"
              whileTap={TACTILE_TAP}
              disabled={generating}
              onClick={() => void handleGenerateAiQuestions(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-[#A84B2F] bg-[#F6E9E4] hover:bg-[#EDD9CF] rounded-xl disabled:opacity-50"
            >
              {generating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              Generate Fresh Gemini Mock Exam &amp; Start
            </motion.button>
          </div>
        </div>
      ) : (
        /* Question Paper List */
        <div className="space-y-4 max-w-4xl mx-auto">
          {questions.map((q, idx) => {
            const isLockedTimed = examMode === 'timed-exam' && examPhase === 'running';
            const showAnswer =
              examMode === 'timed-exam'
                ? examPhase === 'submitted'
                : Boolean(revealedIds[q.id]);
            const writtenGrade = aiWrittenGrades[q.id];

            return (
              <article
                key={q.id}
                className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-6 space-y-4 shadow-[0_2px_10px_rgba(30,34,31,0.02)]"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-[#EFEAE0] font-mono font-semibold text-[#1E221F]">
                      Q{idx + 1}
                    </span>
                    <span className="font-medium text-[#2D4A3E]">{q.topic}</span>
                    <span className="text-[#5E635C]">· {q.sourceRef}</span>
                  </span>
                  <span className="text-[11px] uppercase tracking-wider text-[#5E635C] font-medium">
                    {q.kind === 'mcq' ? 'Multiple Choice' : 'Written Retrieval'}
                  </span>
                </div>

                <div className="text-base font-medium text-[#1E221F]">
                  <RichMarkdown compact>{q.prompt}</RichMarkdown>
                </div>

                {q.kind === 'mcq' && Array.isArray(q.options) ? (
                  <div className="grid grid-cols-1 gap-2">
                    {q.options.map((opt, optIdx) => {
                      const chosen = mcqAnswers[q.id] === optIdx;
                      const isCorrect = q.correctOptionIndex === optIdx;
                      let style =
                        'bg-[#F7F4EC] border-[#E2DBD0] hover:border-[#2D4A3E] text-[#1E221F]';
                      if (showAnswer) {
                        if (isCorrect) {
                          style = 'bg-[#E5EFE9] border-[#2E6F40] text-[#1E221F] font-medium';
                        } else if (chosen && !isCorrect) {
                          style = 'bg-[#F6E9E4] border-[#B03A3A] text-[#B03A3A]';
                        }
                      } else if (chosen) {
                        style = 'bg-[#E5EFE9] border-[#2D4A3E] text-[#1E221F] font-medium';
                      }

                      return (
                        <button
                          key={optIdx}
                          type="button"
                          disabled={examMode === 'timed-exam' && examPhase === 'submitted'}
                          onClick={() => {
                            setMcqAnswers((prev) => ({ ...prev, [q.id]: optIdx }));
                            if (examMode === 'self-test') {
                              setRevealedIds((prev) => ({ ...prev, [q.id]: true }));
                            }
                          }}
                          className={`text-left px-4 py-3 rounded-xl border text-sm flex items-start justify-between gap-3 transition-colors ${style}`}
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <span className="font-mono text-xs text-[#5E635C] mt-0.5">
                              {String.fromCharCode(65 + optIdx)}.
                            </span>
                            <RichMarkdown compact>{opt}</RichMarkdown>
                          </div>
                          {showAnswer && isCorrect && (
                            <CheckCircle2 className="w-4 h-4 text-[#2E6F40] shrink-0 mt-0.5" />
                          )}
                          {showAnswer && chosen && !isCorrect && (
                            <XCircle className="w-4 h-4 text-[#B03A3A] shrink-0 mt-0.5" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <textarea
                    rows={3}
                    disabled={examMode === 'timed-exam' && examPhase === 'submitted'}
                    value={writtenAnswers[q.id] || ''}
                    onChange={(e) =>
                      setWrittenAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                    }
                    placeholder="Write your solution from memory before checking..."
                    className="w-full p-3.5 bg-[#FAF8F2] border border-[#E2DBD0] rounded-xl text-sm text-[#1E221F] focus:outline-none focus:border-[#2D4A3E]"
                  />
                )}

                {/* Self-Test Answer Unfold Trigger */}
                {!isLockedTimed && !showAnswer && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setRevealedIds((prev) => ({ ...prev, [q.id]: true }))}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#2D4A3E] bg-[#E5EFE9] hover:bg-[#D5E6DC] rounded-lg"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Check Against Notes
                    </button>
                  </div>
                )}

                {/* Grounded Solution & Rubric */}
                {showAnswer && (
                  <div className="p-4 bg-[#FAF6EE] border border-[#DFD7C8] rounded-xl space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#2D4A3E]">
                        Grounded Notes Solution
                      </p>
                      {writtenGrade && (
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold tabular-nums-mono bg-[#E5EFE9] text-[#223A30]">
                          Gemini Rubric: {writtenGrade.scorePct}%
                        </span>
                      )}
                    </div>

                    {writtenGrade && (
                      <p className="text-xs text-[#A84B2F] font-medium">
                        Feedback: {writtenGrade.feedback}
                      </p>
                    )}

                    <div className="text-sm text-[#1E221F]">
                      <RichMarkdown compact>{q.modelAnswer}</RichMarkdown>
                    </div>

                    {examMode === 'self-test' && q.kind === 'short-answer' && (
                      <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-[#E5DEC9] text-xs">
                        <span className="text-[#5E635C] mr-1">How did you do?</span>
                        {(
                          [
                            { id: 'missed', label: 'Missed', cls: 'text-[#B03A3A] border-[#B03A3A]/30' },
                            { id: 'partial', label: 'Partial', cls: 'text-[#C2851E] border-[#C2851E]/35' },
                            { id: 'solid', label: 'Mastered', cls: 'text-[#2E6F40] border-[#2E6F40]/35' },
                          ] as const
                        ).map((g) => (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() =>
                              setSelfGrades((prev) => ({ ...prev, [q.id]: g.id }))
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border bg-[#FFFDF9] font-medium ${
                              selfGrades[q.id] === g.id ? 'ring-2 ring-[#2D4A3E]/30 ' : ''
                            }${g.cls}`}
                          >
                            {selfGrades[q.id] === g.id && <Check className="w-3 h-3" />}
                            {g.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
