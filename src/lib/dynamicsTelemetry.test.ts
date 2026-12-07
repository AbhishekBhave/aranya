import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeEventDurationMins } from '../components/dynamics/DrishtiCompass';
import { computeLessonFreshnessPct } from '../components/dynamics/VivekaContemplationDeck';
import { extractManuscriptTelemetry } from '../components/dynamics/ManuscriptSpine';
import {
  detectSlashCommandTrigger,
  extractUncheckedNoteActions,
  stampNoteActionsCompleted,
} from '../components/dynamics/NoteActionHarvester';
import {
  computeInstantBlurtAudit,
  extractInstantSelfTestQuestions,
  scheduleSrsReview,
  splitNotesIntoStudySections,
  type SrsFlashcard,
} from './activeRecallEngine';
import type { ExternalEvent, LifeLesson } from '../types/aranya';

describe('DrishtiCompass computeEventDurationMins', () => {
  it('returns 0 for all-day external events and caps long timed events at 240 mins', () => {
    const allDay: ExternalEvent = {
      id: 'ev1',
      source: 'google-calendar',
      title: 'Reading Day',
      startIso: '2026-12-03T00:00:00Z',
      endIso: '2026-12-04T00:00:00Z',
      allDay: true,
    };
    assert.equal(computeEventDurationMins(allDay), 0);

    const ninetyMin: ExternalEvent = {
      id: 'ev2',
      source: 'outlook-calendar',
      title: 'Distributed Systems Lecture',
      startIso: '2026-12-03T14:00:00Z',
      endIso: '2026-12-03T15:30:00Z',
    };
    assert.equal(computeEventDurationMins(ninetyMin), 90);

    const marathon: ExternalEvent = {
      id: 'ev3',
      source: 'canvas',
      title: 'Hackathon',
      startIso: '2026-12-03T09:00:00Z',
      endIso: '2026-12-03T18:00:00Z',
    };
    assert.equal(computeEventDurationMins(marathon), 240);
  });
});

describe('VivekaContemplationDeck computeLessonFreshnessPct', () => {
  it('returns 100% when due today or past due, and proportional progress before revisit date', () => {
    const dueLesson: LifeLesson = {
      id: 'l1',
      ownerId: 'u1',
      title: 'Neti Neti',
      insight: 'Subtract noise.',
      pillar: 'Atman',
      pinned: false,
      revisitIntervalDays: 30,
      nextRevisitAt: '2026-12-03',
    };
    assert.equal(computeLessonFreshnessPct(dueLesson, '2026-12-03'), 100);

    const halfwayLesson: LifeLesson = {
      ...dueLesson,
      id: 'l2',
      revisitIntervalDays: 30,
      nextRevisitAt: '2026-12-18',
    };
    assert.equal(computeLessonFreshnessPct(halfwayLesson, '2026-12-03'), 50);
  });
});

describe('ManuscriptSpine extractManuscriptTelemetry', () => {
  it('parses Markdown headings with character offsets and counts LaTeX equations', () => {
    const markdown = [
      '# Raft Consensus Overview',
      'Leader election uses $T_{election}$ timeouts.',
      '',
      '## Log Replication',
      '$$',
      '\\text{commitIndex} = \\max \\{ N \\}',
      '$$',
      '### Safety Invariant',
    ].join('\n');

    const { headings, equationCount, readMins } = extractManuscriptTelemetry(markdown);
    assert.equal(headings.length, 3);
    assert.equal(headings[0].level, 1);
    assert.equal(headings[0].text, 'Raft Consensus Overview');
    assert.equal(headings[1].level, 2);
    assert.equal(headings[1].text, 'Log Replication');
    assert.equal(headings[2].level, 3);
    assert.equal(headings[2].text, 'Safety Invariant');
    assert.equal(equationCount, 2);
    assert.equal(readMins, 1);
  });
});

describe('NoteActionHarvester action extraction, stamping, and slash trigger', () => {
  it('extracts unchecked tasks outside fenced code blocks and stamps promoted lines [x]', () => {
    const md = [
      '## Action Items',
      '- [ ] Benchmark Raft election timeout',
      '```markdown',
      '- [ ] Code block example that must be ignored',
      '```',
      '  * [ ] Email TA about homework 4',
      '- [x] Already finished item',
    ].join('\n');

    const actions = extractUncheckedNoteActions(md);
    assert.equal(actions.length, 2);
    assert.equal(actions[0].text, 'Benchmark Raft election timeout');
    assert.equal(actions[0].lineIndex, 1);
    assert.equal(actions[1].text, 'Email TA about homework 4');
    assert.equal(actions[1].lineIndex, 5);

    const stamped = stampNoteActionsCompleted(md, [1]);
    const remaining = extractUncheckedNoteActions(stamped);
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].text, 'Email TA about homework 4');
    assert.ok(stamped.includes('- [x] Benchmark Raft election timeout'));
  });

  it('triggers slash command only at line start and ignores mid-line URLs', () => {
    const text = 'Intro line\n/corn';
    const trig = detectSlashCommandTrigger(text, text.length);
    assert.deepEqual(trig, { query: 'corn', lineStart: 11, cursorEnd: 16 });

    const urlLine = 'See https://aranya.app/notes';
    assert.equal(detectSlashCommandTrigger(urlLine, urlLine.length), null);
  });
});

describe('activeRecallEngine sections, Blurt audit, Socratic questions, and SM-2 SRS', () => {
  const sampleNote = {
    id: 'n-hashing',
    title: '09-1-1.Hashing',
    content: [
      '# Hashing',
      '## Performance of `Set` (and `Map`)',
      '- How long does it take to execute each of the methods of `Set2`, which use a `Queue` as the data representation?',
      '- Assume that each call to a `Queue` kernel method executes in **constant time**.',
      '## `Standard` Methods',
      '- Each of `newInstance`, `clear`, and `transferFrom` takes constant time to execute.',
    ].join('\n'),
  };

  it('splits lecture notes by headings and harvests Socratic question bullets', () => {
    const sections = splitNotesIntoStudySections([sampleNote]);
    assert.equal(sections.length, 2);
    assert.ok(sections[0].heading.includes('Performance of'));
    assert.ok(sections[1].heading.includes('Standard'));

    const questions = extractInstantSelfTestQuestions([sampleNote]);
    assert.ok(questions.length >= 2);
    assert.ok(questions[0].prompt.endsWith('?'));
    assert.ok(questions[0].modelAnswer.includes('constant time'));
  });

  it('diffs recalled vs missed technical anchors on a closed-book Blurt', () => {
    const audit = computeInstantBlurtAudit(
      sampleNote.content,
      'Set2 uses a Queue representation where kernel calls run in constant time.'
    );
    assert.ok(audit.recalledConcepts.includes('constant time'));
    assert.ok(audit.recalledConcepts.includes('Set2'));
    assert.ok(audit.missedConcepts.includes('transferFrom'));
  });

  it('schedules Again cards for intra-session retry and grows Good/Easy intervals across days', () => {
    const baseCard: SrsFlashcard = {
      id: 'c1',
      front: 'Why use buckets?',
      back: 'Reduces search factor by bucket count.',
      topic: 'Hashing',
      repetitions: 1,
      intervalDays: 1,
      easeFactor: 2.5,
      nextDueMs: 0,
      lapses: 0,
    };

    const lapsed = scheduleSrsReview(baseCard, 'again', 1000);
    assert.equal(lapsed.requeueInSession, true);
    assert.equal(lapsed.updated.repetitions, 0);
    assert.equal(lapsed.updated.lapses, 1);

    const good = scheduleSrsReview(baseCard, 'good', 1000);
    assert.equal(good.requeueInSession, false);
    assert.equal(good.updated.intervalDays, 3);

    const nextGood = scheduleSrsReview(good.updated, 'good', 1000);
    assert.ok(nextGood.updated.intervalDays >= 7);
  });
});
