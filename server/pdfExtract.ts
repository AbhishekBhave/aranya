import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { extractText, inspectPages } from 'unpdf';
import { getGeminiClient } from './geminiClient.ts';

export const MAX_NOTE_CONTENT_CHARS = 48000;
const MIN_TOTAL_NON_WS_CHARS = 50;
const MIN_AVG_NON_WS_CHARS_PER_PAGE = 80;
const SPARSE_PAGE_NON_WS_THRESHOLD = 60;
const MAX_SPARSE_PAGE_RATIO = 0.5;
const VISUAL_PAGE_IMAGE_COVERAGE = 0.35;
const VISUAL_PAGE_MAX_VISIBLE_TEXT = 120;
const MAX_VISUAL_PAGE_RATIO = 0.3;
const MIN_MATH_ALPHANUMERIC_FOR_OCR = 2;
const MIN_MATH_SYMBOLS_FOR_OCR = 3;
const INLINE_PDF_MAX_BYTES = 20 * 1024 * 1024;
const FILES_API_PDF_MAX_BYTES = 50 * 1024 * 1024;

// Detects Private Use Area / replacement glyphs emitted when PDF math/symbol fonts fail to decode
const GARBLED_GLYPH_REGEX = /[\uE000-\uF8FF\uFFFD]/g;
// Detects Mathematical Alphanumeric Symbols (e.g. 𝑥, 𝑦, 𝑓, 𝜆) extracted from PDF equations
const MATH_ALPHANUMERIC_REGEX = /[\u{1D400}-\u{1D7FF}]/gu;
// Detects symbolic math operators, set/logic symbols, and Greek letters that unpdf flattens without layout
const MATH_OPERATOR_OR_GREEK_REGEX =
  /[∀∃∈∉⊂⊆∪∩∑∏∫∮∂∇√∞≈≠≤≥±×÷⇒⇔↦⟨⟩⊗⊕⊥∥∠αβγδεζηθικλμνξπρστυφχψωΓΔΘΛΞΠΣΦΨΩ]/g;

export interface PdfPageInspection {
  textLength: number;
  invisibleTextLength: number;
  imageCount: number;
  imageCoverage: number;
}

export interface PdfTextAssessment {
  useFastText: boolean;
  reason: string;
  mergedText: string;
  pageCount: number;
  totalNonWsChars: number;
  avgNonWsPerPage: number;
  sparsePageRatio: number;
  visualPageRatio: number;
}

export type PdfExtractionMethod = 'fast-pdf' | 'gemini-ocr';

export interface PdfNoteExtractionResult {
  content: string;
  method: PdfExtractionMethod;
  reason: string;
}

const PDF_OCR_PROMPT =
  'Extract and convert the full contents of this PDF into clean, well-structured Markdown study notes. ' +
  'Transcribe all printed slide text, handwritten annotations, definitions, proofs, code/pseudocode, and mathematical equations. ' +
  'CRITICAL EQUATION FORMATTING RULES:\n' +
  '- Convert EVERY mathematical equation, formula, variable, fraction, integral, sum, matrix, Greek letter, logic/set expression, and chemical formula into standard ASCII LaTeX.\n' +
  '- Use $...$ (with no spaces right inside the dollar signs) for inline math, and put display/multi-line equations on their own blank-line-separated $$...$$ blocks.\n' +
  '- NEVER leave raw Unicode math italics (such as 𝑥, 𝑦, 𝑓), symbol-font characters, or broken stacked fractions outside LaTeX—always write them in LaTeX (e.g. $x$, $\\frac{a}{b}$, $\\sum_{i=1}^n$).\n' +
  '- NEVER wrap equations in backticks (`...`) or ```latex code blocks.\n' +
  'Briefly describe important diagrams or charts in place. ' +
  'Do not output only page headers or page labels—capture the full substance of every page accurately without adding meta-commentary.';

function normalizeMergedPages(pagesText: string[]): string {
  return pagesText
    .join('\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Evaluates whether unpdf's extracted per-page text represents the true document
 * content or only sparse stub labels (e.g., "Note - 06 Page 1") on scanned/annotated pages.
 */
export function assessPdfTextExtraction(
  pagesText: string[],
  pageInspections?: PdfPageInspection[]
): PdfTextAssessment {
  const normalizedPages = pagesText.length > 0 ? pagesText : [''];
  const pageCount = normalizedPages.length;
  const pageNonWsCounts = normalizedPages.map((t) => t.replace(/\s+/g, '').length);
  const totalNonWsChars = pageNonWsCounts.reduce((sum, n) => sum + n, 0);
  const avgNonWsPerPage = totalNonWsChars / pageCount;
  const sparsePages = pageNonWsCounts.filter((n) => n < SPARSE_PAGE_NON_WS_THRESHOLD).length;
  const sparsePageRatio = sparsePages / pageCount;

  let visualPageRatio = 0;
  if (pageInspections && pageInspections.length > 0) {
    const visualPages = pageInspections.filter((p) => {
      const visibleText = Math.max(0, p.textLength - p.invisibleTextLength);
      return (
        p.imageCoverage >= VISUAL_PAGE_IMAGE_COVERAGE &&
        visibleText < VISUAL_PAGE_MAX_VISIBLE_TEXT
      );
    }).length;
    visualPageRatio = visualPages / pageInspections.length;
  }

  const mergedText = normalizeMergedPages(normalizedPages);

  if (totalNonWsChars < MIN_TOTAL_NON_WS_CHARS) {
    return {
      useFastText: false,
      reason: `total selectable text too short (${totalNonWsChars} chars)`,
      mergedText,
      pageCount,
      totalNonWsChars,
      avgNonWsPerPage,
      sparsePageRatio,
      visualPageRatio,
    };
  }

  if (avgNonWsPerPage < MIN_AVG_NON_WS_CHARS_PER_PAGE) {
    return {
      useFastText: false,
      reason: `sparse average text per page (${Math.round(avgNonWsPerPage)} chars/page across ${pageCount} pages)`,
      mergedText,
      pageCount,
      totalNonWsChars,
      avgNonWsPerPage,
      sparsePageRatio,
      visualPageRatio,
    };
  }

  if (pageCount >= 2 && sparsePageRatio >= MAX_SPARSE_PAGE_RATIO) {
    return {
      useFastText: false,
      reason: `${sparsePages}/${pageCount} pages have sparse selectable text`,
      mergedText,
      pageCount,
      totalNonWsChars,
      avgNonWsPerPage,
      sparsePageRatio,
      visualPageRatio,
    };
  }

  if (visualPageRatio >= MAX_VISUAL_PAGE_RATIO) {
    return {
      useFastText: false,
      reason: `high visual/image coverage with low visible text (${Math.round(visualPageRatio * 100)}% of pages)`,
      mergedText,
      pageCount,
      totalNonWsChars,
      avgNonWsPerPage,
      sparsePageRatio,
      visualPageRatio,
    };
  }

  const garbledCount = mergedText.match(GARBLED_GLYPH_REGEX)?.length ?? 0;
  if (garbledCount > 0) {
    return {
      useFastText: false,
      reason: `detected ${garbledCount} undecoded PDF symbol/PUA glyph(s)`,
      mergedText,
      pageCount,
      totalNonWsChars,
      avgNonWsPerPage,
      sparsePageRatio,
      visualPageRatio,
    };
  }

  const mathAlnumCount = mergedText.match(MATH_ALPHANUMERIC_REGEX)?.length ?? 0;
  const mathOperatorCount = mergedText.match(MATH_OPERATOR_OR_GREEK_REGEX)?.length ?? 0;
  if (
    mathAlnumCount >= MIN_MATH_ALPHANUMERIC_FOR_OCR ||
    mathOperatorCount >= MIN_MATH_SYMBOLS_FOR_OCR
  ) {
    return {
      useFastText: false,
      reason: `contains mathematical notation (${mathAlnumCount} math glyphs, ${mathOperatorCount} math/Greek symbols) requiring LaTeX transcription`,
      mergedText,
      pageCount,
      totalNonWsChars,
      avgNonWsPerPage,
      sparsePageRatio,
      visualPageRatio,
    };
  }

  return {
    useFastText: true,
    reason: 'sufficient selectable text across pages',
    mergedText,
    pageCount,
    totalNonWsChars,
    avgNonWsPerPage,
    sparsePageRatio,
    visualPageRatio,
  };
}

async function extractPdfViaGemini(ai: GoogleGenAI, buffer: Buffer): Promise<string> {
  if (buffer.byteLength > FILES_API_PDF_MAX_BYTES) {
    throw new Error('PDF exceeds the 50 MB limit for multimodal OCR extraction.');
  }

  if (buffer.byteLength <= INLINE_PDF_MAX_BYTES) {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: 'application/pdf',
                data: buffer.toString('base64'),
              },
            },
            { text: PDF_OCR_PROMPT },
          ],
        },
      ],
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });
    return (response.text || '').trim();
  }

  const uploaded = await ai.files.upload({
    file: new Blob([new Uint8Array(buffer)], { type: 'application/pdf' }),
    config: { mimeType: 'application/pdf' },
  });

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [
            {
              fileData: {
                fileUri: uploaded.uri,
                mimeType: uploaded.mimeType || 'application/pdf',
              },
            },
            { text: PDF_OCR_PROMPT },
          ],
        },
      ],
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });
    return (response.text || '').trim();
  } finally {
    if (uploaded.name) {
      await ai.files.delete({ name: uploaded.name }).catch(() => {});
    }
  }
}

export interface ExtractPdfDependencies {
  extractPagesText?: (data: Uint8Array) => Promise<string[]>;
  inspectPdfPages?: (data: Uint8Array) => Promise<PdfPageInspection[]>;
  getAiClient?: () => GoogleGenAI | null;
  ocrWithGemini?: (ai: GoogleGenAI, buffer: Buffer) => Promise<string>;
}

/**
 * Extracts study-ready text/Markdown from a PDF buffer using fast local text
 * extraction when pages are born-digital, and falling back to Gemini multimodal
 * OCR when pages are scanned, rasterized, or sparsely annotated.
 */
export async function extractPdfNoteContent(
  buffer: Buffer,
  deps?: ExtractPdfDependencies
): Promise<PdfNoteExtractionResult> {
  const extractPagesText =
    deps?.extractPagesText ??
    (async (data: Uint8Array) => {
      const { text } = await extractText(data, { mergePages: false });
      return Array.isArray(text) ? text : [typeof text === 'string' ? text : ''];
    });
  const inspectPdfPages =
    deps?.inspectPdfPages ??
    (async (data: Uint8Array) => {
      const { pages } = await inspectPages(data);
      return pages;
    });
  const getAiClient = deps?.getAiClient ?? getGeminiClient;
  const ocrWithGemini = deps?.ocrWithGemini ?? extractPdfViaGemini;

  const pdfBytes = new Uint8Array(buffer);
  let assessment: PdfTextAssessment | null = null;

  try {
    const [pagesText, pageInspections] = await Promise.all([
      extractPagesText(pdfBytes),
      inspectPdfPages(pdfBytes).catch(() => undefined),
    ]);
    assessment = assessPdfTextExtraction(pagesText, pageInspections);

    if (assessment.useFastText) {
      return {
        content: assessment.mergedText.slice(0, MAX_NOTE_CONTENT_CHARS),
        method: 'fast-pdf',
        reason: assessment.reason,
      };
    }
  } catch (err) {
    console.warn('[PDF Extract] unpdf inspection failed, falling back to Gemini OCR:', err);
  }

  const fallbackReason = assessment?.reason || 'local PDF parsing failed';
  const ai = getAiClient();
  if (!ai) {
    throw new Error(
      `PDF requires multimodal OCR (${fallbackReason}), but GEMINI_API_KEY is not configured.`
    );
  }

  const ocrText = await ocrWithGemini(ai, buffer);
  if (!ocrText) {
    throw new Error('Gemini OCR returned empty content for this PDF.');
  }

  return {
    content: ocrText.slice(0, MAX_NOTE_CONTENT_CHARS),
    method: 'gemini-ocr',
    reason: fallbackReason,
  };
}
