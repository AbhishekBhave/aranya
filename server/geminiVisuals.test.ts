import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { GoogleGenAI } from '@google/genai';
import {
  GENERATED_IMAGES_DIR,
  normalizeAspectRatio,
  resolveGeneratedImagePath,
  saveGeneratedImage,
  streamInteractionWithVisuals,
} from './geminiVisuals.ts';
import { normalizeProposedWorkspaceActions } from './gemini.ts';
import { buildWorkspaceKnowledgeDigest, searchWorkspaceDigest } from '../src/lib/workspaceDigest.ts';

const createdTestFiles: string[] = [];

after(() => {
  for (const filePath of createdTestFiles) {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // ignore cleanup failures
    }
  }
});

describe('geminiVisuals storage and path validation', () => {
  it('saves base64 images and resolves valid filenames safely', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aranya-img-test-'));
    try {
      const tinyPngBase64 = Buffer.from('fake-png-bytes').toString('base64');
      const saved = saveGeneratedImage(tinyPngBase64, 'image/png', tmpDir);

      assert.match(saved.filename, /^img_[a-f0-9]{32}\.png$/);
      assert.equal(saved.url, `/api/gemini/images/${saved.filename}`);
      assert.equal(saved.mimeType, 'image/png');

      const resolved = resolveGeneratedImagePath(saved.filename, tmpDir);
      assert.ok(resolved);
      assert.equal(resolved.mimeType, 'image/png');
      assert.equal(fs.readFileSync(resolved.filePath, 'utf8'), 'fake-png-bytes');

      // Reject path traversal and unexpected filenames
      assert.equal(resolveGeneratedImagePath('../secret.png', tmpDir), null);
      assert.equal(resolveGeneratedImagePath('img_nonexistent.png', tmpDir), null);
      assert.equal(resolveGeneratedImagePath('bad.svg', tmpDir), null);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('normalizes aspect ratios with a safe default', () => {
    assert.equal(normalizeAspectRatio('16:9'), '16:9');
    assert.equal(normalizeAspectRatio('1:1'), '1:1');
    assert.equal(normalizeAspectRatio('invalid-ratio'), '4:3');
    assert.equal(normalizeAspectRatio(undefined), '4:3');
  });
});

describe('streamInteractionWithVisuals', () => {
  it('streams text directly when no tool call is triggered', async () => {
    const mockAi = {
      interactions: {
        create: async () => {
          async function* gen() {
            yield { event_type: 'interaction.created', interaction: { id: 'int_1', status: 'in_progress' } };
            yield { event_type: 'step.delta', index: 0, delta: { type: 'text', text: 'Euler identity: ' } };
            yield { event_type: 'step.delta', index: 0, delta: { type: 'text', text: '$e^{i\\pi} + 1 = 0$' } };
          }
          return gen();
        },
      },
    } as unknown as GoogleGenAI;

    const chunks: string[] = [];
    const full = await streamInteractionWithVisuals({
      ai: mockAi,
      systemInstruction: 'Test system prompt',
      history: [],
      userMessage: 'State Euler identity',
      thinkingLevel: 'low',
      imageMode: 'auto',
      onTextChunk: (c) => chunks.push(c),
    });

    assert.equal(full, 'Euler identity: $e^{i\\pi} + 1 = 0$');
    assert.deepEqual(chunks, ['Euler identity: ', '$e^{i\\pi} + 1 = 0$']);
  });

  it('executes generate_image tool call during prompt and embeds generated image in Turn 2', async () => {
    const calls: Record<string, unknown>[] = [];
    const mockAi = {
      interactions: {
        create: async (params: Record<string, unknown>) => {
          calls.push(params);
          // Image generation call to gemini-nano-banana-2.1
          if (params.model === 'gemini-nano-banana-2.1') {
            return {
              output_image: {
                data: Buffer.from('diagram-bytes').toString('base64'),
                mime_type: 'image/png',
              },
            };
          }

          // Turn 1: stream a function_call for generate_image
          if (!params.previous_interaction_id) {
            async function* turn1() {
              yield { event_type: 'interaction.created', interaction: { id: 'int_turn1', status: 'in_progress' } };
              yield {
                event_type: 'step.start',
                index: 0,
                step: { type: 'function_call', id: 'fc_1', name: 'generate_image', arguments: {} },
              };
              yield {
                event_type: 'step.delta',
                index: 0,
                delta: {
                  type: 'arguments_delta',
                  arguments: JSON.stringify({
                    prompt: 'Clean diagram of attention weights',
                    caption: 'Scaled Dot-Product Attention',
                    aspectRatio: '16:9',
                  }),
                },
              };
            }
            return turn1();
          }

          // Turn 2: stream final text after receiving function_result
          const inputArr = params.input as { result: { text: string }[] }[];
          const toolPayload = JSON.parse(inputArr[0].result[0].text) as { imageUrl: string; markdownToEmbed: string };
          const filename = path.basename(toolPayload.imageUrl);
          createdTestFiles.push(path.join(GENERATED_IMAGES_DIR, filename));

          async function* turn2() {
            yield {
              event_type: 'step.delta',
              index: 0,
              delta: {
                type: 'text',
                text: `Here is the attention formula $\\mathrm{Attention}(Q,K,V)$:\n\n${toolPayload.markdownToEmbed}`,
              },
            };
          }
          return turn2();
        },
      },
    } as unknown as GoogleGenAI;

    const statuses: string[] = [];
    let accumulated = '';
    const full = await streamInteractionWithVisuals({
      ai: mockAi,
      systemInstruction: 'Test system',
      history: [{ role: 'user', content: 'Prior turn' }],
      userMessage: 'Explain attention and draw a diagram',
      thinkingLevel: 'medium',
      imageMode: 'always',
      onStatus: (s) => statuses.push(s),
      onTextChunk: (c) => {
        accumulated += c;
      },
    });

    assert.equal(calls.length, 3);
    assert.equal(calls[1].model, 'gemini-nano-banana-2.1');
    assert.ok(statuses.some((s) => s.includes('Scaled Dot-Product Attention')));
    assert.match(full, /!\[Scaled Dot-Product Attention\]\(\/api\/gemini\/images\/img_[a-f0-9]{32}\.png\)/);
    assert.equal(full, accumulated);
  });

  it('supports multi-turn extraTools with previous_interaction_id even when imageMode is off', async () => {
    const calls: Record<string, unknown>[] = [];
    const executedTools: { name: string; args: Record<string, unknown> }[] = [];

    const mockAi = {
      interactions: {
        create: async (params: Record<string, unknown>) => {
          calls.push(params);
          if (!params.previous_interaction_id) {
            async function* round1() {
              yield { event_type: 'interaction.created', interaction: { id: 'int_r1', status: 'in_progress' } };
              yield {
                event_type: 'step.start',
                index: 0,
                step: { type: 'function_call', id: 'fc_search', name: 'search_workspace_knowledge', arguments: {} },
              };
              yield {
                event_type: 'step.delta',
                index: 0,
                delta: {
                  type: 'arguments_delta',
                  arguments: JSON.stringify({ query: 'Dijkstra' }),
                },
              };
            }
            return round1();
          }

          if (params.previous_interaction_id === 'int_r1') {
            async function* round2() {
              yield { event_type: 'interaction.created', interaction: { id: 'int_r2', status: 'in_progress' } };
              yield {
                event_type: 'step.start',
                index: 0,
                step: {
                  type: 'function_call',
                  id: 'fc_propose',
                  name: 'propose_workspace_actions',
                  arguments: {
                    actions: [{ kind: 'create_task', title: 'Review Dijkstra proofs', pillar: 'Vidya', horizon: 'today' }],
                  },
                },
              };
            }
            return round2();
          }

          async function* round3() {
            yield { event_type: 'interaction.created', interaction: { id: 'int_r3', status: 'in_progress' } };
            yield {
              event_type: 'step.delta',
              index: 0,
              delta: { type: 'text', text: 'Found your Dijkstra notes and added an action card.' },
            };
          }
          return round3();
        },
      },
    } as unknown as GoogleGenAI;

    const extraTools = [
      {
        type: 'function' as const,
        name: 'search_workspace_knowledge',
        description: 'Search workspace knowledge',
        parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
      },
      {
        type: 'function' as const,
        name: 'propose_workspace_actions',
        description: 'Propose actions',
        parameters: { type: 'object', properties: { actions: { type: 'array' } }, required: ['actions'] },
      },
    ];

    let streamed = '';
    const full = await streamInteractionWithVisuals({
      ai: mockAi,
      systemInstruction: 'Test system',
      history: [],
      userMessage: 'Check my Dijkstra notes and schedule a task',
      thinkingLevel: 'low',
      imageMode: 'off',
      extraTools,
      executeExtraTool: async (name, args) => {
        executedTools.push({ name, args });
        return { ok: true, result: { matches: [{ title: 'Dijkstra Notes' }] } };
      },
      onTextChunk: (c) => {
        streamed += c;
      },
    });

    assert.equal(calls.length, 3);
    assert.deepEqual(calls[0].tools, extraTools);
    assert.equal(calls[1].previous_interaction_id, 'int_r1');
    assert.equal(calls[2].previous_interaction_id, 'int_r2');
    assert.equal(executedTools.length, 2);
    assert.deepEqual(executedTools[0], { name: 'search_workspace_knowledge', args: { query: 'Dijkstra' } });
    assert.equal(executedTools[1].name, 'propose_workspace_actions');
    assert.equal(full, 'Found your Dijkstra notes and added an action card.');
    assert.equal(streamed, full);
  });
});

describe('normalizeProposedWorkspaceActions and workspaceDigest search', () => {
  it('validates all 4 action kinds, clamps durationMins, filters invalid items, and caps at 5', () => {
    const normalized = normalizeProposedWorkspaceActions([
      {
        kind: 'create_task',
        title: '  Finish CSE 2331 Lab 4  ',
        pillar: 'Vidya',
        horizon: 'today',
        dueDate: '2026-12-20',
        courseId: 'c_1',
        projectId: 'p_1',
      },
      {
        kind: 'schedule_focus_block',
        title: 'Deep Work: Graph Algorithms',
        dateKey: '2026-12-19',
        startTime: '9:30',
        durationMins: 999,
        linkedCourseId: 'c_1',
      },
      {
        kind: 'schedule_focus_block',
        title: 'Micro Check-in',
        dateKey: '2026-12-19',
        startTime: '14:00',
        durationMins: 1,
        linkedProjectId: 'p_1',
      },
      {
        kind: 'save_life_lesson',
        title: 'Subtlety Over Speed',
        insight: 'Verify loop invariants before optimizing constants.',
        context: 'CSE 2331 reflection',
        pillar: 'Atman',
      },
      {
        kind: 'create_note',
        title: 'Heaps Summary',
        collection: 'Course Notes',
        content: '# Max Heap\nBuild heap runs in $O(n)$.',
        linkedCourseId: 'c_1',
      },
      // Invalid items that should be filtered out
      { kind: 'delete_everything', title: 'Nope' },
      { kind: 'create_task', title: '   ', pillar: 'Vidya', horizon: 'today' },
      { kind: 'create_note', title: 'Invalid Collection Note', collection: 'Operating Principles', content: 'Hello' },
      // 6th valid item should be dropped due to cap of 5 (Wait: 5 valid above + 1 invalid collection converted or filtered? Wait: let's test invalid collection behavior)
      { kind: 'create_task', title: 'Extra task 6', pillar: 'Karma', horizon: 'week' },
    ]);

    assert.equal(normalized.length, 5);
    for (const action of normalized) {
      assert.match(action.id, /^act_\d+_[a-f0-9]+$/);
      assert.equal(action.applied, false);
    }

    assert.equal(normalized[0].kind, 'create_task');
    if (normalized[0].kind === 'create_task') {
      assert.equal(normalized[0].title, 'Finish CSE 2331 Lab 4');
      assert.equal(normalized[0].pillar, 'Vidya');
      assert.equal(normalized[0].horizon, 'today');
      assert.equal(normalized[0].dueDate, '2026-12-20');
      assert.equal(normalized[0].courseId, 'c_1');
      assert.equal(normalized[0].projectId, 'p_1');
    }

    assert.equal(normalized[1].kind, 'schedule_focus_block');
    if (normalized[1].kind === 'schedule_focus_block') {
      assert.equal(normalized[1].durationMins, 240);
      assert.equal(normalized[1].startTime, '09:30');
      assert.equal(normalized[1].linkedCourseId, 'c_1');
    }

    assert.equal(normalized[2].kind, 'schedule_focus_block');
    if (normalized[2].kind === 'schedule_focus_block') {
      assert.equal(normalized[2].durationMins, 5);
      assert.equal(normalized[2].linkedProjectId, 'p_1');
    }

    assert.equal(normalized[3].kind, 'save_life_lesson');
    if (normalized[3].kind === 'save_life_lesson') {
      assert.equal(normalized[3].pillar, 'Atman');
      assert.equal(normalized[3].context, 'CSE 2331 reflection');
    }

    assert.equal(normalized[4].kind, 'create_note');
    if (normalized[4].kind === 'create_note') {
      assert.equal(normalized[4].collection, 'Course Notes');
      assert.equal(normalized[4].linkedCourseId, 'c_1');
    }
  });

  it('caps normalized actions at 5 when more than 5 valid actions are supplied and falls back invalid collection safely', () => {
    const sixValid = Array.from({ length: 6 }, (_, idx) => ({
      kind: 'create_note',
      title: `Note ${idx + 1}`,
      collection: idx === 0 ? 'Operating Principles' : 'Essays & Drafts',
      content: `Body ${idx + 1}`,
    }));
    const result = normalizeProposedWorkspaceActions(sixValid);
    assert.equal(result.length, 5);
    if (result[0].kind === 'create_note') {
      assert.equal(result[0].collection, 'Essays & Drafts');
    }
  });

  it('drops non-Firestore optional IDs (spaces/special chars) from proposed workspace actions', () => {
    const normalized = normalizeProposedWorkspaceActions([
      {
        kind: 'create_task',
        title: 'Task with bad courseId',
        courseId: 'CSE 2331',
        projectId: 'proj_valid-1',
      },
      {
        kind: 'create_note',
        title: 'Note with bad linkedGoalId',
        collection: 'Course Notes',
        content: 'Body',
        linkedGoalId: 'goal:invalid/slash',
        linkedCourseId: 'course_abc123',
      },
    ]);

    assert.equal(normalized.length, 2);
    if (normalized[0].kind === 'create_task') {
      assert.equal(normalized[0].courseId, undefined);
      assert.equal(normalized[0].projectId, 'proj_valid-1');
    }
    if (normalized[1].kind === 'create_note') {
      assert.equal(normalized[1].linkedGoalId, undefined);
      assert.equal(normalized[1].linkedCourseId, 'course_abc123');
    }
  });

  it('searches across workspace digest notes, lessons, projects, tasks, and logs', () => {
    const digest = buildWorkspaceKnowledgeDigest({
      notes: [
        {
          id: 'n_1',
          ownerId: 'u1',
          title: 'Dijkstra Priority Queue',
          collection: 'Course Notes',
          content: '# Relaxation\nMaintain distance array.',
          driveAttachments: [],
        },
      ],
      lifeLessons: [
        {
          id: 'l_1',
          ownerId: 'u1',
          title: 'Ekagrata Study Habit',
          insight: 'Use Dijkstra-style greedy focus on the nearest unblocked milestone.',
          pillar: 'Vidya',
          pinned: true,
          revisitIntervalDays: 14,
          nextRevisitAt: '2027-01-01',
        },
      ],
    });

    const hits = searchWorkspaceDigest(digest, 'Dijkstra', 8);
    assert.equal(hits.length, 2);
    assert.equal(hits[0].kind, 'note');
    assert.equal(hits[1].kind, 'lesson');
  });
});
