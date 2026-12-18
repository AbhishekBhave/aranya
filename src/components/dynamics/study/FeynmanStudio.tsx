import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  MessageCircleQuestion,
  Mic,
  MicOff,
  Sparkles,
} from 'lucide-react';
import {
  splitNotesIntoStudySections,
  type StudyNoteSource,
} from '../../../lib/activeRecallEngine';
import { evaluateStudyAttempt, type FeynmanEvaluationDto } from '../../../lib/api';
import type { StudyAttemptSummary } from '../../../types/aranya';
import { TACTILE_TAP } from '../../MotionPrimitives';
import { RichMarkdown } from '../../RichMarkdown';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstanceLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as Record<string, unknown>;
  const ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
  return typeof ctor === 'function' ? (ctor as SpeechRecognitionCtor) : null;
}

interface FeynmanStudioProps {
  sources: StudyNoteSource[];
  onRecordAttempt?: (attempt: Omit<StudyAttemptSummary, 'id' | 'completedAtIso'>) => Promise<void>;
}

export function FeynmanStudio({ sources, onRecordAttempt }: FeynmanStudioProps) {
  const sections = useMemo(() => splitNotesIntoStudySections(sources), [sources]);
  const [selectedTopic, setSelectedTopic] = useState<string>(
    sections[0]?.heading || sources[0]?.title || 'Core Concept'
  );
  const [customTopic, setCustomTopic] = useState('');
  const [explanation, setExplanation] = useState('');
  const [peekSource, setPeekSource] = useState(false);
  const [listening, setListening] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [feedback, setFeedback] = useState<FeynmanEvaluationDto | null>(null);
  const [followUpReply, setFollowUpReply] = useState('');
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const startedAtRef = useRef<number>(Date.now());
  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const activeTopicLabel = customTopic.trim() || selectedTopic;

  const matchingSection = useMemo(
    () => sections.find((s) => s.heading === selectedTopic) || sections[0] || null,
    [sections, selectedTopic]
  );

  const toggleVoiceRecording = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = 'en-US';
    rec.onresult = (event) => {
      let chunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          chunk += `${event.results[i][0].transcript} `;
        }
      }
      if (chunk.trim()) {
        setExplanation((prev) => `${prev ? `${prev.trimEnd()} ` : ''}${chunk.trim()}`);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);

    recognitionRef.current = rec;
    rec.start();
    setListening(true);
  };

  const handleEvaluateFeynman = async (combinedWithFollowUp = false) => {
    const fullText = combinedWithFollowUp && followUpReply.trim()
      ? `${explanation}\n\nFollow-up answer to "${feedback?.followUpQuestion}":\n${followUpReply}`
      : explanation;
    if (!fullText.trim() || evaluating) return;

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
    }

    setEvaluating(true);
    setError(null);
    try {
      const res = await evaluateStudyAttempt<FeynmanEvaluationDto>({
        mode: 'feynman',
        sources: sources.map((s) => ({ title: s.title, content: s.content })),
        payload: {
          topic: activeTopicLabel,
          explanation: fullText,
        },
      });
      setFeedback(res);
      const durationMins = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 60000));
      void onRecordAttempt?.({
        method: 'feynman',
        scorePct: Math.max(0, Math.min(100, Math.round(res.clarityScore))),
        durationMins,
      });
      if (combinedWithFollowUp) {
        setExplanation(fullText);
        setFollowUpReply('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not evaluate Feynman explanation.');
    } finally {
      setEvaluating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Feynman Header */}
      <div className="bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2.5 py-0.5 rounded-full bg-[#E5EFE9] text-[#2D4A3E] font-semibold">
              Method · Feynman Teach Out Loud
            </span>
            <span className="text-[#5E635C]">
              Explain a topic aloud or in plain words as if teaching a peer—stumbles expose exact blind spots
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <select
              value={selectedTopic}
              onChange={(e) => {
                setSelectedTopic(e.target.value);
                setCustomTopic('');
                setFeedback(null);
              }}
              aria-label="Choose topic to teach"
              className="px-3 py-1.5 text-xs font-medium text-[#1E221F] bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg max-w-xs"
            >
              {sections.map((s) => (
                <option key={s.id} value={s.heading}>
                  {s.heading}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={customTopic}
              onChange={(e) => setCustomTopic(e.target.value)}
              placeholder="Or type a specific concept to teach…"
              className="px-3 py-1.5 text-xs bg-[#F7F4EC] border border-[#E2DBD0] rounded-lg w-60 focus:outline-none focus:border-[#2D4A3E]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {speechSupported && (
            <motion.button
              type="button"
              whileTap={TACTILE_TAP}
              onClick={toggleVoiceRecording}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl border transition-colors ${
                listening
                  ? 'bg-[#A84B2F] text-[#FFFDF9] border-[#A84B2F]'
                  : 'bg-[#FFFDF9] text-[#A84B2F] border-[#A84B2F]/40 hover:bg-[#F6E9E4]'
              }`}
            >
              {listening ? (
                <>
                  <span className="w-2 h-2 rounded-full bg-[#FFFDF9] animate-ping" />
                  <MicOff className="w-3.5 h-3.5" />
                  Stop Teaching Aloud
                </>
              ) : (
                <>
                  <Mic className="w-3.5 h-3.5" />
                  Teach Out Loud (Mic)
                </>
              )}
            </motion.button>
          )}

          <button
            type="button"
            onClick={() => setPeekSource((p) => !p)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#5E635C] hover:text-[#1E221F] bg-[#F7F4EC] border border-[#E2DBD0] rounded-xl"
          >
            {peekSource ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {peekSource ? 'Hide Source' : 'Peek Source'}
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-2.5 text-xs text-[#B03A3A] bg-[#F6E9E4] border border-[#E2DBD0] rounded-xl">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Teaching Stage */}
        <div className={`${feedback || peekSource ? 'lg:col-span-7' : 'lg:col-span-12'} bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl p-6 space-y-4`}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[#A84B2F] uppercase tracking-wider">
                Teaching Board
              </p>
              <h3 className="font-editorial text-2xl font-medium text-[#1E221F]">
                Teach: &ldquo;{activeTopicLabel}&rdquo;
              </h3>
            </div>

            <motion.button
              type="button"
              whileTap={TACTILE_TAP}
              disabled={!explanation.trim() || evaluating}
              onClick={() => void handleEvaluateFeynman(false)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] rounded-xl disabled:opacity-45"
            >
              {evaluating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {evaluating ? 'Peer Listening…' : 'Check Explanation with Peer'}
            </motion.button>
          </div>

          <textarea
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            placeholder="Imagine a classmate asks: 'Wait, how does this actually work and why do we do it this way?' Speak via the Mic button or type your plain-English explanation here without leaning on buzzwords…"
            className="w-full min-h-[42vh] p-4 bg-[#FAF8F2] border border-[#E2DBD0] rounded-xl text-[15px] leading-relaxed text-[#1E221F] focus:outline-none focus:border-[#2D4A3E]"
          />
        </div>

        {/* Right Column: Peer Student Feedback &/or Source Peek */}
        {(feedback || peekSource) && (
          <div className="lg:col-span-5 space-y-4">
            {feedback && (
              <div className="bg-[#FFFDF9] border border-[#2D4A3E]/35 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-[#EFEAE0] pb-3">
                  <div>
                    <p className="text-xs font-semibold text-[#2D4A3E]">Feynman Peer Audit</p>
                    <p className="text-[11px] text-[#5E635C]">Plain-language clarity &amp; accuracy</p>
                  </div>
                  <span className="px-3 py-1 rounded-xl bg-[#E5EFE9] text-[#223A30] font-bold tabular-nums-mono text-base">
                    {feedback.clarityScore}/100
                  </span>
                </div>

                {feedback.whatLanded.length > 0 && (
                  <div className="space-y-1 text-xs">
                    <p className="font-semibold text-[#2E6F40] flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> What Landed Clearly
                    </p>
                    <ul className="list-disc pl-5 space-y-1 text-[#1E221F]">
                      {feedback.whatLanded.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {feedback.stumblesOrJargon.length > 0 && (
                  <div className="space-y-1 text-xs">
                    <p className="font-semibold text-[#A84B2F] flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5" /> Jargon or Conceptual Stumbles
                    </p>
                    <ul className="list-disc pl-5 space-y-1 text-[#1E221F]">
                      {feedback.stumblesOrJargon.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="p-3 bg-[#FAF6EE] border border-[#DFD7C8] rounded-xl space-y-2 text-xs">
                  <p className="font-semibold text-[#1E221F] flex items-center gap-1.5">
                    <MessageCircleQuestion className="w-3.5 h-3.5 text-[#A84B2F]" />
                    Peer Follow-Up Question:
                  </p>
                  <p className="text-[#1E221F] italic">&ldquo;{feedback.followUpQuestion}&rdquo;</p>
                  <div className="flex gap-1.5 pt-1">
                    <input
                      type="text"
                      value={followUpReply}
                      onChange={(e) => setFollowUpReply(e.target.value)}
                      placeholder="Answer their follow-up…"
                      className="flex-1 px-2.5 py-1.5 text-xs bg-[#FFFDF9] border border-[#E2DBD0] rounded-lg focus:outline-none focus:border-[#2D4A3E]"
                    />
                    <button
                      type="button"
                      disabled={!followUpReply.trim() || evaluating}
                      onClick={() => void handleEvaluateFeynman(true)}
                      className="px-3 py-1.5 text-xs font-medium text-[#FFFDF9] bg-[#2D4A3E] rounded-lg disabled:opacity-45"
                    >
                      Reply
                    </button>
                  </div>
                </div>

                {feedback.simplerFraming && (
                  <div className="text-xs text-[#5E635C] pt-1 border-t border-[#EFEAE0]">
                    <strong className="text-[#1E221F]">Crisp Analogy:</strong>{' '}
                    {feedback.simplerFraming}
                  </div>
                )}
              </div>
            )}

            {peekSource && matchingSection && (
              <div className="bg-[#FAF6EE] border border-[#DFD7C8] rounded-2xl p-5 max-h-[46vh] overflow-y-auto space-y-2">
                <p className="text-xs font-semibold text-[#A84B2F]">
                  Source Reference · {matchingSection.heading}
                </p>
                <RichMarkdown className="text-xs text-[#1E221F]">
                  {matchingSection.content}
                </RichMarkdown>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
