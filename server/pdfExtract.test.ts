import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GoogleGenAI } from '@google/genai';
import { assessPdfTextExtraction, extractPdfNoteContent } from './pdfExtract.ts';

describe('assessPdfTextExtraction', () => {
  it('flags multi-page annotated slide decks with only stub page labels for OCR', () => {
    const stubPages = [
      '06 ASYMPTOTIC (I)\nNote - 06 Page 1',
      ...Array.from({ length: 12 }, (_, idx) => `Note - 06 Page ${idx + 2}`),
    ];

    const result = assessPdfTextExtraction(stubPages);
    assert.equal(result.useFastText, false);
    assert.equal(result.pageCount, 13);
    assert.ok(result.totalNonWsChars > 25, 'exceeds the old 25-char global threshold');
    assert.ok(result.avgNonWsPerPage < 80);
  });

  it('flags mixed decks where half or more pages are sparse even if one page has dense text', () => {
    const pages = [
      'Course Syllabus and Overview '.repeat(25),
      'Note - 07 Page 2',
      'Note - 07 Page 3',
      'Note - 07 Page 4',
    ];

    const result = assessPdfTextExtraction(pages);
    assert.equal(result.useFastText, false);
    assert.equal(result.sparsePageRatio, 0.75);
  });

  it('flags image-heavy slides with low visible text even if invisible OCR layer exists partially', () => {
    const pages = [
      'Asymptotic Bounds O(n log n) Big-O Definition Master Theorem Recursion Tree '.repeat(3),
      'Slide 2 Diagram Notes '.repeat(8),
      'Slide 3 Proof Walkthrough '.repeat(7),
    ];
    const inspections = [
      { textLength: 180, invisibleTextLength: 140, imageCount: 1, imageCoverage: 0.85 },
      { textLength: 140, invisibleTextLength: 100, imageCount: 1, imageCoverage: 0.9 },
      { textLength: 150, invisibleTextLength: 0, imageCount: 0, imageCoverage: 0 },
    ];

    const result = assessPdfTextExtraction(pages, inspections);
    assert.equal(result.useFastText, false);
    assert.ok(result.visualPageRatio >= 0.3);
  });

  it('accepts born-digital text-rich PDFs on the fast path', () => {
    const pages = [
      'Lecture 6: Asymptotic Analysis. Big-O, Big-Omega, and Big-Theta notation formalize upper, lower, and tight bounds on algorithm running times across large inputs.',
      'Theorem: If f(n) = a_k n^k + ... + a_0 with a_k > 0, then f(n) is Theta(n^k). Proof follows by bounding lower-order terms for n >= 1 and choosing c1, c2 accordingly.',
    ];
    const inspections = [
      { textLength: 150, invisibleTextLength: 0, imageCount: 0, imageCoverage: 0 },
      { textLength: 160, invisibleTextLength: 0, imageCount: 1, imageCoverage: 0.15 },
    ];

    const result = assessPdfTextExtraction(pages, inspections);
    assert.equal(result.useFastText, true);
    assert.ok(result.mergedText.includes('Asymptotic Analysis'));
  });

  it('routes born-digital PDFs containing math symbols or PUA glyphs to Gemini OCR', () => {
    const mathPages = [
      'Lecture 4: Gradient Descent. The update rule minimizes the loss over parameters 𝑥 and 𝑦 using ∑_{𝑖=1}^𝑛 ∇𝑓(𝑥_𝑖) ≤ 𝜀 across iterations.',
      'By Cauchy-Schwarz, ∀ 𝑢, 𝑣 ∈ ℝ^𝑛 we have |⟨𝑢, 𝑣⟩| ≤ ‖𝑢‖‖𝑣‖ and convergence follows when step size λ < 2/L.',
    ];
    const puaPages = [
      'Theorem 1: Let f(x) be continuous on [a, b]. Then \uF0D5 f(x) dx equals F(b) - F(a) across the interval of integration.',
    ];

    const mathResult = assessPdfTextExtraction(mathPages);
    assert.equal(mathResult.useFastText, false);
    assert.match(mathResult.reason, /mathematical notation/);

    const puaResult = assessPdfTextExtraction(puaPages);
    assert.equal(puaResult.useFastText, false);
    assert.match(puaResult.reason, /undecoded PDF symbol/);
  });
});

describe('extractPdfNoteContent', () => {
  it('routes stub-label annotated PDFs to Gemini OCR instead of returning fast-pdf', async () => {
    let ocrCalled = false;
    const fakeAi = {} as GoogleGenAI;

    const result = await extractPdfNoteContent(Buffer.from('%PDF-fake'), {
      extractPagesText: async () => [
        '08 ASYMPTOTIC ANALYSIS (III)\nNote 08 Page 1',
        'Note 08 Page 2',
        'Note 08 Page 3',
        'Note 08 Page 4',
      ],
      inspectPdfPages: async () =>
        Array.from({ length: 4 }, () => ({
          textLength: 14,
          invisibleTextLength: 0,
          imageCount: 1,
          imageCoverage: 0.95,
        })),
      getAiClient: () => fakeAi,
      ocrWithGemini: async () => {
        ocrCalled = true;
        return '# Asymptotic Analysis (III)\n\nFull transcribed slide content and handwritten proofs.';
      },
    });

    assert.equal(ocrCalled, true);
    assert.equal(result.method, 'gemini-ocr');
    assert.ok(result.content.includes('Full transcribed slide content'));
  });

  it('uses fast-pdf without calling Gemini when pages have rich selectable text', async () => {
    let ocrCalled = false;

    const result = await extractPdfNoteContent(Buffer.from('%PDF-fake'), {
      extractPagesText: async () => [
        'Chapter 1: Recurrence Relations and the Master Method. Consider T(n) = aT(n/b) + f(n) where a >= 1 and b > 1 are constants and f(n) is asymptotically positive.',
        'Case 1: If f(n) = O(n^(log_b(a) - epsilon)) for some constant epsilon > 0, then T(n) = Theta(n^log_b(a)). Case 2 covers matching polynomial growth rates.',
      ],
      inspectPdfPages: async () => [
        { textLength: 155, invisibleTextLength: 0, imageCount: 0, imageCoverage: 0 },
        { textLength: 158, invisibleTextLength: 0, imageCount: 0, imageCoverage: 0 },
      ],
      getAiClient: () => ({}) as GoogleGenAI,
      ocrWithGemini: async () => {
        ocrCalled = true;
        return 'should not run';
      },
    });

    assert.equal(ocrCalled, false);
    assert.equal(result.method, 'fast-pdf');
    assert.ok(result.content.includes('Master Method'));
  });

  it('throws a clear error when OCR is required and GEMINI_API_KEY is missing', async () => {
    await assert.rejects(
      () =>
        extractPdfNoteContent(Buffer.from('%PDF-fake'), {
          extractPagesText: async () => ['Note - 06 Page 1', 'Note - 06 Page 2'],
          inspectPdfPages: async () => [],
          getAiClient: () => null,
        }),
      /GEMINI_API_KEY is not configured/
    );
  });
});
