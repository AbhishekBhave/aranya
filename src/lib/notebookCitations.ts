import type { NotebookSource } from '../types/aranya';

export const ARANYA_CITE_PREFIX = '#aranya-cite:';

const PROTECTED_SEGMENT_REGEX =
  /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`|\$\$[\s\S]*?\$\$|\$[^\s$\n](?:[^$\n]*?[^\s$\n])?\$)/g;

export function injectCitationLinks(markdown: string): string {
  if (!markdown) return '';

  const segments = markdown.split(PROTECTED_SEGMENT_REGEX);

  return segments
    .map((segment, idx) => {
      // Odd indices are code blocks, inline code, or math spans — leave untouched
      if (idx % 2 === 1) return segment;

      return segment.replace(
        /\[Sources?:\s*([^\]]+)\](?!\()/gi,
        (full, rawInner: string) => {
          // Split on `;` or `, Source:` / `, Sources:` while preserving commas inside a single title
          const rawParts = rawInner.split(/\s*;\s*|\s*,\s*(?=Sources?:\s*)/i);
          const links: string[] = [];

          for (const part of rawParts) {
            const title = part.replace(/^Sources?:\s*/i, '').trim();
            if (!title) continue;
            links.push(`[Source: ${title}](${ARANYA_CITE_PREFIX}${encodeURIComponent(title)})`);
          }

          return links.length > 0 ? links.join(' ') : full;
        }
      );
    })
    .join('');
}

function tokenizeNormalized(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
}

function scoreTitleMatch(sourceTitle: string, citedTitle: string): number {
  const normSource = sourceTitle.trim().toLowerCase();
  const normQuery = citedTitle.trim().toLowerCase();
  if (!normSource || !normQuery) return 0;

  if (normSource === normQuery) return 1.0;
  if (normSource.includes(normQuery)) {
    return 0.85 + 0.1 * (normQuery.length / normSource.length);
  }
  if (normQuery.includes(normSource)) {
    return 0.8 + 0.1 * (normSource.length / normQuery.length);
  }

  const sourceTokens = new Set(tokenizeNormalized(normSource));
  const queryTokens = tokenizeNormalized(normQuery);
  if (sourceTokens.size === 0 || queryTokens.length === 0) return 0;

  let hits = 0;
  for (const tok of queryTokens) {
    if (sourceTokens.has(tok)) hits++;
  }
  if (hits === 0) return 0;

  const containment = hits / queryTokens.length;
  const jaccard = hits / (sourceTokens.size + queryTokens.length - hits);
  const combined = 0.7 * containment + 0.3 * jaccard;
  return combined >= 0.4 ? combined * 0.78 : 0;
}

function extractBestExcerpt(content: string, claimContext?: string): string {
  const trimmed = (content || '').trim();
  if (!trimmed) return '';

  const contextTokens = claimContext ? tokenizeNormalized(claimContext) : [];
  if (contextTokens.length === 0) {
    return trimmed.length > 720 ? `${trimmed.slice(0, 700).trim()}...` : trimmed;
  }

  const chunks = trimmed
    .split(/\n{2,}/)
    .map((c) => c.trim())
    .filter(Boolean);

  if (chunks.length <= 1) {
    return trimmed.length > 720 ? `${trimmed.slice(0, 700).trim()}...` : trimmed;
  }

  const uniqueQuery = Array.from(new Set(contextTokens));
  let bestChunk = chunks[0];
  let bestScore = -1;

  for (const chunk of chunks) {
    const lower = chunk.toLowerCase();
    let score = 0;
    for (const tok of uniqueQuery) {
      if (lower.includes(tok)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestChunk = chunk;
    }
  }

  const chosen = bestScore > 0 ? bestChunk : chunks[0];
  return chosen.length > 900 ? `${chosen.slice(0, 880).trim()}...` : chosen;
}

export function findMatchingSourceExcerpt(
  sources: NotebookSource[],
  citedTitle: string,
  claimContext?: string
): { source: NotebookSource | null; excerpt: string } {
  const cleanTitle = (citedTitle || '').trim();
  if (!cleanTitle || sources.length === 0) {
    return { source: null, excerpt: '' };
  }

  let bestSource: NotebookSource | null = null;
  let bestScore = 0;

  for (const src of sources) {
    const baseScore = scoreTitleMatch(src.title, cleanTitle);
    if (baseScore <= 0) continue;
    const score = baseScore + (src.enabled ? 0.01 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestSource = src;
    }
  }

  if (!bestSource) {
    return { source: null, excerpt: '' };
  }

  return {
    source: bestSource,
    excerpt: extractBestExcerpt(bestSource.content, claimContext),
  };
}
