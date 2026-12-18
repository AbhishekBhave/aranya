import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { NotebookSource } from '../types/aranya';
import { findMatchingSourceExcerpt, injectCitationLinks } from './notebookCitations.ts';

describe('injectCitationLinks', () => {
  it('converts single and multi-source citation tokens into #aranya-cite markdown links', () => {
    const single = injectCitationLinks('Invariant holds [Source: CSE 2231, Lecture 4].');
    assert.equal(
      single,
      'Invariant holds [Source: CSE 2231, Lecture 4](#aranya-cite:CSE%202231%2C%20Lecture%204).'
    );

    const semiWithPrefix = injectCitationLinks('Compare approaches [Source: Alpha Notes; Source: Beta Paper].');
    assert.equal(
      semiWithPrefix,
      'Compare approaches [Source: Alpha Notes](#aranya-cite:Alpha%20Notes) [Source: Beta Paper](#aranya-cite:Beta%20Paper).'
    );

    const commaWithPrefix = injectCitationLinks('See [Source: Paper A, Source: Paper B] for proofs.');
    assert.equal(
      commaWithPrefix,
      'See [Source: Paper A](#aranya-cite:Paper%20A) [Source: Paper B](#aranya-cite:Paper%20B) for proofs.'
    );

    const semiWithoutPrefix = injectCitationLinks('Synthesized from [Source: Doc One; Doc Two].');
    assert.equal(
      semiWithoutPrefix,
      'Synthesized from [Source: Doc One](#aranya-cite:Doc%20One) [Source: Doc Two](#aranya-cite:Doc%20Two).'
    );
  });

  it('leaves code blocks, inline code, math blocks, and existing links untouched', () => {
    const input = [
      'Inline code `[Source: Ignore Code]` and existing [Source: Already Linked](#aranya-cite:Already%20Linked).',
      '',
      'Math inline $x = [Source: Not A Citation]$ and block:',
      '$$',
      'f(x) = [Source: Math Array]',
      '$$',
      '',
      '```ts',
      'const cite = "[Source: Fenced Code]";',
      '```',
      '',
      '~~~md',
      '[Source: Tilde Fence]',
      '~~~',
      '',
      'Real claim [Source: Real Note].',
    ].join('\n');

    const out = injectCitationLinks(input);
    assert.ok(out.includes('`[Source: Ignore Code]`'));
    assert.ok(out.includes('[Source: Already Linked](#aranya-cite:Already%20Linked)'));
    assert.ok(!out.includes('[[Source: Already Linked]'));
    assert.ok(out.includes('$x = [Source: Not A Citation]$'));
    assert.ok(out.includes('f(x) = [Source: Math Array]'));
    assert.ok(out.includes('const cite = "[Source: Fenced Code]";'));
    assert.ok(out.includes('[Source: Tilde Fence]'));
    assert.ok(out.includes('Real claim [Source: Real Note](#aranya-cite:Real%20Note).'));

    const currency = injectCitationLinks('Budget went from $10 [Source: Econ Notes] to $20.');
    assert.equal(currency, 'Budget went from $10 [Source: Econ Notes](#aranya-cite:Econ%20Notes) to $20.');
  });
});

function makeSource(overrides: Partial<NotebookSource>): NotebookSource {
  return {
    id: 'src_1',
    kind: 'note',
    title: 'CSE 2331 Lecture 5 — Heaps',
    content: 'Default content',
    enabled: true,
    ...overrides,
  };
}

describe('findMatchingSourceExcerpt', () => {
  it('fuzzy-matches citedTitle and returns the best passage matching claimContext', () => {
    const sources: NotebookSource[] = [
      makeSource({
        id: 'src_1',
        title: 'CSE 2331 · Lecture 5: Binary Heaps & Priority Queues',
        content: [
          'Introduction to priority queues and array-backed binary trees.',
          '',
          'Build-Max-Heap runs in O(n) linear time because most nodes are near the leaves and siftDown does O(h) work weighted by height.',
          '',
          'Heapsort repeatedly extracts the maximum element in O(n log n) worst-case time.',
        ].join('\n'),
      }),
      makeSource({
        id: 'src_2',
        title: 'Atman Philosophy Notes',
        content: 'Neti neti subtracts the non-essential.',
      }),
    ];

    const match = findMatchingSourceExcerpt(
      sources,
      'Lecture 5 Binary Heaps',
      'Why does Build-Max-Heap run in O(n) linear time?'
    );

    assert.ok(match.source);
    assert.equal(match.source.id, 'src_1');
    assert.ok(match.excerpt.includes('Build-Max-Heap runs in O(n) linear time'));
  });

  it('returns opening excerpt when claimContext is omitted and null when no source matches', () => {
    const sources: NotebookSource[] = [
      makeSource({
        id: 'src_1',
        title: 'Graph Algorithms',
        content: 'Breadth-first search explores vertices layer by layer using a FIFO queue.',
      }),
    ];

    const exact = findMatchingSourceExcerpt(sources, 'graph algorithms');
    assert.equal(exact.source?.id, 'src_1');
    assert.ok(exact.excerpt.includes('Breadth-first search'));

    const missing = findMatchingSourceExcerpt(sources, 'Quantum Field Theory');
    assert.equal(missing.source, null);
    assert.equal(missing.excerpt, '');
  });
});
