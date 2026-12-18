import { LIMITS, type NoteItem, type SrsCardItem } from '../types/aranya';

export const LEGACY_SRS_DECK_PREFIX = 'aranya_srs_deck_v1_';
export const LEGACY_SRS_MIGRATED_KEY = 'aranya_srs_migrated_v1';

export interface LegacyExtractedDeck {
  deckId: string;
  title: string;
  courseId?: string;
  primaryNoteId?: string;
  cards: SrsCardItem[];
  sourceNoteIds: string[];
}

function normalizeFrontKey(front: string): string {
  return front.trim().toLowerCase();
}

function makeCardId(index: number, front: string, nowMs: number): string {
  const slug = front
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 16);
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 8)
      : Math.random().toString(36).slice(2, 8);
  return `card_${nowMs}_${index}_${slug || 'item'}_${rand}`.slice(0, 64);
}

export function getCanonicalStudyDeckId({
  courseId,
  noteId,
}: {
  courseId?: string;
  noteId?: string;
}): string {
  const cleanCourse = (courseId || '').trim();
  if (cleanCourse) {
    return `deck_course_${cleanCourse}`.slice(0, 128);
  }
  const cleanNote = (noteId || '').trim();
  return `deck_note_${cleanNote || 'general'}`.slice(0, 128);
}

export function mergeAndDedupeSrsCards(
  existing: SrsCardItem[],
  incoming: Array<Pick<SrsCardItem, 'front' | 'back' | 'topic'> & Partial<SrsCardItem>>,
  nowMs = Date.now()
): SrsCardItem[] {
  const result: SrsCardItem[] = [];
  const seenFronts = new Set<string>();

  for (const card of existing) {
    const key = normalizeFrontKey(card.front || '');
    if (!key || seenFronts.has(key)) continue;
    seenFronts.add(key);
    result.push(card);
    if (result.length >= LIMITS.MAX_STUDY_CARDS) {
      return result;
    }
  }

  for (let i = 0; i < incoming.length; i++) {
    if (result.length >= LIMITS.MAX_STUDY_CARDS) break;
    const raw = incoming[i];
    const front = (raw.front || '').trim();
    const back = (raw.back || '').trim();
    if (!front || !back) continue;

    const key = normalizeFrontKey(front);
    if (seenFronts.has(key)) continue;
    seenFronts.add(key);

    result.push({
      id: raw.id || makeCardId(i, front, nowMs),
      front,
      back,
      topic: (raw.topic || 'Concept').trim() || 'Concept',
      ...(raw.sourceRef ? { sourceRef: raw.sourceRef } : {}),
      ...(raw.noteId ? { noteId: raw.noteId } : {}),
      ...(raw.moduleId ? { moduleId: raw.moduleId } : {}),
      repetitions: typeof raw.repetitions === 'number' ? raw.repetitions : 0,
      intervalDays: typeof raw.intervalDays === 'number' ? raw.intervalDays : 0,
      easeFactor: typeof raw.easeFactor === 'number' ? raw.easeFactor : 2.5,
      nextDueMs: typeof raw.nextDueMs === 'number' ? raw.nextDueMs : nowMs,
      lapses: typeof raw.lapses === 'number' ? raw.lapses : 0,
    });
  }

  return result;
}

export function countDueSrsCards(cards: SrsCardItem[], nowMs = Date.now()): number {
  let count = 0;
  for (const card of cards) {
    if (card.nextDueMs <= nowMs) {
      count++;
    }
  }
  return count;
}

function readMigratedNoteIds(storage: Pick<Storage, 'getItem'>): Set<string> {
  try {
    const raw = storage.getItem(LEGACY_SRS_MIGRATED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return new Set();
  }
}

export function extractLegacyLocalStorageDecks(
  storage: Pick<Storage, 'length' | 'key' | 'getItem'>,
  notes: NoteItem[]
): LegacyExtractedDeck[] {
  const migratedSet = readMigratedNoteIds(storage);
  const notesById = new Map<string, NoteItem>(notes.map((n) => [n.id, n]));
  const grouped = new Map<string, LegacyExtractedDeck>();

  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key || !key.startsWith(LEGACY_SRS_DECK_PREFIX)) continue;

    const noteId = key.slice(LEGACY_SRS_DECK_PREFIX.length).trim();
    if (!noteId || migratedSet.has(noteId) || migratedSet.has(key)) continue;

    let parsedCards: unknown;
    try {
      const raw = storage.getItem(key);
      if (!raw) continue;
      parsedCards = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!Array.isArray(parsedCards) || parsedCards.length === 0) continue;

    const note = notesById.get(noteId);
    const courseId = note?.linkedCourseId || undefined;
    const deckId = getCanonicalStudyDeckId({ courseId, noteId });

    const normalizedCards: SrsCardItem[] = [];
    for (const rawCard of parsedCards) {
      if (!rawCard || typeof rawCard !== 'object') continue;
      const c = rawCard as Partial<SrsCardItem>;
      if (typeof c.front !== 'string' || typeof c.back !== 'string') continue;
      const front = c.front.trim();
      const back = c.back.trim();
      if (!front || !back) continue;
      normalizedCards.push({
        id: typeof c.id === 'string' && c.id ? c.id : makeCardId(normalizedCards.length, front, Date.now()),
        front,
        back,
        topic: typeof c.topic === 'string' && c.topic.trim() ? c.topic.trim() : 'Concept',
        ...(c.sourceRef ? { sourceRef: c.sourceRef } : {}),
        noteId: c.noteId || noteId,
        ...(c.moduleId || note?.linkedModuleId ? { moduleId: c.moduleId || note?.linkedModuleId } : {}),
        repetitions: typeof c.repetitions === 'number' ? c.repetitions : 0,
        intervalDays: typeof c.intervalDays === 'number' ? c.intervalDays : 0,
        easeFactor: typeof c.easeFactor === 'number' ? c.easeFactor : 2.5,
        nextDueMs: typeof c.nextDueMs === 'number' ? c.nextDueMs : Date.now(),
        lapses: typeof c.lapses === 'number' ? c.lapses : 0,
      });
    }

    if (normalizedCards.length === 0) continue;

    const existingGroup = grouped.get(deckId);
    if (existingGroup) {
      existingGroup.cards = mergeAndDedupeSrsCards(existingGroup.cards, normalizedCards);
      if (!existingGroup.sourceNoteIds.includes(noteId)) {
        existingGroup.sourceNoteIds.push(noteId);
      }
    } else {
      grouped.set(deckId, {
        deckId,
        title: courseId ? `Course Deck (${courseId})` : note?.title || `Note Deck (${noteId})`,
        ...(courseId ? { courseId } : { primaryNoteId: noteId }),
        cards: mergeAndDedupeSrsCards([], normalizedCards),
        sourceNoteIds: [noteId],
      });
    }
  }

  return Array.from(grouped.values());
}

export function markLegacyDecksMigrated(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  noteIds: string[]
): void {
  if (noteIds.length === 0) return;
  const existing = readMigratedNoteIds(storage);
  for (const id of noteIds) {
    if (id.trim()) existing.add(id.trim());
  }
  storage.setItem(LEGACY_SRS_MIGRATED_KEY, JSON.stringify(Array.from(existing)));
}
