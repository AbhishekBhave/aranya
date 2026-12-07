export interface StudyNoteSource {
  id: string;
  title: string;
  content: string;
}

export interface StudySection {
  id: string;
  noteId: string;
  noteTitle: string;
  heading: string;
  content: string;
  wordCount: number;
}

export interface PracticeQuestionItem {
  id: string;
  kind: 'mcq' | 'short-answer';
  topic: string;
  prompt: string;
  options?: string[];
  correctOptionIndex?: number;
  modelAnswer: string;
  sourceRef: string;
}

export type SrsRating = 'again' | 'hard' | 'good' | 'easy';

export interface SrsFlashcard {
  id: string;
  front: string;
  back: string;
  topic: string;
  sourceRef?: string;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  nextDueMs: number;
  lapses: number;
}

function countWords(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

/**
 * Splits one or more notes by Markdown `#`, `##`, `###` headings into focused study segments
 * for Blurting, Feynman teaching, and section-by-section retrieval.
 */
export function splitNotesIntoStudySections(sources: StudyNoteSource[]): StudySection[] {
  const sections: StudySection[] = [];

  for (const note of sources) {
    const raw = (note.content || '').trim();
    if (!raw) continue;

    const lines = raw.split('\n');
    let currentHeading = note.title;
    let buffer: string[] = [];
    let inFence = false;
    let secIdx = 0;

    const flush = () => {
      const body = buffer.join('\n').trim();
      if (body.length >= 16) {
        sections.push({
          id: `${note.id}::sec-${secIdx++}`,
          noteId: note.id,
          noteTitle: note.title,
          heading: currentHeading,
          content: body,
          wordCount: countWords(body),
        });
      }
      buffer = [];
    };

    for (const line of lines) {
      if (/^[ \t]*(```|~~~)/.test(line)) {
        inFence = !inFence;
        buffer.push(line);
        continue;
      }
      if (!inFence) {
        const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
        if (headingMatch) {
          flush();
          currentHeading = headingMatch[2].replace(/[*~]/g, '').trim() || note.title;
          continue;
        }
      }
      buffer.push(line);
    }
    flush();

    // Fallback if note had no headings or very short lines
    if (!sections.some((s) => s.noteId === note.id) && raw.length > 0) {
      sections.push({
        id: `${note.id}::sec-0`,
        noteId: note.id,
        noteTitle: note.title,
        heading: note.title,
        content: raw,
        wordCount: countWords(raw),
      });
    }
  }

  return sections;
}

/**
 * Extracts high-signal technical & conceptual anchors from Markdown notes:
 * bold terms (`**...**`), inline code identifiers (`` `Queue` ``), headings, and key formulas.
 */
export function extractCoreConceptsFromMarkdown(markdown: string, limit = 22): string[] {
  if (!markdown.trim()) return [];

  const seen = new Set<string>();
  const concepts: string[] = [];

  const pushConcept = (raw: string) => {
    const cleaned = raw
      .replace(/^[-*+#>\s]+/, '')
      .replace(/[*`~_]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length < 2 || cleaned.length > 52) return;
    if (/^(and|the|for|with|from|that|this|note|example|true|false|int|void)$/i.test(cleaned)) {
      return;
    }
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    concepts.push(cleaned);
  };

  // Strip fenced code blocks first so raw implementation boilerplate doesn't drown concepts
  const withoutFences = markdown.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, '');

  // 1. Bold phrases (**constant time**, **Representation Invariant**)
  for (const m of withoutFences.matchAll(/\*\*([^*\n]{2,50})\*\*/g)) {
    pushConcept(m[1]);
  }

  // 2. Inline code identifiers (`Set2`, `Queue`, `transferFrom`, `hashTable`)
  for (const m of withoutFences.matchAll(/`([^`\n]{2,38})`/g)) {
    pushConcept(m[1]);
  }

  // 3. Markdown subheadings (## Standard Methods -> Standard Methods)
  for (const m of withoutFences.matchAll(/^#{1,3}\s+(.+)$/gm)) {
    pushConcept(m[1]);
  }

  // 4. Italicized technical terms (*hashing*, *amortized*)
  for (const m of withoutFences.matchAll(/(?<!\*)\*([^*\n]{3,36})\*(?!\*)/g)) {
    pushConcept(m[1]);
  }

  return concepts.slice(0, limit);
}

export interface LocalBlurtAudit {
  coveragePct: number;
  recalledConcepts: string[];
  missedConcepts: string[];
  blurtWordCount: number;
}

/**
 * Instant 0ms local diff comparing a student's closed-book Blurt against key concepts in the source note.
 */
export function computeInstantBlurtAudit(
  sourceMarkdown: string,
  blurtText: string
): LocalBlurtAudit {
  const concepts = extractCoreConceptsFromMarkdown(sourceMarkdown, 24);
  const lowerBlurt = blurtText.toLowerCase();
  const blurtWordCount = countWords(blurtText);

  if (concepts.length === 0) {
    const sourceWords = Math.max(1, countWords(sourceMarkdown));
    const ratio = Math.min(100, Math.round((blurtWordCount / Math.max(20, sourceWords * 0.45)) * 100));
    return {
      coveragePct: blurtWordCount === 0 ? 0 : ratio,
      recalledConcepts: [],
      missedConcepts: [],
      blurtWordCount,
    };
  }

  const recalledConcepts: string[] = [];
  const missedConcepts: string[] = [];

  for (const c of concepts) {
    const tokens = c
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2);
    const matched =
      lowerBlurt.includes(c.toLowerCase()) ||
      (tokens.length > 0 &&
        tokens.filter((tok) => lowerBlurt.includes(tok)).length >=
          Math.ceil(tokens.length * 0.65));

    if (matched) {
      recalledConcepts.push(c);
    } else {
      missedConcepts.push(c);
    }
  }

  const coveragePct = Math.round((recalledConcepts.length / concepts.length) * 100);
  return {
    coveragePct,
    recalledConcepts,
    missedConcepts,
    blurtWordCount,
  };
}

/**
 * Turns explicit `?` Socratic questions, definitions, and section headings in lecture notes
 * into immediate self-testing retrieval prompts.
 */
export function extractInstantSelfTestQuestions(
  sources: StudyNoteSource[]
): PracticeQuestionItem[] {
  const sections = splitNotesIntoStudySections(sources);
  const questions: PracticeQuestionItem[] = [];
  let qIdx = 0;

  // 1. Harvest explicit question bullets/sentences already inside lecture slides (e.g. OSU CSE notes)
  for (const sec of sections) {
    const lines = sec.content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const cleanedLine = lines[i].replace(/^[ \t]*[-*+>\d.]+\s+/, '').trim();
      if (cleanedLine.length >= 18 && cleanedLine.length <= 260 && cleanedLine.endsWith('?')) {
        const followUpLines = lines
          .slice(i + 1, i + 7)
          .join('\n')
          .trim();
        questions.push({
          id: `local-q-${qIdx++}`,
          kind: 'short-answer',
          topic: sec.heading,
          prompt: cleanedLine,
          modelAnswer: followUpLines.length >= 12 ? followUpLines : sec.content,
          sourceRef: sec.noteTitle,
        });
      }
    }
  }

  // 2. Synthesize section-level retrieval questions so every meaningful section is testable
  for (const sec of sections) {
    if (questions.length >= 10) break;
    const alreadyCovered = questions.some(
      (q) => q.topic === sec.heading && q.sourceRef === sec.noteTitle
    );
    if (alreadyCovered) continue;

    questions.push({
      id: `local-q-${qIdx++}`,
      kind: 'short-answer',
      topic: sec.heading,
      prompt: `From memory, explain the core concepts, invariants, or complexity guarantees covered in "${sec.heading}".`,
      modelAnswer: sec.content.slice(0, 1400),
      sourceRef: sec.noteTitle,
    });
  }

  return questions.slice(0, 10);
}

/**
 * Creates an immediate starter deck of SRS flashcards from lecture questions, bold definitions, and sections.
 */
export function extractInstantFlashcards(
  sources: StudyNoteSource[],
  nowMs = Date.now()
): SrsFlashcard[] {
  const cards: SrsFlashcard[] = [];
  let cIdx = 0;

  const makeCard = (front: string, back: string, topic: string, sourceRef: string): SrsFlashcard => ({
    id: `card-${cIdx++}-${front.slice(0, 18).replace(/\W+/g, '')}`,
    front,
    back,
    topic,
    sourceRef,
    repetitions: 0,
    intervalDays: 0,
    easeFactor: 2.5,
    nextDueMs: nowMs,
    lapses: 0,
  });

  // 1. Definition bullets like `- **Term**: Explanation` or `- `method`: Explanation`
  for (const src of sources) {
    const lines = (src.content || '').split('\n');
    for (const line of lines) {
      const defMatch = line.match(
        /^[ \t]*[-*+]?\s*(?:\*\*([^*]{2,48})\*\*|`([^`]{2,40})`)\s*(?::|—|-)\s*(.{12,280})$/
      );
      if (defMatch) {
        const term = (defMatch[1] || defMatch[2]).trim();
        const desc = defMatch[3].trim();
        cards.push(
          makeCard(`What is **${term}** (and its role/behavior)?`, desc, term, src.title)
        );
      }
    }
  }

  // 2. Convert instant self-test questions into flashcards up to 10 starter cards
  for (const q of extractInstantSelfTestQuestions(sources)) {
    if (cards.length >= 10) break;
    cards.push(makeCard(q.prompt, q.modelAnswer.slice(0, 800), q.topic, q.sourceRef));
  }

  return cards;
}

/**
 * Anki-inspired SM-2 spaced repetition scheduler supporting intra-session re-queueing (`again`)
 * and growing multi-day intervals (`hard`, `good`, `easy`).
 */
export function scheduleSrsReview(
  card: SrsFlashcard,
  rating: SrsRating,
  nowMs = Date.now()
): { updated: SrsFlashcard; requeueInSession: boolean } {
  const DAY_MS = 86_400_000;
  let { repetitions, intervalDays, easeFactor, lapses } = card;

  if (rating === 'again') {
    repetitions = 0;
    intervalDays = 0;
    lapses += 1;
    easeFactor = Math.max(1.3, Number((easeFactor - 0.2).toFixed(2)));
    return {
      updated: {
        ...card,
        repetitions,
        intervalDays,
        easeFactor,
        lapses,
        nextDueMs: nowMs + 60_000, // < 1 min intra-session retry
      },
      requeueInSession: true,
    };
  }

  if (rating === 'hard') {
    const nextInterval =
      intervalDays === 0 ? 1 : Math.max(1, Math.round(intervalDays * 1.2));
    easeFactor = Math.max(1.3, Number((easeFactor - 0.15).toFixed(2)));
    return {
      updated: {
        ...card,
        repetitions: repetitions + 1,
        intervalDays: nextInterval,
        easeFactor,
        nextDueMs: nowMs + nextInterval * DAY_MS,
      },
      requeueInSession: repetitions === 0,
    };
  }

  if (rating === 'good') {
    const nextInterval =
      repetitions === 0
        ? 1
        : repetitions === 1
          ? 3
          : Math.max(4, Math.round(intervalDays * easeFactor));
    return {
      updated: {
        ...card,
        repetitions: repetitions + 1,
        intervalDays: nextInterval,
        easeFactor,
        nextDueMs: nowMs + nextInterval * DAY_MS,
      },
      requeueInSession: false,
    };
  }

  // 'easy'
  const nextInterval =
    repetitions === 0
      ? 4
      : repetitions === 1
        ? 7
        : Math.max(7, Math.round(intervalDays * easeFactor * 1.3));
  easeFactor = Number((easeFactor + 0.15).toFixed(2));
  return {
    updated: {
      ...card,
      repetitions: repetitions + 1,
      intervalDays: nextInterval,
      easeFactor,
      nextDueMs: nowMs + nextInterval * DAY_MS,
    },
    requeueInSession: false,
  };
}

export function previewSrsIntervalLabel(card: SrsFlashcard, rating: SrsRating): string {
  if (rating === 'again') return '< 1m';
  const { updated } = scheduleSrsReview(card, rating, 0);
  return `${updated.intervalDays}d`;
}
