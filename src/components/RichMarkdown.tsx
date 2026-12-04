import React, { useState } from 'react';
import Markdown, { defaultUrlTransform } from 'react-markdown';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import rehypeKatex from 'rehype-katex';
import { Download, Maximize2, X } from 'lucide-react';
import 'katex/dist/katex.min.css';
import { normalizeMathDelimiters } from '../lib/mathMarkdown';

export { normalizeMathDelimiters };

function safeUrlTransform(url: string): string {
  const trimmed = url.trim();
  if (
    trimmed.startsWith('/api/gemini/images/') ||
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)
  ) {
    return trimmed;
  }
  return defaultUrlTransform(trimmed);
}

interface RichMarkdownProps {
  children: string;
  className?: string;
  compact?: boolean;
}

export function RichMarkdown({ children, className = '', compact = false }: RichMarkdownProps) {
  const [lightboxImage, setLightboxImage] = useState<{ src: string; alt: string } | null>(null);
  const normalized = normalizeMathDelimiters(children || '');

  return (
    <>
      <div className={`aranya-prose ${compact ? 'aranya-prose-compact' : ''} ${className}`}>
        <Markdown
          remarkPlugins={[remarkMath, remarkGfm]}
          rehypePlugins={[
            [
              rehypeKatex,
              {
                strict: false,
                throwOnError: false,
                trust: false,
              },
            ],
          ]}
          urlTransform={safeUrlTransform}
          components={{
            table: ({ children: tableChildren }) => (
              <div className="my-3 overflow-x-auto rounded-lg border border-[#E2DBD0] bg-[#FFFDF9]">
                <table className="w-full border-collapse text-left text-xs">{tableChildren}</table>
              </div>
            ),
            thead: ({ children: theadChildren }) => (
              <thead className="bg-[#F7F4EC] border-b border-[#E2DBD0] text-[#1E221F] font-semibold">
                {theadChildren}
              </thead>
            ),
            th: ({ children: thChildren }) => (
              <th className="px-3 py-2 border-r last:border-r-0 border-[#EFEAE0]">
                {thChildren}
              </th>
            ),
            td: ({ children: tdChildren }) => (
              <td className="px-3 py-2 border-t border-r last:border-r-0 border-[#EFEAE0] align-top">
                {tdChildren}
              </td>
            ),
            img: ({ src, alt }) => {
              if (!src) return null;
              const label = alt || 'Gemini generated visual';
              return (
                <span className="block my-3 rounded-xl border border-[#E2DBD0] bg-[#F7F4EC] overflow-hidden shadow-2xs">
                  <span className="block relative group/img bg-[#FFFDF9]">
                    <img
                      src={src}
                      alt={label}
                      loading="lazy"
                      onClick={() => setLightboxImage({ src, alt: label })}
                      className="w-full max-h-[380px] object-contain mx-auto cursor-zoom-in"
                    />
                    <span className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover/img:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={() => setLightboxImage({ src, alt: label })}
                        title="Expand image"
                        className="p-1.5 rounded-lg bg-[#1E221F]/75 text-[#FFFDF9] hover:bg-[#1E221F] transition-colors"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                      </button>
                      <a
                        href={src}
                        download={`${label.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 48) || 'visual'}.png`}
                        title="Download image"
                        className="p-1.5 rounded-lg bg-[#1E221F]/75 text-[#FFFDF9] hover:bg-[#1E221F] transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </a>
                    </span>
                  </span>
                  {alt && (
                    <span className="block px-3 py-2 text-[11px] text-[#5E635C] border-t border-[#E2DBD0] bg-[#F7F4EC]">
                      {alt}
                    </span>
                  )}
                </span>
              );
            },
          }}
        >
          {normalized}
        </Markdown>
      </div>

      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-[#1E221F]/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="relative max-w-4xl w-full bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#EFEAE0] bg-[#F7F4EC]">
              <p className="text-xs font-medium text-[#1E221F] truncate">{lightboxImage.alt}</p>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={lightboxImage.src}
                  download={`${lightboxImage.alt.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 48) || 'visual'}.png`}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#2D4A3E] bg-[#E5EFE9] hover:bg-[#D5E6DC] rounded-lg"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  aria-label="Close image preview"
                  className="p-1 text-[#5E635C] hover:text-[#1E221F]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 bg-[#FFFDF9] flex items-center justify-center max-h-[80vh] overflow-auto">
              <img
                src={lightboxImage.src}
                alt={lightboxImage.alt}
                className="max-w-full max-h-[74vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
