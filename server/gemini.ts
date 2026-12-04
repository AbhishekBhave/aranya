import express, { type Response } from 'express';
import { ThinkingLevel, Type } from '@google/genai';
import mammoth from 'mammoth';
import { requireFirebaseAuth, type AuthenticatedRequest } from './security.ts';
import { getGeminiClient } from './geminiClient.ts';
import { extractPdfNoteContent } from './pdfExtract.ts';
import {
  EQUATION_AND_VISUAL_GUIDELINES,
  GEMINI_TEXT_MODEL,
  generateGeminiImage,
  resolveGeneratedImagePath,
  streamInteractionWithVisuals,
  type ImageGenerationMode,
} from './geminiVisuals.ts';

const ARANYA_CHAT_SYSTEM_PROMPT = `You are Aranya's scholarly thinking companion inside a calm personal operating system designed around Ekagrata (single-pointed focus), Sankalpa (deliberate resolve), Nishkama Karma (process-anchored discipline), and Neti Neti (thoughtful subtraction).

Guidelines:
- Write with clarity, warmth, intellectual rigor, and brevity. Avoid hype, filler praise, or noisy bullet bloat.
- When workspace context (Sankalpas, tasks, upcoming deadlines, goals, courses) is provided, reference it concretely to help the user time-block, prioritize, break down coursework, or synthesize reflections.
- Never fabricate deadlines or personal records that are not in the provided context.
- Format responses in clean Markdown.
- ${EQUATION_AND_VISUAL_GUIDELINES}`;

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

      const { history, message, workspaceContext, imageMode } = req.body as {
        history?: { role: 'user' | 'assistant'; content: string }[];
        message?: string;
        workspaceContext?: string;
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

        const formattedHistory = (history || []).slice(-16).map((m) => ({
          role: m.role,
          content: m.content.slice(0, 4000),
        }));

        await streamInteractionWithVisuals({
          ai,
          systemInstruction,
          history: formattedHistory,
          userMessage: message.slice(0, 6000),
          thinkingLevel: 'low',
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
            contents: `Design a clear, grounded visual concept diagram or scientific illustration summarizing the core architecture, process, or mathematical relationships in these sources for "${
              notebookTitle || 'Notebook'
            }".\n\n${sourceBlock}`,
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

  return router;
}
