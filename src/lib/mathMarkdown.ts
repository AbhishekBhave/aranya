/**
 * Maps Unicode Mathematical Alphanumeric Symbols (U+1D400..U+1D7FF, e.g. 𝑥, 𝑦, 𝑓, 𝟏)
 * to standard ASCII characters via NFKD so KaTeX renders PDF/OCR-extracted symbols cleanly
 * instead of falling back to raw system font glyphs.
 */
function normalizeMathAlphanumerics(text: string): string {
  return text.replace(/[\u{1D400}-\u{1D7FF}]/gu, (ch) => {
    const normalized = ch.normalize('NFKD');
    return /^[A-Za-z0-9]$/.test(normalized) ? normalized : ch;
  });
}

/**
 * Normalizes LaTeX delimiters (`\[...\]`, `\(...\)`, `$$...$$`, math fences, and
 * backtick-wrapped equations) outside of code blocks/inline code so remark-math + KaTeX
 * renders equations reliably from Gemini outputs, PDF OCR, and pasted notes.
 */
export function normalizeMathDelimiters(markdown: string): string {
  if (!markdown) return '';

  // 1. Unwrap ```latex / ```math / ```tex fenced blocks into display math blocks
  let preprocessed = markdown.replace(
    /```(?:latex|math|tex)[ \t]*\n([\s\S]*?)```/gi,
    (_match, inner: string) => {
      const stripped = inner
        .trim()
        .replace(/^\$\$\s*([\s\S]*?)\s*\$\$$/, '$1')
        .replace(/^\\\[\s*([\s\S]*?)\s*\\\]$/, '$1')
        .trim();
      return stripped ? `\n\n$$\n${stripped}\n$$\n\n` : '';
    }
  );

  // 2. Unwrap inline backtick-wrapped LaTeX (e.g. `$E = mc^2$` or `\(x^2\)`)
  preprocessed = preprocessed.replace(
    /`(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\))`/g,
    (_match, inner: string) => inner
  );

  // Split around remaining fenced code blocks (```...``` or ~~~...~~~) and inline code (`...`)
  const codeSegmentRegex = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`)/g;
  const parts = preprocessed.split(codeSegmentRegex);

  return parts
    .map((segment, idx) => {
      // Odd indices are matched code segments — leave untouched
      if (idx % 2 === 1) return segment;

      let out = normalizeMathAlphanumerics(segment);

      // Convert display math \[ ... \] -> \n\n$$\n...\n$$\n\n
      out = out.replace(/\\\[([\s\S]*?)\\\]/g, (_match, inner: string) => {
        const trimmed = inner.trim();
        return trimmed ? `\n\n$$\n${trimmed}\n$$\n\n` : '';
      });

      // Convert inline math \( ... \) -> $...$ (or display block if multiline)
      out = out.replace(/\\\(([\s\S]*?)\\\)/g, (_match, inner: string) => {
        const trimmed = inner.trim();
        if (!trimmed) return '';
        if (trimmed.includes('\n')) {
          return `\n\n$$\n${trimmed}\n$$\n\n`;
        }
        return `$${trimmed}$`;
      });

      // Normalize multiline $$ ... $$ blocks (e.g. `Text $$\n...\n$$` or `$$a = b\n+ c$$`)
      // onto clean blank-line-separated display blocks so remark-math never breaks mid-line.
      out = out.replace(/\$\$([\s\S]*?)\$\$/g, (full, inner: string) => {
        const trimmed = inner.trim();
        if (!trimmed) return full;
        if (inner.includes('\n')) {
          return `\n\n$$\n${trimmed}\n$$\n\n`;
        }
        return `$$${trimmed}$$`;
      });

      // Ensure standalone \begin{...}...\end{...} blocks not inside $$...$$ get wrapped for KaTeX.
      out = out.replace(
        /(^|\n)[ \t]*(\\begin\{(equation\*?|align\*?|aligned|gather\*?|multline\*?|split|eqnarray\*?|cases|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|matrix)\}[\s\S]*?\\end\{\3\})[ \t]*(?=\n|$)/g,
        (full, prefix: string, envBlock: string, _envName: string, offset: number, source: string) => {
          const before = source.slice(0, offset);
          const unclosedBlockMath = (before.match(/\$\$/g)?.length ?? 0) % 2 === 1;
          if (unclosedBlockMath) return full;
          return `${prefix}\n$$\n${envBlock}\n$$\n`;
        }
      );

      // Collapse excessive blank lines introduced by block normalization
      out = out.replace(/\n{3,}/g, '\n\n');

      return out;
    })
    .join('');
}
