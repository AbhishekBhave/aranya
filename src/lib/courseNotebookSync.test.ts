import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { reconcileCourseNotebookSources } from './courseNotebookSync.ts';
import type { CourseItem, NoteItem, NotebookSource } from '../types/aranya.ts';

const CSE_2331: CourseItem = {
  id: 'course_cse2331',
  ownerId: 'u1',
  title: 'Foundations II: Data Structures & Algorithms',
  code: 'CSE 2331',
  kind: 'course',
  pillar: 'Vidya',
  studyMinutesLogged: 120,
  modules: [{ id: 'm1', title: 'Asymptotic Analysis', completed: true }],
};

function makeNote(partial: Partial<NoteItem> & { id: string; title: string }): NoteItem {
  return {
    ownerId: 'u1',
    content: '# Content',
    collection: 'Course Notes',
    driveAttachments: [],
    ...partial,
  };
}

describe('reconcileCourseNotebookSources', () => {
  it('automatically adds newly denoted course notes and syllabus into course notebook sources', () => {
    let seq = 0;
    const notes: NoteItem[] = [
      makeNote({
        id: 'note_1',
        title: 'Master Theorem',
        content: '$$T(n) = aT(n/b) + f(n)$$',
        linkedCourseId: 'course_cse2331',
      }),
      makeNote({
        id: 'note_other',
        title: 'Unlinked Essay',
        content: 'Draft',
      }),
    ];

    const { nextSources, changed } = reconcileCourseNotebookSources({
      course: CSE_2331,
      existingSources: [],
      allNotes: notes,
      createId: () => `src_${++seq}`,
    });

    assert.equal(changed, true);
    assert.equal(nextSources.length, 2);
    assert.equal(nextSources[0].kind, 'course');
    assert.equal(nextSources[0].refId, 'course_cse2331');
    assert.equal(nextSources[1].kind, 'note');
    assert.equal(nextSources[1].refId, 'note_1');
    assert.equal(nextSources[1].title, 'Master Theorem');
    assert.equal(nextSources[1].enabled, true);
  });

  it('returns changed=false when sources are already synchronized (no redundant writes)', () => {
    let seq = 0;
    const notes = [
      makeNote({
        id: 'note_1',
        title: 'Graph BFS & DFS',
        content: 'Time: $O(V + E)$',
        linkedCourseId: 'course_cse2331',
      }),
    ];

    const first = reconcileCourseNotebookSources({
      course: CSE_2331,
      existingSources: [],
      allNotes: notes,
      createId: () => `src_${++seq}`,
    });
    assert.equal(first.changed, true);

    const second = reconcileCourseNotebookSources({
      course: CSE_2331,
      existingSources: first.nextSources,
      allNotes: notes,
      createId: () => `src_${++seq}`,
    });
    assert.equal(second.changed, false);
  });

  it('syncs updated note formatting/content while preserving custom sources and mute toggles', () => {
    const customReading: NotebookSource = {
      id: 'src_custom_clrs',
      kind: 'custom',
      title: 'CLRS Ch. 22 Excerpt',
      content: 'Elementary Graph Algorithms',
      enabled: true,
    };
    const existing: NotebookSource[] = [
      {
        id: 'src_syl',
        kind: 'course',
        refId: 'course_cse2331',
        title: 'CSE 2331 · Foundations II: Data Structures & Algorithms Syllabus',
        content: 'stale',
        enabled: true,
      },
      {
        id: 'src_n1',
        kind: 'note',
        refId: 'note_1',
        title: 'Raw Note',
        content: 'raw unformatted',
        enabled: false, // user muted this source
      },
      customReading,
    ];

    const updatedNotes = [
      makeNote({
        id: 'note_1',
        title: 'Formatted Note',
        content: 'Formatted $\\Theta(n \\log n)$',
        linkedCourseId: 'course_cse2331',
      }),
    ];

    const { nextSources, changed } = reconcileCourseNotebookSources({
      course: CSE_2331,
      existingSources: existing,
      allNotes: updatedNotes,
    });

    assert.equal(changed, true);
    assert.equal(nextSources.length, 3);
    const syncedNote = nextSources.find((s) => s.refId === 'note_1');
    assert.ok(syncedNote);
    assert.equal(syncedNote.title, 'Formatted Note');
    assert.equal(syncedNote.content, 'Formatted $\\Theta(n \\log n)$');
    assert.equal(syncedNote.enabled, false); // preserved user mute toggle
    assert.ok(nextSources.some((s) => s.id === 'src_custom_clrs'));
  });

  it('removes note source when the note is unlinked from the course or reassigned', () => {
    const existing: NotebookSource[] = [
      {
        id: 'src_n1',
        kind: 'note',
        refId: 'note_1',
        title: 'Moved Note',
        content: 'Moved',
        enabled: true,
      },
    ];
    const notesAfterUnlink = [
      makeNote({
        id: 'note_1',
        title: 'Moved Note',
        content: 'Moved',
        linkedCourseId: '', // unlinked
      }),
    ];

    const { nextSources, changed } = reconcileCourseNotebookSources({
      course: CSE_2331,
      existingSources: existing,
      allNotes: notesAfterUnlink,
    });

    assert.equal(changed, true);
    assert.equal(
      nextSources.some((s) => s.refId === 'note_1'),
      false
    );
  });
});
