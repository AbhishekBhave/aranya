import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { NoteItem, SrsCardItem } from '../types/aranya';
import {
  countDueSrsCards,
  extractLegacyLocalStorageDecks,
  getCanonicalStudyDeckId,
  markLegacyDecksMigrated,
  mergeAndDedupeSrsCards,
} from './studyDeckSync.ts';

function makeCard(overrides: Partial<SrsCardItem> = {}): SrsCardItem {
  return {
    id: 'card_1',
    front: 'What is a Representation Invariant?',
    back: 'A condition that must hold for every valid instance of a concrete representation.',
    topic: 'Design by Contract',
    repetitions: 3,
    intervalDays: 14,
    easeFactor: 2.6,
    nextDueMs: 9_999_999_999_999,
    lapses: 1,
    ...overrides,
  };
}

describe('getCanonicalStudyDeckId', () => {
  it('returns course-scoped deck id when courseId is present, otherwise note-scoped or general', () => {
    assert.equal(getCanonicalStudyDeckId({ courseId: 'course_cse2231', noteId: 'note_1' }), 'deck_course_course_cse2231');
    assert.equal(getCanonicalStudyDeckId({ noteId: 'note_1' }), 'deck_note_note_1');
    assert.equal(getCanonicalStudyDeckId({}), 'deck_note_general');
  });
});

describe('mergeAndDedupeSrsCards', () => {
  it('preserves existing SM-2 stats for normalized matching fronts and appends only new cards with fresh defaults', () => {
    const existing = [makeCard()];
    const nowMs = 1_750_000_000_000;

    const merged = mergeAndDedupeSrsCards(
      existing,
      [
        {
          front: '  what is a representation invariant? ',
          back: 'Overwritten back that should NOT replace existing card',
          topic: 'Other',
        },
        {
          front: 'What is the Abstraction Function?',
          back: 'Maps concrete representation values to abstract mathematical model values.',
          topic: 'Design by Contract',
          noteId: 'note_2',
          moduleId: 'mod_1',
        },
        {
          front: 'What is the Abstraction Function?',
          back: 'Duplicate in incoming array',
          topic: 'Design by Contract',
        },
      ],
      nowMs
    );

    assert.equal(merged.length, 2);
    assert.equal(merged[0].repetitions, 3);
    assert.equal(merged[0].intervalDays, 14);
    assert.equal(merged[0].easeFactor, 2.6);
    assert.equal(merged[0].lapses, 1);

    assert.equal(merged[1].front, 'What is the Abstraction Function?');
    assert.equal(merged[1].repetitions, 0);
    assert.equal(merged[1].intervalDays, 0);
    assert.equal(merged[1].easeFactor, 2.5);
    assert.equal(merged[1].nextDueMs, nowMs);
    assert.equal(merged[1].lapses, 0);
    assert.equal(merged[1].noteId, 'note_2');
    assert.equal(merged[1].moduleId, 'mod_1');
  });

  it('caps merged cards at LIMITS.MAX_STUDY_CARDS (120)', () => {
    const existing = Array.from({ length: 118 }, (_, i) =>
      makeCard({ id: `c_${i}`, front: `Existing Question ${i}` })
    );
    const incoming = Array.from({ length: 10 }, (_, i) => ({
      front: `New Question ${i}`,
      back: `Answer ${i}`,
      topic: 'Topic',
    }));

    const merged = mergeAndDedupeSrsCards(existing, incoming, 1000);
    assert.equal(merged.length, 120);
    assert.equal(merged[119].front, 'New Question 1');
  });
});

describe('countDueSrsCards', () => {
  it('counts cards whose nextDueMs is at or before nowMs', () => {
    const now = 5000;
    const cards = [
      makeCard({ id: 'a', nextDueMs: 4000 }),
      makeCard({ id: 'b', nextDueMs: 5000 }),
      makeCard({ id: 'c', nextDueMs: 5001 }),
    ];
    assert.equal(countDueSrsCards(cards, now), 2);
  });
});

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(idx: number) {
      return Array.from(map.keys())[idx] ?? null;
    },
    getItem(k: string) {
      return map.get(k) ?? null;
    },
    setItem(k: string, v: string) {
      map.set(k, v);
    },
  };
}

function makeNote(overrides: Partial<NoteItem>): NoteItem {
  return {
    id: 'note_1',
    ownerId: 'user_1',
    title: 'Lecture 1',
    content: 'Notes',
    collection: 'Course Notes',
    driveAttachments: [],
    ...overrides,
  };
}

describe('extractLegacyLocalStorageDecks & markLegacyDecksMigrated', () => {
  it('extracts unmigrated localStorage decks, maps course vs standalone note decks, and skips migrated keys', () => {
    const storage = createMemoryStorage({
      aranya_srs_migrated_v1: JSON.stringify(['note_already']),
      aranya_srs_deck_v1_note_already: JSON.stringify([makeCard({ id: 'old', front: 'Old Card' })]),
      aranya_srs_deck_v1_note_c1: JSON.stringify([makeCard({ id: 'c1', front: 'Tree Height' })]),
      aranya_srs_deck_v1_note_c2: JSON.stringify([makeCard({ id: 'c2', front: 'AVL Balance' })]),
      aranya_srs_deck_v1_note_solo: JSON.stringify([makeCard({ id: 's1', front: 'Solo Card' })]),
      aranya_srs_deck_v1_bad: '{not-json',
    });

    const notes: NoteItem[] = [
      makeNote({ id: 'note_c1', title: 'Trees', linkedCourseId: 'cse_2331', linkedModuleId: 'mod_1' }),
      makeNote({ id: 'note_c2', title: 'AVL', linkedCourseId: 'cse_2331', linkedModuleId: 'mod_2' }),
      makeNote({ id: 'note_solo', title: 'Philosophy Essay', collection: 'Essays & Drafts' }),
    ];

    const extracted = extractLegacyLocalStorageDecks(storage, notes);
    assert.equal(extracted.length, 2);

    const courseDeck = extracted.find((d) => d.deckId === 'deck_course_cse_2331');
    assert.ok(courseDeck);
    assert.equal(courseDeck.courseId, 'cse_2331');
    assert.deepEqual(courseDeck.sourceNoteIds.sort(), ['note_c1', 'note_c2']);
    assert.equal(courseDeck.cards.length, 2);
    assert.equal(courseDeck.cards[0].noteId, 'note_c1');
    assert.equal(courseDeck.cards[0].moduleId, 'mod_1');
    assert.equal(courseDeck.cards[1].noteId, 'note_c2');
    assert.equal(courseDeck.cards[1].moduleId, 'mod_2');

    const soloDeck = extracted.find((d) => d.deckId === 'deck_note_note_solo');
    assert.ok(soloDeck);
    assert.equal(soloDeck.courseId, undefined);
    assert.equal(soloDeck.primaryNoteId, 'note_solo');
    assert.equal(soloDeck.title, 'Philosophy Essay');

    markLegacyDecksMigrated(storage, ['note_c1', 'note_c2', 'note_solo']);
    const afterMark = extractLegacyLocalStorageDecks(storage, notes);
    assert.deepEqual(afterMark, []);
  });
});
