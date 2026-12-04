import express, { type Response } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { extractText } from 'unpdf';
import mammoth from 'mammoth';
import { requireFirebaseAuth, type AuthenticatedRequest } from './security.ts';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const ARANYA_CHAT_SYSTEM_PROMPT = `You are Aranya's scholarly thinking companion inside a calm personal operating system designed around Ekagrata (single-pointed focus), Sankalpa (deliberate resolve), Nishkama Karma (process-anchored discipline), and Neti Neti (thoughtful subtraction).

Guidelines:
- Write with clarity, warmth, intellectual rigor, and brevity. Avoid hype, filler praise, or noisy bullet bloat.
- When workspace context (Sankalpas, tasks, upcoming deadlines, goals, courses) is provided, reference it concretely to help the user time-block, prioritize, break down coursework, or synthesize reflections.
- Never fabricate deadlines or personal records that are not in the provided context.
- Format responses in clean Markdown.`;

export function createGeminiRouter() {
  const router = express.Router();

  // --- Streaming Workspace Chat (SSE) ---
  router.post(
    '/api/gemini/chat',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
        return;
      }

      const { history, message, workspaceContext } = req.body as {
        history?: { role: 'user' | 'assistant'; content: string }[];
        message?: string;
        workspaceContext?: string;
      };

      if (!message || typeof message !== 'string' || message.trim().length === 0) {
        res.status(400).json({ error: 'Message is required.' });
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');

      try {
        const systemInstruction = workspaceContext
          ? `${ARANYA_CHAT_SYSTEM_PROMPT}\n\nCurrent Workspace Snapshot:\n${workspaceContext.slice(0, 8000)}`
          : ARANYA_CHAT_SYSTEM_PROMPT;

        const formattedHistory = (history || []).slice(-16).map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content.slice(0, 4000) }],
        }));

        const contents = [
          ...formattedHistory,
          { role: 'user', parts: [{ text: message.slice(0, 6000) }] },
        ];

        const stream = await ai.models.generateContentStream({
          model: 'gemini-4-hydrogen',
          contents,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });

        for await (const chunk of stream) {
          const text = chunk.text;
          if (text) {
            res.write(`data: ${JSON.stringify({ chunk: text })}\n\n`);
          }
        }

        res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
        res.end();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gemini chat failed';
        res.write(`data: ${JSON.stringify({ error: msg })}\n\n`);
        res.end();
      }
    }
  );

  // --- Grounded Research Notebook Q&A (SSE) ---
  router.post(
    '/api/gemini/notebook/query',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
        return;
      }

      const { notebookTitle, sources, history, question } = req.body as {
        notebookTitle?: string;
        sources?: { title: string; kind: string; content: string }[];
        history?: { role: 'user' | 'assistant'; content: string }[];
        question?: string;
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
Answer strictly using the provided Sources below. Whenever you state a claim, definition, or synthesis drawn from a source, cite it inline using [Source: <Exact Source Title>].
If the provided sources do not contain enough information to answer part of the question, state clearly what is missing rather than inventing facts.

${sourceBlock}`;

        const formattedHistory = (history || []).slice(-10).map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content.slice(0, 3000) }],
        }));

        const stream = await ai.models.generateContentStream({
          model: 'gemini-4-hydrogen',
          contents: [
            ...formattedHistory,
            { role: 'user', parts: [{ text: question.slice(0, 4000) }] },
          ],
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          },
        });

        for await (const chunk of stream) {
          const text = chunk.text;
          if (text) {
            res.write(`data: ${JSON.stringify({ chunk: text })}\n\n`);
          }
        }

        res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
        res.end();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Notebook query failed';
        res.write(`data: ${JSON.stringify({ error: msg })}\n\n`);
        res.end();
      }
    }
  );

  // --- Grounded Notebook Studio Generators (Study Guide, Briefing Outline, Flashcards) ---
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
        kind?: 'study-guide' | 'briefing-outline' | 'flashcards';
        sources?: { title: string; kind: string; content: string }[];
      };

      const activeSources = (sources || []).slice(0, 20);
      if (activeSources.length === 0) {
        res.status(400).json({ error: 'Enable at least one notebook source to synthesize.' });
        return;
      }

      const sourceBlock = activeSources
        .map(
          (s, idx) =>
            `=== SOURCE ${idx + 1}: ${s.title} (${s.kind}) ===\n${s.content.slice(0, 6000)}`
        )
        .join('\n\n');

      try {
        if (kind === 'flashcards') {
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Generate 6 to 10 high-rigor active-recall flashcards grounded strictly in the following sources for "${
              notebookTitle || 'Notebook'
            }".\n\n${sourceBlock}`,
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
                        front: { type: Type.STRING, description: 'Clear active-recall prompt or question' },
                        back: { type: Type.STRING, description: 'Precise, grounded answer' },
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
              }". Include: Core Thesis, Structured Section Outline with key supporting evidence cited as [Source: <Title>], Open Questions, and Next Inquiry Steps.`
            : `Synthesize a scholarly Study Guide in Markdown grounded strictly in the provided sources for "${
                notebookTitle || 'Notebook'
              }". Include: Core Concepts & Mental Models, Key Distinctions, Worked Connections across sources cited as [Source: <Title>], and 5 Active-Recall Self-Check Questions.`;

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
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

      // 3. Fast deterministic PDF text extraction via unpdf (~20-80ms); falls back to Gemini OCR for scanned PDFs
      if (lowerName.endsWith('.pdf') || mimeType === 'application/pdf') {
        try {
          const { text } = await extractText(new Uint8Array(buffer), { mergePages: true });
          const cleaned = (typeof text === 'string' ? text : '').trim();
          if (cleaned.length >= 25) {
            res.json({ title: cleanTitle, content: cleaned.slice(0, 48000), method: 'fast-pdf' });
            return;
          }
        } catch (err) {
          console.warn('[Notes Extract] unpdf fallback to Gemini OCR:', err);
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
                  text: 'Extract and convert the full contents of this document into clean, well-structured Markdown notes. Preserve headings, lists, code blocks, and key details accurately without adding commentary.',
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

  return router;
}
