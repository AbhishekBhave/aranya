import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { NoteItem } from '../types/aranya';
import { planOperatingPrinciplesMigration } from './principlesMigration.ts';

function makeNote(overrides: Partial<NoteItem>): NoteItem {
  return {
    id: 'note_1',
    ownerId: 'user_1',
    title: 'First Principles',
    content: 'Seek clarity through subtraction.',
    collection: 'Operating Principles',
    driveAttachments: [],
    ...overrides,
  };
}

describe('planOperatingPrinciplesMigration', () => {
  it('filters to Operating Principles notes and marks <= 15,000-char notes for delete-after-lesson', () => {
    const shortNote = makeNote({
      id: 'note_short',
      title: 'Neti Neti',
      content: '  Subtract noise daily.  ',
    });
    const emptyContentNote = makeNote({
      id: 'note_empty',
      title: 'Silence Before Action',
      content: '   ',
    });
    const otherNote = makeNote({
      id: 'note_other',
      title: 'CSE 2331 Lecture',
      collection: 'Course Notes',
    });

    const plan = planOperatingPrinciplesMigration([shortNote, emptyContentNote, otherNote]);
    assert.equal(plan.length, 2);

    assert.equal(plan[0].action, 'delete-after-lesson');
    assert.equal(plan[0].note.id, 'note_short');
    assert.deepEqual(plan[0].lessonInput, {
      title: 'Neti Neti',
      insight: 'Subtract noise daily.',
      context: 'Migrated from Operating Principles',
      sourceKind: 'note',
      pillar: 'Atman',
      revisitIntervalDays: 30,
    });

    assert.equal(plan[1].action, 'delete-after-lesson');
    assert.equal(plan[1].lessonInput.insight, 'Silence Before Action');
  });

  it('marks > 15,000-char Operating Principles notes as refile-to-essays with truncated summary and targetCollection', () => {
    const boundaryNote = makeNote({
      id: 'note_boundary',
      title: 'Exact 15k',
      content: 'a'.repeat(15000),
    });
    const longBody = 'Deep essay paragraph. '.repeat(900); // > 15,000 chars
    const longNote = makeNote({
      id: 'note_long',
      title: 'Long Dharmic Treatise',
      content: longBody,
    });

    const plan = planOperatingPrinciplesMigration([boundaryNote, longNote]);
    assert.equal(plan.length, 2);

    assert.equal(plan[0].action, 'delete-after-lesson');
    assert.equal(plan[0].lessonInput.insight.length, 15000);

    assert.equal(plan[1].action, 'refile-to-essays');
    assert.equal(plan[1].targetCollection, 'Essays & Drafts');
    assert.equal(plan[1].note.id, 'note_long');
    assert.ok(plan[1].lessonInput.insight.length <= 2200);
    assert.ok(
      plan[1].lessonInput.insight.endsWith(
        '...\n\n[Full essay preserved in Essays & Drafts: Long Dharmic Treatise]'
      )
    );
    assert.equal(plan[1].lessonInput.sourceKind, 'note');
    assert.equal(plan[1].lessonInput.pillar, 'Atman');
    assert.equal(plan[1].lessonInput.revisitIntervalDays, 30);
  });
});
