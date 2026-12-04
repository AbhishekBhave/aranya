/**
 * Normalizes LaTeX delimiters (`\[...\]`, `\(...\)`, and standalone math environments)
 * into `$...$` / `$$...$$` outside of fenced code blocks and inline code spans so
 * remark-math + KaTeX renders equations reliably from both Gemini outputs and pasted notes.
 */
export function normalizeMathDelimiters(markdown: string): string {
  if (!markdown) return '';

  // Split around fenced code blocks (```...``` or ~~~...~~~) and inline code (`...`)
  const codeSegmentRegex = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`)/g;
  const parts = markdown.split(codeSegmentRegex);

  return parts
    .map((segment, idx) => {
      // Odd indices are matched code segments — leave untouched
      if (idx % 2 === 1) return segment;

      let out = segment;

      // Convert display math \[ ... \] -> \n\n$$\n...\n$$\n\n
      out = out.replace(/\\\[([\s\S]*?)\\\]/g, (_match, inner: string) => {
        const trimmed = inner.trim();
        return `\n\n$$\n${trimmed}\n$$\n\n`;
      });

      // Convert inline math \( ... \) -> $...$ (trimmed inner avoids Pandoc space-delimiter issues)
      out = out.replace(/\\\(([\s\S]*?)\\\)/g, (_match, inner: string) => {
        const trimmed = inner.trim();
        if (!trimmed) return '';
        return `$${trimmed}$`;
      });

      // Ensure standalone \begin{equation|align|gather|cases|matrix|pmatrix|bmatrix|vmatrix}...
      // blocks not already inside $$...$$ get wrapped for KaTeX display rendering.
      out = out.replace(
        /(^|\n)[ \t]*(\\begin\{(equation\*?|align\*?|aligned|gather\*?|cases|pmatrix|bmatrix|vmatrix)\}[\s\S]*?\\end\{\3\})[ \t]*(?=\n|$)/g,
        (full, prefix: string, envBlock: string, _envName: string, offset: number, source: string) => {
          const before = source.slice(0, offset);
          const unclosedBlockMath = (before.match(/\$\$/g)?.length ?? 0) % 2 === 1;
          if (unclosedBlockMath) return full;
          return `${prefix}$$\n${envBlock}\n$$`;
        }
      );

      return out;
    })
    .join('');
}
