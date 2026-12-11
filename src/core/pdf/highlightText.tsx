import type { ReactNode } from 'react';

/**
 * Safely highlight saved annotation quotes inside plain text using <mark> elements
 * without injecting raw HTML.
 */
export function renderHighlightedText(text: string, quotes: string[]): ReactNode {
  const validQuotes = quotes
    .map((q) => q.trim())
    .filter((q) => q.length >= 4);

  if (!validQuotes.length) return text;

  const lowerText = text.toLowerCase();
  const ranges: Array<{ start: number; end: number }> = [];

  for (const quote of validQuotes) {
    const idx = lowerText.indexOf(quote.toLowerCase());
    if (idx >= 0) {
      ranges.push({ start: idx, end: idx + quote.length });
    }
  }

  if (!ranges.length) return text;
  ranges.sort((a, b) => a.start - b.start);

  const nodes: ReactNode[] = [];
  let cursor = 0;

  ranges.forEach((range, i) => {
    if (range.start < cursor) return;
    if (range.start > cursor) {
      nodes.push(text.slice(cursor, range.start));
    }
    nodes.push(
      <mark key={`hl-${i}-${range.start}`} className="folio-highlight">
        {text.slice(range.start, range.end)}
      </mark>,
    );
    cursor = range.end;
  });

  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }
  return nodes;
}
