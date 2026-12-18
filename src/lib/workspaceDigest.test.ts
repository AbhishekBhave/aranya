import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type {
  CourseItem,
  DailyLog,
  FocusBlock,
  GoalItem,
  LifeLesson,
  NoteItem,
  ProjectItem,
  TaskItem,
} from '../types/aranya';
import { buildWorkspaceKnowledgeDigest, searchWorkspaceDigest } from './workspaceDigest.ts';

describe('buildWorkspaceKnowledgeDigest', () => {
  it('builds a compact digest with 600-char lessons, note headings + 900-char excerpts, and last 10 daily logs', () => {
    const tasks: TaskItem[] = [
      {
        id: 't_sankalpa',
        ownerId: 'u1',
        title: 'Finish Lab 4 Proofs',
        status: 'todo',
        horizon: 'today',
        pillar: 'Vidya',
        focusMinutesLogged: 45,
      },
      {
        id: 't_done',
        ownerId: 'u1',
        title: 'Completed Errand',
        status: 'done',
        horizon: 'today',
        pillar: 'Sanga',
        focusMinutesLogged: 0,
      },
    ];

    const focusBlocks: FocusBlock[] = [
      {
        id: 'fb_1',
        ownerId: 'u1',
        title: 'Deep Work: Karma Build',
        dateKey: '2026-12-18',
        startTime: '09:00',
        durationMins: 90,
        status: 'scheduled',
        linkedProjectId: 'proj_1',
        resetBreakCompleted: false,
      },
    ];

    const goals: GoalItem[] = [
      {
        id: 'g_1',
        ownerId: 'u1',
        title: 'Ship Aranya 2.0',
        horizon: 'quarterly',
        pillar: 'Karma',
        status: 'active',
        targetFocusBlocks: 30,
        completedFocusBlocks: 12,
        milestones: [],
      },
    ];

    const courses: CourseItem[] = [
      {
        id: 'c_1',
        ownerId: 'u1',
        title: 'Foundations II',
        code: 'CSE 2331',
        kind: 'course',
        pillar: 'Vidya',
        studyMinutesLogged: 120,
        modules: [{ id: 'm_1', title: 'Asymptotics & Heaps', completed: true }],
      },
    ];

    const projects: ProjectItem[] = [
      {
        id: 'proj_1',
        ownerId: 'u1',
        title: 'Aranya Knowledge Engine',
        summary: 'Unify notes, SRS, and agentic synthesis.',
        status: 'active',
        pillar: 'Karma',
        linkedGoalId: 'g_1',
        focusMinutesLogged: 180,
        deliverables: [{ id: 'd_1', title: 'Digest builder', completed: true }],
      },
    ];

    const lifeLessons: LifeLesson[] = [
      {
        id: 'l_1',
        ownerId: 'u1',
        title: 'Ekagrata Principle',
        insight: 'X'.repeat(850),
        pillar: 'Atman',
        sourceKind: 'reflection',
        pinned: true,
        revisitIntervalDays: 30,
        nextRevisitAt: '2027-01-15',
      },
    ];

    const notes: NoteItem[] = [
      {
        id: 'n_1',
        ownerId: 'u1',
        title: 'Heaps & Priority Queues',
        collection: 'Course Notes',
        linkedCourseId: 'c_1',
        linkedProjectId: 'proj_1',
        content: [
          '# Overview',
          'Heaps store elements in a nearly complete binary tree.',
          '```ts',
          '# Not a heading inside code',
          '```',
          '## Build-Max-Heap Complexity',
          'Y'.repeat(1100),
        ].join('\n'),
        driveAttachments: [],
      },
    ];

    const dailyLogs: DailyLog[] = Array.from({ length: 14 }, (_, i) => ({
      id: `2026-12-${String(i + 1).padStart(2, '0')}`,
      ownerId: 'u1',
      dateKey: `2026-12-${String(i + 1).padStart(2, '0')}`,
      completedHabitIds: ['h1', 'h2'],
      eveningReflection: `Reflection day ${i + 1}`,
      gratitude: 'Health',
      sandhyaCompleted: true,
    }));

    const digest = buildWorkspaceKnowledgeDigest({
      sankalpaIds: ['t_sankalpa'],
      tasks,
      focusBlocks,
      goals,
      courses,
      projects,
      lifeLessons,
      notes,
      dailyLogs,
    });

    assert.equal(digest.sankalpas.length, 1);
    assert.equal(digest.sankalpas[0].id, 't_sankalpa');
    assert.equal(digest.openTasks.length, 1);
    assert.equal(digest.focusBlocks.length, 1);
    assert.equal(digest.goals.length, 1);
    assert.equal(digest.courses.length, 1);
    assert.equal(digest.projects.length, 1);

    assert.equal(digest.lifeLessons[0].insight.length, 600);
    assert.equal(digest.lifeLessons[0].sourceKind, 'reflection');

    assert.equal(digest.notes[0].courseId, 'c_1');
    assert.equal(digest.notes[0].projectId, 'proj_1');
    assert.deepEqual(digest.notes[0].headings, ['Overview', 'Build-Max-Heap Complexity']);
    assert.equal(digest.notes[0].excerpt.length, 900);

    assert.equal(digest.recentLogs.length, 10);
    assert.equal(digest.recentLogs[0].dateKey, '2026-12-14');
    assert.equal(digest.recentLogs[9].dateKey, '2026-12-05');
  });

  it('caps total serialized digest JSON strictly under 45 KB even with large note collections', () => {
    const hugeNotes: NoteItem[] = Array.from({ length: 120 }, (_, i) => ({
      id: `n_${i}`,
      ownerId: 'u1',
      title: `Long Note Number ${i}`,
      collection: 'Essays & Drafts',
      content: `# Heading ${i}\n${'word '.repeat(300)}`,
      driveAttachments: [],
    }));

    const hugeLessons: LifeLesson[] = Array.from({ length: 50 }, (_, i) => ({
      id: `l_${i}`,
      ownerId: 'u1',
      title: `Lesson ${i}`,
      insight: 'insight '.repeat(120),
      pillar: 'Atman',
      pinned: false,
      revisitIntervalDays: 30,
      nextRevisitAt: '2027-01-01',
    }));

    const digest = buildWorkspaceKnowledgeDigest({
      notes: hugeNotes,
      lifeLessons: hugeLessons,
    });

    const byteLength = new TextEncoder().encode(JSON.stringify(digest)).length;
    assert.ok(byteLength < 45 * 1024, `Expected < 45KB, got ${byteLength} bytes`);
  });
});

describe('searchWorkspaceDigest', () => {
  it('ranks matching records across notes, lessons, courses, projects, tasks, and logs and respects limit', () => {
    const digest = buildWorkspaceKnowledgeDigest({
      notes: [
        {
          id: 'n_dijkstra',
          ownerId: 'u1',
          title: 'Dijkstra Shortest Path Notes',
          collection: 'Course Notes',
          content: '# Relaxation\nDijkstra uses a min-heap priority queue for non-negative edge weights.',
          driveAttachments: [],
        },
        {
          id: 'n_cooking',
          ownerId: 'u1',
          title: 'Chai Recipe',
          collection: 'Essays & Drafts',
          content: 'Cardamom, ginger, and Assam tea leaves.',
          driveAttachments: [],
        },
      ],
      lifeLessons: [
        {
          id: 'l_focus',
          ownerId: 'u1',
          title: 'Priority Queue of Attention',
          insight: 'Treat daily Sankalpas as a strict priority queue rather than an unbounded backlog.',
          pillar: 'Atman',
          pinned: true,
          revisitIntervalDays: 30,
          nextRevisitAt: '2027-01-01',
        },
      ],
      courses: [
        {
          id: 'c_alg',
          ownerId: 'u1',
          title: 'Graph Algorithms',
          code: 'CSE 2331',
          kind: 'course',
          pillar: 'Vidya',
          studyMinutesLogged: 0,
          modules: [{ id: 'm1', title: 'Dijkstra & Bellman-Ford', completed: false }],
        },
      ],
      projects: [
        {
          id: 'p_route',
          ownerId: 'u1',
          title: 'Campus Route Planner',
          summary: 'A* and Dijkstra pathfinding visualizer',
          status: 'active',
          pillar: 'Karma',
          focusMinutesLogged: 60,
          deliverables: [{ id: 'd1', title: 'Priority queue heap benchmark', completed: false }],
        },
      ],
      tasks: [
        {
          id: 't_1',
          ownerId: 'u1',
          title: 'Review Dijkstra proof',
          status: 'todo',
          horizon: 'today',
          pillar: 'Vidya',
          focusMinutesLogged: 0,
        },
      ],
      dailyLogs: [
        {
          id: '2026-12-17',
          ownerId: 'u1',
          dateKey: '2026-12-17',
          completedHabitIds: ['h1'],
          eveningReflection: 'Studied Dijkstra shortest paths cleanly.',
          sandhyaCompleted: true,
        },
      ],
    });

    const hits = searchWorkspaceDigest(digest, 'Dijkstra priority queue', 4);
    assert.equal(hits.length, 4);
    assert.equal(hits[0].kind, 'note');
    assert.equal(hits[0].id, 'n_dijkstra');
    assert.ok(hits.some((h) => h.kind === 'project' && h.id === 'p_route'));
    assert.ok(!hits.some((h) => h.id === 'n_cooking'));

    assert.deepEqual(searchWorkspaceDigest(digest, '   '), []);
  });
});
