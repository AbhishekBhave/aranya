import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { GoogleGenAI, Interactions } from '@google/genai';

export const GENERATED_IMAGES_DIR = path.resolve(process.cwd(), 'data', 'generated-images');
const FALLBACK_IMAGES_DIR = path.resolve(os.tmpdir(), 'aranya-generated-images');
export const GEMINI_IMAGE_MODEL = 'gemini-nano-banana-2.1';
export const GEMINI_TEXT_MODEL = 'gemini-4-hydrogen';

const ALLOWED_ASPECT_RATIOS = new Set([
  '1:1',
  '2:3',
  '3:2',
  '3:4',
  '4:3',
  '4:5',
  '5:4',
  '9:16',
  '16:9',
  '21:9',
]);

export type ImageGenerationMode = 'auto' | 'always' | 'off';

const MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
};

const EXT_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

export interface SavedImageResult {
  filename: string;
  url: string;
  mimeType: string;
}

/**
 * Persists base64-encoded generated image bytes to disk under a random unguessable filename
 * so Markdown messages in Firestore stay compact and never hit the 1 MiB document limit.
 */
export function saveGeneratedImage(
  base64Data: string,
  mimeType = 'image/png',
  targetDir?: string
): SavedImageResult {
  const normalizedMime = mimeType.toLowerCase().split(';')[0].trim();
  const ext = MIME_TO_EXT[normalizedMime] || '.png';
  const resolvedMime = EXT_TO_MIME[ext] || 'image/png';
  const filename = `img_${crypto.randomBytes(16).toString('hex')}${ext}`;
  const bytes = Buffer.from(base64Data, 'base64');

  const dirsToTry = targetDir ? [targetDir] : [GENERATED_IMAGES_DIR, FALLBACK_IMAGES_DIR];
  let lastError: unknown = null;
  for (const dir of dirsToTry) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, filename), bytes);
      return {
        filename,
        url: `/api/gemini/images/${filename}`,
        mimeType: resolvedMime,
      };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Could not persist generated image.');
}

/**
 * Validates an image filename against strict alphanumeric/extension rules and resolves its path.
 * Returns null for invalid filenames or missing files to prevent path traversal.
 */
export function resolveGeneratedImagePath(
  filename: string,
  targetDir?: string
): { filePath: string; mimeType: string } | null {
  if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$/i.test(filename)) {
    return null;
  }
  const dirsToSearch = targetDir ? [targetDir] : [GENERATED_IMAGES_DIR, FALLBACK_IMAGES_DIR];
  const ext = path.extname(filename).toLowerCase();
  for (const dir of dirsToSearch) {
    const baseDir = path.resolve(dir);
    const filePath = path.resolve(baseDir, filename);
    if (!filePath.startsWith(baseDir + path.sep)) {
      continue;
    }
    if (fs.existsSync(filePath)) {
      return {
        filePath,
        mimeType: EXT_TO_MIME[ext] || 'image/png',
      };
    }
  }
  return null;
}

export function normalizeAspectRatio(aspectRatio?: string): string {
  if (aspectRatio && ALLOWED_ASPECT_RATIOS.has(aspectRatio)) {
    return aspectRatio;
  }
  return '4:3';
}

/**
 * Generates an image via Gemini Nano Banana 2.1 (`gemini-nano-banana-2.1`) using the
 * Interactions API and persists it to disk, returning the local serving URL.
 */
export async function generateGeminiImage(
  ai: GoogleGenAI,
  params: {
    prompt: string;
    aspectRatio?: string;
    caption?: string;
    targetDir?: string;
  }
): Promise<SavedImageResult & { caption: string }> {
  const cleanPrompt = params.prompt.trim().slice(0, 2000);
  if (!cleanPrompt) {
    throw new Error('Image generation prompt is empty.');
  }

  const aspectRatio = normalizeAspectRatio(params.aspectRatio);
  const interaction = await ai.interactions.create({
    model: GEMINI_IMAGE_MODEL,
    input: cleanPrompt,
    response_format: {
      type: 'image',
      aspect_ratio: aspectRatio,
    },
  });

  let imageData = interaction.output_image?.data;
  let mimeType = interaction.output_image?.mime_type || 'image/png';

  // Fallback scan through model_output steps if output_image helper is unset
  if (!imageData && Array.isArray(interaction.steps)) {
    for (const step of interaction.steps) {
      if (step.type === 'model_output' && Array.isArray(step.content)) {
        for (const item of step.content) {
          if (item.type === 'image' && item.data) {
            imageData = item.data;
            mimeType = item.mime_type || mimeType;
          }
        }
      }
    }
  }

  if (!imageData) {
    throw new Error('Gemini did not return image bytes for that prompt.');
  }

  const saved = saveGeneratedImage(imageData, mimeType, params.targetDir);
  return {
    ...saved,
    caption: (params.caption || cleanPrompt).trim().slice(0, 200),
  };
}

export const GENERATE_IMAGE_FUNCTION_TOOL = {
  type: 'function' as const,
  name: 'generate_image',
  description:
    'Generate an image, diagram, chart, scientific illustration, or visual explanation using Gemini image generation. Call this automatically whenever the user asks to create, draw, generate, plot, or visualize an image or diagram, OR whenever an annotated visual diagram or illustration substantially clarifies a concept, process, or equation.',
  parameters: {
    type: 'object',
    properties: {
      prompt: {
        type: 'string',
        description:
          'Rich, concrete visual prompt for the image generator. For technical/educational diagrams, specify clean layout, crisp legible labels, high contrast, and minimal clutter. For scenes or artwork, specify subject, style, composition, and lighting.',
      },
      caption: {
        type: 'string',
        description: 'Short, descriptive caption for the generated image.',
      },
      aspectRatio: {
        type: 'string',
        enum: ['16:9', '4:3', '1:1', '3:4'],
        description:
          'Recommended aspect ratio: 4:3 for general diagrams, 16:9 for wide system/process architectures, 1:1 for standalone illustrations.',
      },
    },
    required: ['prompt', 'caption'],
  },
};

export const EQUATION_AND_VISUAL_GUIDELINES = `Formatting, Equations & Visuals:
- Format ALL mathematical equations, formulas, variables, vectors, matrices, integrals, chemical formulas, Greek symbols, and logic/set expressions in clean LaTeX:
  * Inline math: $...$ with no inner padding spaces (e.g. $E = mc^2$, $\\nabla \\cdot \\mathbf{E} = \\frac{\\rho}{\\varepsilon_0}$, $\\mathrm{H_2O}$).
  * Display / multi-line equations: $$...$$ separated by blank lines (use aligned, cases, pmatrix, or bmatrix environments when appropriate).
  * Never wrap equations in backticks or plain ASCII approximations when LaTeX can express them cleanly.
- Use GitHub-Flavored Markdown tables for structured comparisons and truth/data tables.
- When the generate_image tool is available and the user asks to create/draw/visualize an image or diagram — or when a visual diagram significantly clarifies a complex system, geometry, cycle, or concept — invoke generate_image, then embed the returned markdown image (![caption](url)) directly in your Markdown response.`;

export const MAX_TOOL_TURNS = 3;

export interface ExtraToolDefinition {
  type: 'function';
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export type ExtraToolExecutor = (
  name: string,
  args: Record<string, unknown>
) => Promise<{ ok: boolean; result: unknown }>;

export interface StreamVisualChatOptions {
  ai: GoogleGenAI;
  systemInstruction: string;
  history: { role: 'user' | 'assistant'; content: string }[];
  userMessage: string;
  thinkingLevel: 'low' | 'medium';
  imageMode: ImageGenerationMode;
  onTextChunk: (text: string) => void;
  onStatus?: (status: string) => void;
  isAborted?: () => boolean;
  extraTools?: ExtraToolDefinition[];
  executeExtraTool?: ExtraToolExecutor;
}

interface PendingToolCall {
  id: string;
  name: string;
  argsRaw: string;
  argsObj?: Record<string, unknown>;
}

interface FunctionResultPayload {
  type: 'function_result';
  name: string;
  call_id: string;
  is_error?: boolean;
  result: { type: 'text'; text: string }[];
}

function parseToolCallArgs(call: PendingToolCall): Record<string, unknown> {
  if (call.argsObj) {
    return call.argsObj;
  }
  if (call.argsRaw.trim()) {
    try {
      const parsed = JSON.parse(call.argsRaw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function statusLabelForTool(name: string): string {
  if (name === 'search_workspace_knowledge') {
    return 'Searching workspace notes & projects...';
  }
  if (name === 'propose_workspace_actions') {
    return 'Preparing workspace action cards...';
  }
  return `Running ${name}...`;
}

async function executeSingleToolCall(params: {
  ai: GoogleGenAI;
  call: PendingToolCall;
  userMessage: string;
  imageMode: ImageGenerationMode;
  extraToolNames: Set<string>;
  executeExtraTool?: ExtraToolExecutor;
  onStatus?: (status: string) => void;
  generatedMarkdownImages: string[];
}): Promise<{ result: FunctionResultPayload; ranImageTool: boolean }> {
  const {
    ai,
    call,
    userMessage,
    imageMode,
    extraToolNames,
    executeExtraTool,
    onStatus,
    generatedMarkdownImages,
  } = params;

  if (call.name === 'generate_image') {
    if (imageMode === 'off') {
      return {
        ranImageTool: false,
        result: {
          type: 'function_result',
          name: call.name,
          call_id: call.id,
          is_error: true,
          result: [
            {
              type: 'text',
              text: JSON.stringify({ error: 'Image generation is disabled for this turn.' }),
            },
          ],
        },
      };
    }

    const parsedArgs = parseToolCallArgs(call) as {
      prompt?: string;
      caption?: string;
      aspectRatio?: string;
    };
    const promptText = (
      typeof parsedArgs.prompt === 'string' && parsedArgs.prompt.trim()
        ? parsedArgs.prompt
        : userMessage
    ).trim();
    const captionText = (
      typeof parsedArgs.caption === 'string' && parsedArgs.caption.trim()
        ? parsedArgs.caption
        : 'Generated visual'
    ).trim();

    onStatus?.(`Generating visual: ${captionText.slice(0, 60)}...`);

    try {
      const img = await generateGeminiImage(ai, {
        prompt: promptText,
        aspectRatio: typeof parsedArgs.aspectRatio === 'string' ? parsedArgs.aspectRatio : undefined,
        caption: captionText,
      });
      const markdownTag = `![${img.caption}](${img.url})`;
      generatedMarkdownImages.push(markdownTag);

      return {
        ranImageTool: true,
        result: {
          type: 'function_result',
          name: call.name,
          call_id: call.id,
          result: [
            {
              type: 'text',
              text: JSON.stringify({
                ok: true,
                imageUrl: img.url,
                caption: img.caption,
                markdownToEmbed: markdownTag,
              }),
            },
          ],
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Image generation failed';
      return {
        ranImageTool: true,
        result: {
          type: 'function_result',
          name: call.name,
          call_id: call.id,
          is_error: true,
          result: [{ type: 'text', text: JSON.stringify({ error: msg }) }],
        },
      };
    }
  }

  if (executeExtraTool && extraToolNames.has(call.name)) {
    const parsedArgs = parseToolCallArgs(call);
    onStatus?.(statusLabelForTool(call.name));
    try {
      const outcome = await executeExtraTool(call.name, parsedArgs);
      return {
        ranImageTool: false,
        result: {
          type: 'function_result',
          name: call.name,
          call_id: call.id,
          ...(outcome.ok ? {} : { is_error: true }),
          result: [{ type: 'text', text: JSON.stringify(outcome.result) }],
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Tool ${call.name} failed`;
      return {
        ranImageTool: false,
        result: {
          type: 'function_result',
          name: call.name,
          call_id: call.id,
          is_error: true,
          result: [{ type: 'text', text: JSON.stringify({ error: msg }) }],
        },
      };
    }
  }

  return {
    ranImageTool: false,
    result: {
      type: 'function_result',
      name: call.name,
      call_id: call.id,
      is_error: true,
      result: [{ type: 'text', text: JSON.stringify({ error: `Unsupported tool: ${call.name}` }) }],
    },
  };
}

/**
 * Streams a multi-turn Gemini Interaction with automatic `generate_image` and optional
 * custom tool execution for up to `MAX_TOOL_TURNS` (3) tool-call rounds.
 */
export async function streamInteractionWithVisuals({
  ai,
  systemInstruction,
  history,
  userMessage,
  thinkingLevel,
  imageMode,
  onTextChunk,
  onStatus,
  isAborted,
  extraTools,
  executeExtraTool,
}: StreamVisualChatOptions): Promise<string> {
  const inputSteps = [
    ...history.map((m) => ({
      type: (m.role === 'assistant' ? 'model_output' : 'user_input') as
        | 'model_output'
        | 'user_input',
      content: [{ type: 'text' as const, text: m.content }],
    })),
    {
      type: 'user_input' as const,
      content: [{ type: 'text' as const, text: userMessage }],
    },
  ];

  const extraToolList = extraTools ?? [];
  const extraToolNames = new Set(extraToolList.map((t) => t.name));
  const allTools = [
    ...(imageMode !== 'off' ? [GENERATE_IMAGE_FUNCTION_TOOL] : []),
    ...extraToolList,
  ];

  const initialGenerationConfig: Record<string, unknown> = {
    thinking_level: thinkingLevel,
  };
  if (imageMode === 'always') {
    initialGenerationConfig.tool_choice = {
      allowed_tools: {
        mode: 'any',
        tools: ['generate_image'],
      },
    };
  }

  let effectiveSystemInstruction = systemInstruction;
  if (imageMode === 'always') {
    effectiveSystemInstruction +=
      '\n\nThe user explicitly requested a visual/image for this prompt. You MUST invoke the `generate_image` tool with a detailed visual prompt before providing your final response, and embed the resulting Markdown image.';
  } else if (imageMode === 'off') {
    effectiveSystemInstruction +=
      extraToolList.length > 0
        ? '\n\nImage generation is disabled for this turn; answer with formatted text, tables, and LaTeX equations instead of images.'
        : '\n\nImage generation is disabled for this turn; answer with formatted text, tables, and LaTeX equations only.';
  }

  let previousInteractionId: string | null = null;
  let nextInput: typeof inputSteps | FunctionResultPayload[] = inputSteps;
  let accumulatedText = '';
  const generatedMarkdownImages: string[] = [];

  for (let turn = 0; turn <= MAX_TOOL_TURNS; turn++) {
    if (isAborted?.()) break;

    const allowToolsThisTurn = allTools.length > 0 && turn < MAX_TOOL_TURNS;
    const generationConfig: Record<string, unknown> =
      turn === 0 ? initialGenerationConfig : { thinking_level: thinkingLevel };

    const stream: AsyncIterable<Interactions.InteractionSSEEvent> = await ai.interactions.create({
      model: GEMINI_TEXT_MODEL,
      system_instruction: effectiveSystemInstruction,
      ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
      input: nextInput,
      ...(allowToolsThisTurn ? { tools: allTools } : {}),
      generation_config: generationConfig,
      stream: true,
    });

    let turnInteractionId: string | null = null;
    const toolCallsByIndex = new Map<number, PendingToolCall>();

    for await (const event of stream) {
      if (isAborted?.()) break;

      if (event.event_type === 'error') {
        const fallbackMsg =
          turn === 0 ? 'Gemini interaction stream error' : 'Gemini tool follow-up failed';
        throw new Error(event.error?.message || fallbackMsg);
      } else if (event.event_type === 'interaction.created') {
        turnInteractionId = event.interaction.id;
      } else if (event.event_type === 'step.start') {
        if (event.step.type === 'function_call') {
          toolCallsByIndex.set(event.index, {
            id: event.step.id,
            name: event.step.name,
            argsRaw: '',
            argsObj:
              event.step.arguments && Object.keys(event.step.arguments).length > 0
                ? event.step.arguments
                : undefined,
          });
        }
      } else if (event.event_type === 'step.delta') {
        if (event.delta.type === 'text' && event.delta.text) {
          accumulatedText += event.delta.text;
          onTextChunk(event.delta.text);
        } else if (event.delta.type === 'arguments_delta' && event.delta.arguments) {
          const pending = toolCallsByIndex.get(event.index);
          if (pending) {
            pending.argsRaw += event.delta.arguments;
          }
        }
      }
    }

    if (
      isAborted?.() ||
      toolCallsByIndex.size === 0 ||
      !turnInteractionId ||
      turn >= MAX_TOOL_TURNS
    ) {
      break;
    }

    previousInteractionId = turnInteractionId;

    const functionResults: FunctionResultPayload[] = [];
    let ranImageTool = false;

    for (const call of toolCallsByIndex.values()) {
      if (isAborted?.()) break;
      const executed = await executeSingleToolCall({
        ai,
        call,
        userMessage,
        imageMode,
        extraToolNames,
        executeExtraTool,
        onStatus,
        generatedMarkdownImages,
      });
      if (executed.ranImageTool) ranImageTool = true;
      functionResults.push(executed.result);
    }

    if (isAborted?.()) break;

    onStatus?.(
      ranImageTool ? 'Integrating visual into response...' : 'Synthesizing response...'
    );
    nextInput = functionResults;
  }

  // Safety net: if the model forgot to include any generated markdown image link, append it cleanly
  const missingImages = generatedMarkdownImages.filter((md) => {
    const match = /\(([^)]+)\)/.exec(md);
    return match ? !accumulatedText.includes(match[1]) : false;
  });

  if (missingImages.length > 0 && !isAborted?.()) {
    const suffix = `\n\n${missingImages.join('\n\n')}`;
    onTextChunk(suffix);
    return accumulatedText + suffix;
  }

  return accumulatedText;
}
