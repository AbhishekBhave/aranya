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
});
