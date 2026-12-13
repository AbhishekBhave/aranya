import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  resolveNoteFolioMode,
  sortNotesByRecency,
  type FolioMode,
} from './notesPersistence.ts';
import type { NoteItem } from '../types/aranya.ts';

describe('notesPersistence formatting & mode resolution', () => {
  it('defaults imported or populated notes to formatted read mode after page refresh', () => {
    const importedNote = {
      id: 'note_cse2331_heaps',
      content: '# Binary Heaps\n\nBuild-Max-Heap runs in $O(n)$ time.',
    };
    assert.equal(resolveNoteFolioMode(importedNote, {}), 'read');
  });

  it('defaults brand-new empty notes to write mode', () => {
    const emptyNote = { id: 'note_blank', content: '   ' };
    assert.equal(resolveNoteFolioMode(emptyNote, {}), 'write');
    assert.equal(resolveNoteFolioMode(null, {}), 'write');
  });

  it('respects explicit per-note FolioMode overrides across refreshes', () => {
    const note = {
      id: 'note_cse2331_graphs',
      content: '## Dijkstra\n\n$$d[v] \\le d[u] + w(u,v)$$',
    };
    const modes: Record<string, FolioMode> = {
      note_cse2331_graphs: 'split',
    };
    assert.equal(resolveNoteFolioMode(note, modes), 'split');
  });

  it('sorts notes deterministically with most recently updated first', () => {
    const notes: NoteItem[] = [
      {
        id: 'note_older',
        ownerId: 'u1',
        title: 'Lecture 1',
        content: 'Intro',
        collection: 'Course Notes',
        driveAttachments: [],
        updatedAt: { seconds: 1700000100, nanoseconds: 0 },
      },
      {
        id: 'note_newer',
        ownerId: 'u1',
        title: 'Lecture 2',
        content: 'Heaps',
        collection: 'Course Notes',
        driveAttachments: [],
        updatedAt: { seconds: 1700000900, nanoseconds: 0 },
      },
    ];
    const sorted = sortNotesByRecency(notes);
    assert.equal(sorted[0].id, 'note_newer');
    assert.equal(sorted[1].id, 'note_older');
  });
});
