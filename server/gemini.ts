import crypto from 'crypto';
import express, { type Response } from 'express';
import { ThinkingLevel, Type } from '@google/genai';
import mammoth from 'mammoth';
import {
  ACTIVE_NOTE_COLLECTIONS,
  LIMITS,
  type ActiveNoteCollection,
  type LifePillar,
  type ProposedWorkspaceAction,
  type WorkspaceKnowledgeDigest,
} from '../src/types/aranya.ts';
import { searchWorkspaceDigest } from '../src/lib/workspaceDigest.ts';
import { requireFirebaseAuth, type AuthenticatedRequest } from './security.ts';
import { getGeminiClient } from './geminiClient.ts';
import { extractPdfNoteContent } from './pdfExtract.ts';
import {
  EQUATION_AND_VISUAL_GUIDELINES,
  GEMINI_TEXT_MODEL,
  generateGeminiImage,
  resolveGeneratedImagePath,
  streamInteractionWithVisuals,
  type ExtraToolDefinition,
  type ImageGenerationMode,
} from './geminiVisuals.ts';

const ARANYA_CHAT_SYSTEM_PROMPT = `You are Aranya's scholarly thinking companion inside a calm personal operating system designed around Ekagrata (single-pointed focus), Sankalpa (deliberate resolve), Nishkama Karma (process-anchored discipline), and Neti Neti (thoughtful subtraction).

Guidelines:
- Write with clarity, warmth, intellectual rigor, and brevity. Avoid hype, filler praise, or noisy bullet bloat.
- When workspace context (Sankalpas, tasks, upcoming deadlines, goals, courses) is provided, reference it concretely to help the user time-block, prioritize, break down coursework, or synthesize reflections.
- When workspace tools are available, always call \`search_workspace_knowledge\` to look up the user's notes, life lessons, courses, projects, tasks, and journal logs before guessing or assuming what they wrote.
- Whenever proposing concrete tasks, focus blocks, notes, or life lessons to save, call \`propose_workspace_actions\` so the user receives 1-click confirmation cards in the UI.
- Never fabricate deadlines or personal records that are not in the provided context.
- Format responses in clean Markdown.
- ${EQUATION_AND_VISUAL_GUIDELINES}`;

const VALID_PILLARS: readonly LifePillar[] = ['Vidya', 'Karma', 'Sharira', 'Sanga', 'Atman'];
const VALID_HORIZONS = new Set<'today' | 'week' | 'backlog'>(['today', 'week', 'backlog']);
const VALID_LESSON_SOURCES = new Set<'reflection' | 'book' | 'note' | 'experience'>([
  'reflection',
  'book',
  'note',
  'experience',
]);

function trimTo(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function normalizePillar(raw: unknown, fallback: LifePillar): LifePillar {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().toLowerCase();
  const matched = VALID_PILLARS.find((p) => p.toLowerCase() === cleaned);
  return matched ?? fallback;
}

function normalizeDateKey(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  return match ? match[1] : undefined;
}

function normalizeStartTime(raw: unknown): string {
  if (typeof raw !== 'string') return '09:00';
  const match = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!match) return '09:00';
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return '09:00';
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function normalizeDurationMins(raw: unknown): number {
  const numeric = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isFinite(numeric)) return 45;
  return Math.max(5, Math.min(240, Math.round(numeric)));
}

const VALID_OPTIONAL_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function normalizeOptionalId(raw: unknown): string | undefined {
  const cleaned = trimTo(raw, 128);
  return VALID_OPTIONAL_ID_RE.test(cleaned) ? cleaned : undefined;
}

function normalizeCollection(raw: unknown): ActiveNoteCollection {
  if (typeof raw === 'string') {
    const trimmed = raw.trim() as ActiveNoteCollection;
    if (ACTIVE_NOTE_COLLECTIONS.includes(trimmed)) {
      return trimmed;
    }
  }
  return 'Essays & Drafts';
}

/**
 * Validates and normalizes 1-5 AI-proposed workspace actions across the four
 * supported action kinds, clamping durations and stripping invalid entries.
 */
export function normalizeProposedWorkspaceActions(rawActions: unknown): ProposedWorkspaceAction[] {
  if (!Array.isArray(rawActions)) return [];

  const normalized: ProposedWorkspaceAction[] = [];

  for (const item of rawActions) {
    if (normalized.length >= 5) break;
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;

    const record = item as Record<string, unknown>;
    const idx = normalized.length;
    const id = `act_${idx}_${crypto.randomBytes(4).toString('hex')}`;

    if (record.kind === 'create_task') {
      const title = trimTo(record.title, LIMITS.TASK_TITLE_MAX);
      if (!title) continue;
      const horizon =
        typeof record.horizon === 'string' && VALID_HORIZONS.has(record.horizon as 'today' | 'week' | 'backlog')
          ? (record.horizon as 'today' | 'week' | 'backlog')
          : 'today';
      const notes = trimTo(record.notes, LIMITS.TASK_NOTES_MAX);
      const dueDate = normalizeDateKey(record.dueDate);
      const goalId = normalizeOptionalId(record.goalId);
      const courseId = normalizeOptionalId(record.courseId);
      const projectId = normalizeOptionalId(record.projectId);

      normalized.push({
        id,
        kind: 'create_task',
        title,
        pillar: normalizePillar(record.pillar, 'Vidya'),
        horizon,
        ...(notes ? { notes } : {}),
        ...(dueDate ? { dueDate } : {}),
        ...(goalId ? { goalId } : {}),
        ...(courseId ? { courseId } : {}),
        ...(projectId ? { projectId } : {}),
        applied: false,
      });
      continue;
    }

    if (record.kind === 'schedule_focus_block') {
      const title = trimTo(record.title, LIMITS.BLOCK_TITLE_MAX);
      if (!title) continue;
      const dateKey = normalizeDateKey(record.dateKey) || new Date().toISOString().slice(0, 10);
      const linkedTaskId = normalizeOptionalId(record.linkedTaskId);
      const linkedGoalId = normalizeOptionalId(record.linkedGoalId);
      const linkedCourseId = normalizeOptionalId(record.linkedCourseId);
      const linkedProjectId = normalizeOptionalId(record.linkedProjectId);

      normalized.push({
        id,
        kind: 'schedule_focus_block',
        title,
        dateKey,
        startTime: normalizeStartTime(record.startTime),
        durationMins: normalizeDurationMins(record.durationMins),
        ...(linkedTaskId ? { linkedTaskId } : {}),
        ...(linkedGoalId ? { linkedGoalId } : {}),
        ...(linkedCourseId ? { linkedCourseId } : {}),
        ...(linkedProjectId ? { linkedProjectId } : {}),
        applied: false,
      });
      continue;
    }

    if (record.kind === 'save_life_lesson') {
      const title = trimTo(record.title, LIMITS.LESSON_TITLE_MAX);
      const insight = trimTo(record.insight, LIMITS.LESSON_INSIGHT_MAX);
      if (!title || !insight) continue;
      const context = trimTo(record.context, LIMITS.LESSON_CONTEXT_MAX);
      const sourceKind =
        typeof record.sourceKind === 'string' &&
        VALID_LESSON_SOURCES.has(record.sourceKind as 'reflection' | 'book' | 'note' | 'experience')
          ? (record.sourceKind as 'reflection' | 'book' | 'note' | 'experience')
          : undefined;

      normalized.push({
        id,
        kind: 'save_life_lesson',
        title,
        insight,
        pillar: normalizePillar(record.pillar, 'Atman'),
        ...(context ? { context } : {}),
        ...(sourceKind ? { sourceKind } : {}),
        applied: false,
      });
      continue;
    }

    if (record.kind === 'create_note') {
      const title = trimTo(record.title, LIMITS.NOTE_TITLE_MAX);
      const content = trimTo(record.content, LIMITS.NOTE_CONTENT_MAX);
      if (!title || !content) continue;
      const linkedCourseId = normalizeOptionalId(record.linkedCourseId);
      const linkedModuleId = normalizeOptionalId(record.linkedModuleId);
      const linkedGoalId = normalizeOptionalId(record.linkedGoalId);
      const linkedProjectId = normalizeOptionalId(record.linkedProjectId);

      normalized.push({
        id,
        kind: 'create_note',
        title,
        collection: normalizeCollection(record.collection),
        content,
        ...(linkedCourseId ? { linkedCourseId } : {}),
        ...(linkedModuleId ? { linkedModuleId } : {}),
        ...(linkedGoalId ? { linkedGoalId } : {}),
        ...(linkedProjectId ? { linkedProjectId } : {}),
        applied: false,
      });
    }
  }

  return normalized;
}

const WORKSPACE_EXTRA_TOOLS: ExtraToolDefinition[] = [
  {
    type: 'function',
    name: 'search_workspace_knowledge',
    description:
      'Search the user\'s Aranya workspace knowledge digest across Notes, Life Lessons, Courses, Projects, Tasks, Goals, and recent Journal logs. Call this before guessing what the user wrote.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query (keywords, course code, project title, or concept).',
        },
      },
      required: ['query'],
    },
  },
  {
    type: 'function',
    name: 'propose_workspace_actions',
    description:
      'Propose 1 to 5 concrete workspace actions (create_task, schedule_focus_block, save_life_lesson, create_note) rendered as 1-click confirmation cards in the UI.',
    parameters: {
      type: 'object',
      properties: {
        actions: {
          type: 'array',
          description: 'Array of 1 to 5 structured workspace action objects.',
          items: {
            type: 'object',
            properties: {
              kind: {
                type: 'string',
                enum: ['create_task', 'schedule_focus_block', 'save_life_lesson', 'create_note'],
              },
              title: { type: 'string' },
              pillar: { type: 'string', enum: ['Vidya', 'Karma', 'Sharira', 'Sanga', 'Atman'] },
              horizon: { type: 'string', enum: ['today', 'week', 'backlog'] },
              dueDate: { type: 'string', description: 'Optional YYYY-MM-DD date' },
              dateKey: { type: 'string', description: 'YYYY-MM-DD for focus block' },
              startTime: { type: 'string', description: 'HH:MM 24-hour time e.g. 09:00' },
              durationMins: { type: 'integer', description: '5 to 240 minutes' },
              insight: { type: 'string', description: 'Core insight for save_life_lesson' },
              context: { type: 'string', description: 'Optional context for save_life_lesson' },
              collection: {
                type: 'string',
                enum: ['Course Notes', 'Ventures & Work', 'Essays & Drafts', 'Meetings'],
                description: 'Note collection for create_note',
              },
              content: { type: 'string', description: 'Markdown content for create_note' },
              courseId: { type: 'string' },
              projectId: { type: 'string' },
              linkedCourseId: { type: 'string' },
              linkedProjectId: { type: 'string' },
            },
            required: ['kind', 'title'],
          },
        },
      },
      required: ['actions'],
    },
  },
];

function sanitizeWorkspaceDigest(raw: WorkspaceKnowledgeDigest): WorkspaceKnowledgeDigest {
  return {
    generatedAtIso: typeof raw.generatedAtIso === 'string' ? raw.generatedAtIso : new Date().toISOString(),
    sankalpas: Array.isArray(raw.sankalpas) ? raw.sankalpas : [],
    openTasks: Array.isArray(raw.openTasks) ? raw.openTasks : [],
    focusBlocks: Array.isArray(raw.focusBlocks) ? raw.focusBlocks : [],
    goals: Array.isArray(raw.goals) ? raw.goals : [],
    courses: Array.isArray(raw.courses) ? raw.courses : [],
    projects: Array.isArray(raw.projects) ? raw.projects : [],
    lifeLessons: Array.isArray(raw.lifeLessons) ? raw.lifeLessons : [],
    notes: Array.isArray(raw.notes) ? raw.notes : [],
    recentLogs: Array.isArray(raw.recentLogs) ? raw.recentLogs : [],
  };
}

function parseImageMode(raw: unknown): ImageGenerationMode {
  if (raw === 'always' || raw === 'off' || raw === 'auto') return raw;
  return 'auto';
}

export function createGeminiRouter() {
  const router = express.Router();

  // --- Serve Persisted Gemini Generated Images ---
  router.get('/api/gemini/images/:filename', (req, res) => {
    const resolved = resolveGeneratedImagePath(req.params.filename);
    if (!resolved) {
      res.status(404).json({ error: 'Image not found' });
      return;
    }
    res.setHeader('Content-Type', resolved.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolved.filePath);
  });

  // --- Direct Image Generation Endpoint ---
  router.post(
    '/api/gemini/image',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
        return;
      }

      const { prompt, aspectRatio, caption } = req.body as {
        prompt?: string;
        aspectRatio?: string;
        caption?: string;
      };

      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'Image prompt is required.' });
        return;
      }

      try {
        const result = await generateGeminiImage(ai, {
          prompt,
          aspectRatio,
          caption,
        });
        res.json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Image generation failed';
        res.status(502).json({ error: msg });
      }
    }
  );

  // --- Streaming Workspace Chat (SSE + Automatic Visuals) ---
  router.post(
    '/api/gemini/chat',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
        return;
      }

      const { history, message, workspaceContext, workspaceDigest, imageMode } = req.body as {
        history?: { role: 'user' | 'assistant'; content: string }[];
        message?: string;
        workspaceContext?: string;
        workspaceDigest?: WorkspaceKnowledgeDigest;
        imageMode?: ImageGenerationMode;
      };

      if (!message || typeof message !== 'string' || message.trim().length === 0) {
        res.status(400).json({ error: 'Message is required.' });
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');

      let clientClosed = false;
      req.on('close', () => {
        clientClosed = true;
      });

      try {
        const systemInstruction = workspaceContext
          ? `${ARANYA_CHAT_SYSTEM_PROMPT}\n\nCurrent Workspace Snapshot:\n${workspaceContext.slice(0, 8000)}`
          : ARANYA_CHAT_SYSTEM_PROMPT;

        const rawHistory: unknown[] = Array.isArray(history) ? history : [];
        const formattedHistory = rawHistory
          .slice(-16)
          .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
          .map((m) => ({
            role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
            content: typeof m.content === 'string' ? m.content.slice(0, 4000) : '',
          }));

        const hasDigest = Boolean(
          workspaceDigest && typeof workspaceDigest === 'object' && !Array.isArray(workspaceDigest)
        );
        const safeDigest = hasDigest && workspaceDigest ? sanitizeWorkspaceDigest(workspaceDigest) : null;

        await streamInteractionWithVisuals({
          ai,
          systemInstruction,
          history: formattedHistory,
          userMessage: message.slice(0, 6000),
          thinkingLevel: 'low',
          imageMode: parseImageMode(imageMode),
          isAborted: () => clientClosed,
          ...(safeDigest
            ? {
                extraTools: WORKSPACE_EXTRA_TOOLS,
                executeExtraTool: async (name, args) => {
                  if (name === 'search_workspace_knowledge') {
                    const query = typeof args.query === 'string' ? args.query : '';
                    const matches = searchWorkspaceDigest(safeDigest, query, 8);
                    return {
                      ok: true,
                      result: {
                        query,
                        matchCount: matches.length,
                        matches,
                      },
                    };
                  }

                  if (name === 'propose_workspace_actions') {
                    const proposedActions = normalizeProposedWorkspaceActions(args.actions);
                    if (proposedActions.length === 0) {
                      return {
                        ok: false,
                        result: {
                          ok: false,
                          presentedCount: 0,
                          error: 'No valid actions supplied.',
                        },
                      };
                    }
                    if (!clientClosed) {
                      res.write(`data: ${JSON.stringify({ proposedActions })}\n\n`);
                    }
                    return {
                      ok: true,
                      result: {
                        ok: true,
                        presentedCount: proposedActions.length,
                        note: 'Confirmation cards displayed to user in UI.',
                      },
                    };
                  }

                  return { ok: false, result: { error: `Unknown tool: ${name}` } };
                },
              }
            : {}),
          onStatus: (status) => {
            if (!clientClosed) {
              res.write(`data: ${JSON.stringify({ status })}\n\n`);
            }
          },
          onTextChunk: (text) => {
            if (!clientClosed) {
              res.write(`data: ${JSON.stringify({ chunk: text })}\n\n`);
            }
          },
        });

        if (!clientClosed) {
          res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
          res.end();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gemini chat failed';
        if (!clientClosed) {
          res.write(`data: ${JSON.stringify({ error: msg })}\n\n`);
          res.end();
        }
      }
    }
  );

  // --- Grounded Research Notebook Q&A (SSE + Equations & Automatic Visuals) ---
  router.post(
    '/api/gemini/notebook/query',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
        return;
      }

      const { notebookTitle, sources, history, question, imageMode } = req.body as {
        notebookTitle?: string;
        sources?: { title: string; kind: string; content: string }[];
        history?: { role: 'user' | 'assistant'; content: string }[];
        question?: string;
        imageMode?: ImageGenerationMode;
      };

      if (!question || typeof question !== 'string' || !question.trim()) {
        res.status(400).json({ error: 'Question is required.' });
        return;
      }

      const activeSources = (sources || []).slice(0, 20);
      if (activeSources.length === 0) {
        res.status(400).json({ error: 'Select at least one source in this notebook first.' });
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');

      let clientClosed = false;
      req.on('close', () => {
        clientClosed = true;
      });

      try {
        const sourceBlock = activeSources
          .map(
            (s, idx) =>
              `=== SOURCE ${idx + 1}: ${s.title} (${s.kind}) ===\n${s.content.slice(0, 6000)}`
          )
          .join('\n\n');

        const systemInstruction = `You are Aranya's grounded Research Notebook assistant for the notebook "${(
          notebookTitle || 'Study Notebook'
        ).slice(0, 120)}".
Answer strictly using the provided Sources below. Whenever you state a claim, definition, equation, or synthesis drawn from a source, cite it inline using [Source: <Exact Source Title>].
If the provided sources do not contain enough information to answer part of the question, state clearly what is missing rather than inventing facts.

${EQUATION_AND_VISUAL_GUIDELINES}

${sourceBlock}`;

        const formattedHistory = (history || []).slice(-10).map((m) => ({
          role: m.role,
          content: m.content.slice(0, 3000),
        }));

        await streamInteractionWithVisuals({
          ai,
          systemInstruction,
          history: formattedHistory,
          userMessage: question.slice(0, 4000),
          thinkingLevel: 'medium',
          imageMode: parseImageMode(imageMode),
          isAborted: () => clientClosed,
          onStatus: (status) => {
            if (!clientClosed) {
              res.write(`data: ${JSON.stringify({ status })}\n\n`);
            }
          },
          onTextChunk: (text) => {
            if (!clientClosed) {
              res.write(`data: ${JSON.stringify({ chunk: text })}\n\n`);
            }
          },
        });

        if (!clientClosed) {
          res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
          res.end();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Notebook query failed';
        if (!clientClosed) {
          res.write(`data: ${JSON.stringify({ error: msg })}\n\n`);
          res.end();
        }
      }
    }
  );

  // --- Grounded Notebook Studio Generators (Study Guide, Briefing Outline, Flashcards, Visual Diagram) ---
  router.post(
    '/api/gemini/notebook/studio',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
        return;
      }

      const { notebookTitle, kind, sources } = req.body as {
        notebookTitle?: string;
        kind?: 'study-guide' | 'briefing-outline' | 'flashcards' | 'visual-diagram';
        sources?: { title: string; kind: string; content: string }[];
      };

      const activeSources = (sources || []).slice(0, 20);
      if (activeSources.length === 0) {
        res.status(400).json({ error: 'Enable at least one notebook source to synthesize.' });
        return;
      }

      const safeTitle = trimTo(notebookTitle, 120) || 'Notebook';
      const sourceBlock = activeSources
        .map(
          (s, idx) =>
            `=== SOURCE ${idx + 1}: ${s.title} (${s.kind}) ===\n${s.content.slice(0, 6000)}`
        )
        .join('\n\n');

      try {
        if (kind === 'visual-diagram') {
          const planResponse = await ai.models.generateContent({
            model: GEMINI_TEXT_MODEL,
            contents: `Design a clear, grounded visual concept diagram or scientific illustration summarizing the core architecture, process, or mathematical relationships in these sources for "${safeTitle}".\n\n${sourceBlock}`,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: {
                    type: Type.STRING,
                    description: 'Concise visual diagram title (max 80 chars)',
                  },
                  caption: {
                    type: Type.STRING,
                    description: 'One-sentence caption describing the diagram',
                  },
                  aspectRatio: {
                    type: Type.STRING,
                    description: 'One of 16:9, 4:3, or 1:1',
                  },
                  imagePrompt: {
                    type: Type.STRING,
                    description:
                      'Detailed prompt for Gemini image generation: clean editorial academic diagram on warm off-white paper (#FFFDF9), crisp sans-serif labels, forest green (#2D4A3E) and terracotta (#A84B2F) accents, arrows and grouped nodes showing exact concepts/equations from the sources.',
                  },
                  summaryMarkdown: {
                    type: Type.STRING,
                    description:
                      'Concise Markdown legend explaining the diagram components, key LaTeX equations ($...$ / $$...$$), and [Source: <Title>] citations.',
                  },
                },
                required: ['title', 'caption', 'imagePrompt', 'summaryMarkdown'],
              },
            },
          });

          const parsed = JSON.parse((planResponse.text ?? '{}').trim()) as {
            title?: string;
            caption?: string;
            aspectRatio?: string;
            imagePrompt?: string;
            summaryMarkdown?: string;
          };

          const imageResult = await generateGeminiImage(ai, {
            prompt:
              parsed.imagePrompt ||
              `Clean editorial concept diagram summarizing ${notebookTitle || 'study notes'}`,
            aspectRatio: parsed.aspectRatio || '16:9',
            caption: parsed.caption || parsed.title || 'Notebook Visual Diagram',
          });

          const content = `![${imageResult.caption}](${imageResult.url})\n\n${
            parsed.summaryMarkdown || ''
          }`.trim();

          res.json({
            kind: 'visual-diagram',
            title: parsed.title || `Visual Diagram · ${notebookTitle || 'Notebook'}`,
            content,
          });
          return;
        }

        if (kind === 'flashcards') {
          const response = await ai.models.generateContent({
            model: GEMINI_TEXT_MODEL,
            contents: `Generate 6 to 10 high-rigor active-recall flashcards grounded strictly in the following sources for "${
              notebookTitle || 'Notebook'
            }". Format any equations, formulas, Greek symbols, or scientific notation in clean LaTeX ($...$ or $$...$$).\n\n${sourceBlock}`,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING, description: 'Concise deck title' },
                  flashcards: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        front: { type: Type.STRING, description: 'Clear active-recall prompt or question (LaTeX allowed)' },
                        back: { type: Type.STRING, description: 'Precise, grounded answer (LaTeX allowed)' },
                        sourceRef: { type: Type.STRING, description: 'Source title referenced' },
                      },
                      required: ['front', 'back'],
                    },
                  },
                },
                required: ['title', 'flashcards'],
              },
            },
          });

          const parsed = JSON.parse((response.text ?? '{}').trim()) as {
            title?: string;
            flashcards?: { front: string; back: string; sourceRef?: string }[];
          };
          res.json({
            kind: 'flashcards',
            title: parsed.title || `${notebookTitle || 'Notebook'} Flashcards`,
            flashcards: parsed.flashcards || [],
          });
          return;
        }

        const prompt =
          kind === 'briefing-outline'
            ? `Synthesize a crisp Executive Briefing & Essay Outline in Markdown grounded strictly in the provided sources for "${
                notebookTitle || 'Notebook'
              }". Include: Core Thesis, Structured Section Outline with key supporting evidence cited as [Source: <Title>], Open Questions, and Next Inquiry Steps.\n\n${EQUATION_AND_VISUAL_GUIDELINES}`
            : `Synthesize a scholarly Study Guide in Markdown grounded strictly in the provided sources for "${
                notebookTitle || 'Notebook'
              }". Include: Core Concepts & Mental Models, Key Equations & Symbolic Definitions (formatted cleanly in LaTeX $...$ / $$...$$), Key Distinctions (use GFM tables where helpful), Worked Connections across sources cited as [Source: <Title>], and 5 Active-Recall Self-Check Questions.\n\n${EQUATION_AND_VISUAL_GUIDELINES}`;

        const response = await ai.models.generateContent({
          model: GEMINI_TEXT_MODEL,
          contents: `${prompt}\n\n${sourceBlock}`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          },
        });

        res.json({
          kind: kind === 'briefing-outline' ? 'briefing-outline' : 'study-guide',
          title:
            kind === 'briefing-outline'
              ? `Briefing Outline · ${notebookTitle || 'Notebook'}`
              : `Study Guide · ${notebookTitle || 'Notebook'}`,
          content: response.text || '',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Studio synthesis failed';
        res.status(502).json({ error: msg });
      }
    }
  );

  // --- Extract Note Content from Uploaded File (PDF / Text / Markdown) ---
  router.post(
    '/api/notes/extract',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const { filename, mimeType, base64Data } = req.body as {
        filename?: string;
        mimeType?: string;
        base64Data?: string;
      };

      if (!filename || !base64Data) {
        res.status(400).json({ error: 'filename and base64Data are required.' });
        return;
      }

      const cleanTitle = filename.replace(/\.[^/.]+$/, '').slice(0, 180) || 'Imported Note';
      const buffer = Buffer.from(base64Data, 'base64');
      const lowerName = filename.toLowerCase();

      // 1. Fast path for plain text / markdown / csv / json / html
      if (
        mimeType?.startsWith('text/') ||
        lowerName.endsWith('.md') ||
        lowerName.endsWith('.txt') ||
        lowerName.endsWith('.csv') ||
        lowerName.endsWith('.json')
      ) {
        res.json({ title: cleanTitle, content: buffer.toString('utf8').slice(0, 48000), method: 'fast-text' });
        return;
      }

      // 2. Fast deterministic DOCX extraction via mammoth (~20-50ms)
      if (
        lowerName.endsWith('.docx') ||
        mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      ) {
        try {
          const result = await mammoth.extractRawText({ buffer });
          const text = (result.value || '').trim();
          if (text.length > 0) {
            res.json({ title: cleanTitle, content: text.slice(0, 48000), method: 'fast-docx' });
            return;
          }
        } catch (err) {
          console.warn('[Notes Extract] mammoth fallback:', err);
        }
      }

      // 3. Smart PDF extraction: fast unpdf text when pages are text-rich, Gemini OCR for scanned/annotated slides
      if (lowerName.endsWith('.pdf') || mimeType === 'application/pdf') {
        try {
          const extracted = await extractPdfNoteContent(buffer);
          res.json({
            title: cleanTitle,
            content: extracted.content,
            method: extracted.method,
          });
          return;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'PDF extraction failed';
          const status = msg.includes('GEMINI_API_KEY') ? 503 : 502;
          res.status(status).json({ error: msg });
          return;
        }
      }

      // 4. Fallback: Gemini multimodal extraction (for scanned PDFs, images, or complex documents)
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Could not extract selectable text locally, and Gemini API key is not configured for OCR.',
        });
        return;
      }

      try {
        const resolvedMime =
          mimeType && mimeType !== 'application/octet-stream'
            ? mimeType
            : lowerName.endsWith('.pdf')
              ? 'application/pdf'
              : 'application/octet-stream';

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  inlineData: {
                    mimeType: resolvedMime,
                    data: base64Data,
                  },
                },
                {
                  text:
                    'Extract and convert the full contents of this document into clean, well-structured Markdown notes. Preserve headings, lists, code blocks, and key details accurately without adding commentary. ' +
                    'Convert all mathematical equations, formulas, variables, Greek symbols, and fractions into standard ASCII LaTeX ($...$ inline, blank-line-separated $$...$$ display blocks), and never wrap equations in backticks.',
                },
              ],
            },
          ],
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });

        res.json({
          title: cleanTitle,
          content: (response.text || '').slice(0, 48000),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Document extraction failed';
        res.status(502).json({ error: msg });
      }
    }
  );

  // --- Clean & Convert Raw/Garbled Equations in Existing Notes into LaTeX ---
  router.post(
    '/api/notes/format-equations',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
        return;
      }

      const { content } = req.body as { content?: string };
      if (!content || typeof content !== 'string' || !content.trim()) {
        res.status(400).json({ error: 'Note content is required.' });
        return;
      }

      try {
        const response = await ai.models.generateContent({
          model: GEMINI_TEXT_MODEL,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Clean up the mathematical equations, formulas, and non-text symbols in the following Markdown note so every equation renders cleanly in KaTeX.

Rules:
- Preserve all headings, prose, lists, citations, links, images, and code blocks faithfully without summarizing or dropping details.
- Convert any raw Unicode math symbols (e.g. 𝑥, 𝑦, 𝑓, ∑, ∫, α, β, λ, ∈, ∀, ≤, broken stacked fractions, or plain-text formula fragments) into standard ASCII LaTeX wrapped in $...$ (inline, no inner padding spaces) or blank-line-separated $$...$$ (display blocks).
- Ensure any existing LaTeX equations are properly delimited with $...$ or blank-line-separated $$...$$ (never wrapped in backticks or \`\`\`latex fences).
- Return ONLY the cleaned Markdown note text without commentary.

Note content:
${content.slice(0, 48000)}`,
                },
              ],
            },
          ],
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });

        const formatted = (response.text || '').trim();
        res.json({
          content: (formatted || content).slice(0, 48000),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Equation formatting failed';
        res.status(502).json({ error: msg });
      }
    }
  );

  // --- Active Recall Study Session: Generate Practice Exams, Self-Tests & Spaced Flashcards ---
  router.post(
    '/api/notes/study/generate',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
        return;
      }

      const { mode, sources, count } = req.body as {
        mode?: 'flashcards' | 'exam';
        sources?: { title: string; content: string }[];
        count?: number;
      };

      const activeSources = (sources || []).filter((s) => s.content?.trim()).slice(0, 12);
      if (activeSources.length === 0) {
        res.status(400).json({ error: 'Add content to your note before generating study material.' });
        return;
      }

      const sourceBlock = activeSources
        .map(
          (s, idx) =>
            `=== NOTE ${idx + 1}: ${s.title} ===\n${s.content.slice(0, 8000)}`
        )
        .join('\n\n');

      try {
        if (mode === 'flashcards') {
          const targetCount = Math.max(6, Math.min(16, count || 10));
          const response = await ai.models.generateContent({
            model: GEMINI_TEXT_MODEL,
            contents: `Generate ${targetCount} high-rigor active-recall flashcards strictly grounded in these notes. Mix conceptual 'why' questions, code/algorithm representation invariants, time-complexity bounds, and key formulas. Format any math in clean ASCII LaTeX ($...$ or $$...$$) and code identifiers in backticks.\n\n${sourceBlock}`,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  cards: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        front: { type: Type.STRING, description: 'Clear active-recall question or prompt' },
                        back: { type: Type.STRING, description: 'Concise, rigorous answer grounded in the notes' },
                        topic: { type: Type.STRING, description: 'Short section or concept tag (max 32 chars)' },
                        sourceRef: { type: Type.STRING, description: 'Note title referenced' },
                      },
                      required: ['front', 'back', 'topic'],
                    },
                  },
                },
                required: ['cards'],
              },
            },
          });

          const parsed = JSON.parse((response.text ?? '{}').trim()) as {
            cards?: { front: string; back: string; topic?: string; sourceRef?: string }[];
          };
          res.json({ cards: parsed.cards || [] });
          return;
        }

        // Default: 'exam' (Mixed Multiple-Choice + Open-Ended Practice Questions)
        const targetCount = Math.max(4, Math.min(12, count || 7));
        const response = await ai.models.generateContent({
          model: GEMINI_TEXT_MODEL,
          contents: `Create a rigorous ${targetCount}-question university-level Active Recall Practice Exam grounded strictly in these notes. Include roughly half multiple-choice questions (with 4 plausible options testing subtle conceptual distinctions, complexity, or invariants) and half open-ended short-answer/problem-solving questions. Format math in LaTeX ($...$ / $$...$$) and code identifiers in backticks.\n\n${sourceBlock}`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                questions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      kind: { type: Type.STRING, description: 'Either "mcq" or "short-answer"' },
                      topic: { type: Type.STRING, description: 'Concept or section tested' },
                      prompt: { type: Type.STRING, description: 'The exam question prompt' },
                      options: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                        description: 'Exactly 4 answer choices when kind is "mcq"; empty array for "short-answer"',
                      },
                      correctOptionIndex: {
                        type: Type.INTEGER,
                        description: '0-based index of the correct option for "mcq" (0..3), or -1 for "short-answer"',
                      },
                      modelAnswer: {
                        type: Type.STRING,
                        description: 'Complete explanation and rubric solution grounded in the notes',
                      },
                      sourceRef: { type: Type.STRING, description: 'Note title referenced' },
                    },
                    required: ['kind', 'topic', 'prompt', 'modelAnswer'],
                  },
                },
              },
              required: ['questions'],
            },
          },
        });

        const parsed = JSON.parse((response.text ?? '{}').trim()) as {
          questions?: unknown[];
        };
        res.json({ questions: parsed.questions || [] });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to generate study material';
        res.status(502).json({ error: msg });
      }
    }
  );

  // --- Active Recall Study Session: Evaluate Blurts, Feynman Explanations, Concept Maps & Exams ---
  router.post(
    '/api/notes/study/evaluate',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
        return;
      }

      const { mode, sources, payload } = req.body as {
        mode?: 'blurt' | 'feynman' | 'concept-map' | 'exam-grade';
        sources?: { title: string; content: string }[];
        payload?: Record<string, unknown>;
      };

      const activeSources = (sources || []).filter((s) => s.content?.trim()).slice(0, 10);
      const sourceBlock = activeSources
        .map((s, idx) => `=== SOURCE ${idx + 1}: ${s.title} ===\n${s.content.slice(0, 7000)}`)
        .join('\n\n');

      try {
        if (mode === 'blurt') {
          const blurtText = String(payload?.blurtText || '').slice(0, 8000);
          const sectionTitle = String(payload?.sectionTitle || 'Full Note').slice(0, 140);
          const response = await ai.models.generateContent({
            model: GEMINI_TEXT_MODEL,
            contents: `Evaluate the student's closed-book "Blurt" memory dump for section "${sectionTitle}" strictly against the Source Notes below. Identify what they recalled accurately, what important concepts/formulas/invariants they omitted (so they can add them in red/terracotta ink), and any factual misconceptions.\n\nSTUDENT BLURT:\n${blurtText}\n\nSOURCE NOTES:\n${sourceBlock}`,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  scorePct: { type: Type.INTEGER, description: '0 to 100 recall completeness score' },
                  recalledWell: { type: Type.ARRAY, items: { type: Type.STRING } },
                  missedConcepts: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        concept: { type: Type.STRING, description: 'Short name of missed concept, method, or formula' },
                        detail: { type: Type.STRING, description: '1-sentence reminder from the notes' },
                      },
                      required: ['concept', 'detail'],
                    },
                  },
                  misconceptions: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['scorePct', 'recalledWell', 'missedConcepts', 'misconceptions'],
              },
            },
          });
          res.json(JSON.parse((response.text ?? '{}').trim()));
          return;
        }

        if (mode === 'feynman') {
          const topic = String(payload?.topic || 'Core Topic').slice(0, 160);
          const explanation = String(payload?.explanation || '').slice(0, 6000);
          const response = await ai.models.generateContent({
            model: GEMINI_TEXT_MODEL,
            contents: `Act as a curious university peer listening to the student teach "${topic}" out loud using the Feynman Technique. Compare their plain-language explanation against the Source Notes below. Point out what landed clearly, where they stumbled or hid behind unexplained jargon/assumptions, and ask ONE sharp follow-up question a student would ask to test their blind spot.\n\nSTUDENT EXPLANATION:\n${explanation}\n\nSOURCE NOTES:\n${sourceBlock}`,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  clarityScore: { type: Type.INTEGER, description: '0 to 100 plain-language clarity & accuracy score' },
                  whatLanded: { type: Type.ARRAY, items: { type: Type.STRING } },
                  stumblesOrJargon: { type: Type.ARRAY, items: { type: Type.STRING } },
                  followUpQuestion: { type: Type.STRING, description: 'One pointed peer question probing their weakest spot' },
                  simplerFraming: { type: Type.STRING, description: '2-sentence model Feynman analogy or crisp framing' },
                },
                required: ['clarityScore', 'whatLanded', 'stumblesOrJargon', 'followUpQuestion', 'simplerFraming'],
              },
            },
          });
          res.json(JSON.parse((response.text ?? '{}').trim()));
          return;
        }

        if (mode === 'concept-map') {
          const nodes = JSON.stringify(payload?.nodes || []).slice(0, 4000);
          const edges = JSON.stringify(payload?.edges || []).slice(0, 4000);
          const response = await ai.models.generateContent({
            model: GEMINI_TEXT_MODEL,
            contents: `Evaluate the student's memory-drawn Concept Map (nodes and directed relationship edges) strictly against the Source Notes below. Identify accurate links, important missing concept nodes, and missing or misremembered relationships.\n\nSTUDENT NODES: ${nodes}\nSTUDENT EDGES: ${edges}\n\nSOURCE NOTES:\n${sourceBlock}`,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  completenessPct: { type: Type.INTEGER },
                  accurateLinks: { type: Type.ARRAY, items: { type: Type.STRING } },
                  missingNodes: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Up to 6 key concept node labels missing from their map' },
                  missingConnections: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        from: { type: Type.STRING },
                        to: { type: Type.STRING },
                        relation: { type: Type.STRING, description: 'Short verb phrase e.g. "buckets into" or "runs in O(1)"' },
                      },
                      required: ['from', 'to', 'relation'],
                    },
                  },
                },
                required: ['completenessPct', 'accurateLinks', 'missingNodes', 'missingConnections'],
              },
            },
          });
          res.json(JSON.parse((response.text ?? '{}').trim()));
          return;
        }

        // 'exam-grade': Grade short-answer exam responses
        const submissions = JSON.stringify(payload?.submissions || []).slice(0, 8000);
        const response = await ai.models.generateContent({
          model: GEMINI_TEXT_MODEL,
          contents: `Grade each short-answer exam submission from 0 to 100 based on technical accuracy against the model answer and Source Notes. Give concise 1-2 sentence feedback explaining any lost points.\n\nSUBMISSIONS:\n${submissions}\n\nSOURCE NOTES:\n${sourceBlock}`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                grades: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      scorePct: { type: Type.INTEGER },
                      feedback: { type: Type.STRING },
                    },
                    required: ['id', 'scorePct', 'feedback'],
                  },
                },
              },
              required: ['grades'],
            },
          },
        });
        res.json(JSON.parse((response.text ?? '{}').trim()));
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Study evaluation failed';
        res.status(502).json({ error: msg });
      }
    }
  );

  // --- Weekly Journal & Sandhya Synthesis ---
  router.post(
    '/api/gemini/journal/weekly-synthesis',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
        return;
      }

      const { weekStartKey, reflections, completedTasks, focusMinutes, pillarBreakdown } = req.body as {
        weekStartKey?: string;
        reflections?: Array<{ dateKey: string; eveningReflection?: string; gratitude?: string }>;
        completedTasks?: string[];
        focusMinutes?: number;
        pillarBreakdown?: Record<string, number>;
      };

      if (!weekStartKey || typeof weekStartKey !== 'string' || !weekStartKey.trim()) {
        res.status(400).json({ error: 'weekStartKey is required.' });
        return;
      }

      const safeReflections = Array.isArray(reflections)
        ? reflections
            .filter(
              (r): r is { dateKey: string; eveningReflection?: string; gratitude?: string } =>
                Boolean(r && typeof r === 'object' && !Array.isArray(r))
            )
            .slice(0, 14)
        : [];
      const safeCompletedTasks = Array.isArray(completedTasks)
        ? completedTasks
            .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
            .slice(0, 60)
        : [];
      const safeFocusMinutes =
        typeof focusMinutes === 'number' && Number.isFinite(focusMinutes)
          ? Math.min(200000, Math.max(0, Math.round(focusMinutes)))
          : 0;

      const reflectionLines =
        safeReflections.length > 0
          ? safeReflections
              .map((r) => {
                const dateLabel = typeof r.dateKey === 'string' ? r.dateKey.trim().slice(0, 20) : '';
                const parts = [`### ${dateLabel || 'Entry'}`];
                if (typeof r.eveningReflection === 'string' && r.eveningReflection.trim()) {
                  parts.push(`Reflection: ${r.eveningReflection.trim().slice(0, 1200)}`);
                }
                if (typeof r.gratitude === 'string' && r.gratitude.trim()) {
                  parts.push(`Gratitude: ${r.gratitude.trim().slice(0, 500)}`);
                }
                return parts.join('\n');
              })
              .join('\n\n')
          : 'No evening reflections logged this week.';

      const pillarLines =
        pillarBreakdown && typeof pillarBreakdown === 'object' && !Array.isArray(pillarBreakdown)
          ? Object.entries(pillarBreakdown)
              .slice(0, 10)
              .map(([pillar, mins]) => {
                const numeric = Number(mins);
                const safeMins = Number.isFinite(numeric)
                  ? Math.min(200000, Math.max(0, Math.round(numeric)))
                  : 0;
                return `- ${String(pillar).slice(0, 40)}: ${safeMins} mins`;
              })
              .join('\n')
          : 'Not provided.';

      const tasksBlock =
        safeCompletedTasks.length > 0
          ? safeCompletedTasks.map((t) => `- ${t.slice(0, 200)}`).join('\n')
          : 'No completed tasks recorded.';

      try {
        const response = await ai.models.generateContent({
          model: GEMINI_TEXT_MODEL,
          contents: `Synthesize a calm, grounded Weekly Review for the week starting ${weekStartKey.trim().slice(0, 20)} inside Aranya.
Ground every observation strictly in the logged data below — do not invent events or tasks.

Return clean Markdown with exactly these three sections:
## Rhythm & Momentum
(Summarize deep focus cadence, completed work, and pillar balance.)

## Friction Patterns
(Notice recurring blockers, energy dips, or gaps surfaced in reflections — or note honestly if data is sparse.)

## Suggested Focus for Next Week
(Offer 2-3 concrete, realistic adjustments anchored in Sankalpa and Neti Neti.)

WEEK DATA:
- Week Starting: ${weekStartKey.trim().slice(0, 20)}
- Total Deep Focus Minutes: ${safeFocusMinutes} (${(safeFocusMinutes / 60).toFixed(1)} hrs)
- Pillar Breakdown:
${pillarLines}

COMPLETED TASKS (${safeCompletedTasks.length}):
${tasksBlock}

DAILY REFLECTIONS (${safeReflections.length}):
${reflectionLines}`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });

        const synthesis = (response.text || '').trim().slice(0, LIMITS.WEEKLY_AI_SYNTHESIS_MAX);
        res.json({ synthesis });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Weekly synthesis failed';
        res.status(502).json({ error: msg });
      }
    }
  );

  return router;
}
