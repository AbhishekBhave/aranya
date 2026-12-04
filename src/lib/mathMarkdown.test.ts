import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMathDelimiters } from './mathMarkdown.ts';

describe('normalizeMathDelimiters', () => {
  it('converts \\(...\\) inline math and \\[...\\] display math to $ and $$', () => {
    const input = 'Given \\( E = mc^2 \\), the wave equation is:\n\\[ \\nabla^2 \\psi = \\frac{1}{c^2} \\frac{\\partial^2 \\psi}{\\partial t^2} \\]';
    const out = normalizeMathDelimiters(input);
    assert.ok(out.includes('$E = mc^2$'));
    assert.ok(out.includes('$$\n\\nabla^2 \\psi = \\frac{1}{c^2} \\frac{\\partial^2 \\psi}{\\partial t^2}\n$$'));
  });

  it('wraps standalone LaTeX environments in $$...$$ when not already wrapped', () => {
    const input = 'Derivation:\n\\begin{aligned}\na &= b + c \\\\\nd &= e + f\n\\end{aligned}\nDone.';
    const out = normalizeMathDelimiters(input);
    assert.ok(out.includes('$$\n\\begin{aligned}\na &= b + c \\\\\nd &= e + f\n\\end{aligned}\n$$'));
  });

  it('does not double-wrap environments already inside $$...$$', () => {
    const input = '$$\n\\begin{aligned}\nx &= 1\n\\end{aligned}\n$$';
    const out = normalizeMathDelimiters(input);
    assert.equal(out.match(/\$\$/g)?.length, 2);
  });

  it('leaves fenced code blocks and inline code untouched', () => {
    const input = 'Use `\\(not_math\\)`? No, wait—non-math code `const x = 1;` and:\n```ts\nconst s = "\\[not_math\\]";\n```\nOutside: \\(a^2 + b^2 = c^2\\).';
    const out = normalizeMathDelimiters(input);
    assert.ok(out.includes('`const x = 1;`'));
    assert.ok(out.includes('const s = "\\[not_math\\]";'));
    assert.ok(out.includes('Outside: $a^2 + b^2 = c^2$.'));
  });

  it('unwraps backtick-wrapped math, latex code fences, multiline $$ blocks, and Unicode math alphanumerics', () => {
    const input = [
      'Inline backtick: `$E = mc^2$` and `\\(a + b\\)`.',
      '```latex\n\\int_0^1 x^2 dx = \\frac{1}{3}\n```',
      'Formula: $$\n\\sum_{i=1}^n x_i\n$$',
      'Unicode math: $𝑓(𝑥) = 𝑦^2$',
    ].join('\n\n');

    const out = normalizeMathDelimiters(input);
    assert.ok(out.includes('Inline backtick: $E = mc^2$ and $a + b$.'));
    assert.ok(out.includes('$$\n\\int_0^1 x^2 dx = \\frac{1}{3}\n$$'));
    assert.ok(out.includes('Formula: \n\n$$\n\\sum_{i=1}^n x_i\n$$'));
    assert.ok(out.includes('$f(x) = y^2$'));
  });
});
