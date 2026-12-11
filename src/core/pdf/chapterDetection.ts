import type { PdfOutlineEntry } from './pdfImport';

export type StructuredTextLine = {
  text: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  isBold: boolean;
  isItalic: boolean;
};

export type StructuredPdfPage = {
  pageNumber: number;
  width: number;
  height: number;
  lines: StructuredTextLine[];
  imageCount?: number;
  hasComplexLayout: boolean;
  isFrontMatter: boolean;
};

type RawTextItem = {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
  fontName?: string;
};

type TextStyleMap = Record<string, { fontFamily?: string; ascent?: number; descent?: number }>;

/**
 * Group raw PDF.js text items into ordered visual lines preserving font size, weight, and coordinates.
 */
export function extractStructuredLines(
  items: RawTextItem[],
  styles: TextStyleMap = {},
): StructuredTextLine[] {
  type Fragment = {
    text: string;
    x: number;
    right: number;
    y: number;
    fontSize: number;
    isBold: boolean;
    isItalic: boolean;
  };

  const fragments: Fragment[] = [];
  for (const item of items) {
    if (typeof item.str !== 'string' || !item.str.trim() || !item.transform || item.transform.length < 6) {
      continue;
    }
    const x = item.transform[4];
    const y = item.transform[5];
    const fontSize = Math.hypot(item.transform[0], item.transform[1])
      || Math.hypot(item.transform[2], item.transform[3])
      || Math.abs(item.height ?? 0)
      || 11;
    const width = Math.max(Math.abs(item.width ?? 0), 1);
    const fontName = item.fontName ?? '';
    const fontFamily = styles[fontName]?.fontFamily ?? '';
    const fontDescriptor = `${fontName} ${fontFamily}`.toLowerCase();
    const isBold = /bold|black|heavy|semibold|demi/.test(fontDescriptor);
    const isItalic = /italic|oblique/.test(fontDescriptor);

    fragments.push({
      text: item.str.replace(/\s+/g, ' ').trim(),
      x,
      right: x + width,
      y,
      fontSize,
      isBold,
      isItalic,
    });
  }

  fragments.sort((a, b) => (Math.abs(a.y - b.y) > 2.2 ? b.y - a.y : a.x - b.x));

  const lines: Array<{
    fragments: Fragment[];
    x: number;
    right: number;
    y: number;
    fontSize: number;
    boldChars: number;
    italicChars: number;
    totalChars: number;
  }> = [];

  for (const frag of fragments) {
    const existing = lines.find(
      (line) => Math.abs(frag.y - line.y) <= Math.max(2.2, Math.min(line.fontSize, frag.fontSize) * 0.38),
    );
    const chars = frag.text.length;
    if (existing) {
      existing.fragments.push(frag);
      existing.x = Math.min(existing.x, frag.x);
      existing.right = Math.max(existing.right, frag.right);
      existing.fontSize = (existing.fontSize * existing.totalChars + frag.fontSize * chars) / (existing.totalChars + chars);
      if (frag.isBold) existing.boldChars += chars;
      if (frag.isItalic) existing.italicChars += chars;
      existing.totalChars += chars;
    } else {
      lines.push({
        fragments: [frag],
        x: frag.x,
        right: frag.right,
        y: frag.y,
        fontSize: frag.fontSize,
        boldChars: frag.isBold ? chars : 0,
        italicChars: frag.isItalic ? chars : 0,
        totalChars: chars,
      });
    }
  }

  return lines.map((line) => {
    line.fragments.sort((a, b) => a.x - b.x);
    let text = '';
    for (let i = 0; i < line.fragments.length; i += 1) {
      const curr = line.fragments[i];
      if (i === 0) {
        text = curr.text;
      } else {
        const prev = line.fragments[i - 1];
        const gap = curr.x - prev.right;
        text += gap > Math.max(1.2, curr.fontSize * 0.14) ? ` ${curr.text}` : curr.text;
      }
    }
    return {
      text: text.trim(),
      x: line.x,
      y: line.y,
      width: Math.max(1, line.right - line.x),
      fontSize: Number(line.fontSize.toFixed(2)),
      isBold: line.boldChars / Math.max(1, line.totalChars) >= 0.5,
      isItalic: line.italicChars / Math.max(1, line.totalChars) >= 0.5,
    };
  }).filter((line) => line.text.length > 0);
}

/**
 * Determine whether a PDF page should default to original-page layout in the hybrid reader
 * (e.g., cover, title/copyright front matter, sparse/illustration pages, or multi-column tables).
 */
export function assessPageLayout(
  pageNumber: number,
  lines: StructuredTextLine[],
  pageWidth: number,
): { hasComplexLayout: boolean; isFrontMatter: boolean } {
  const joined = lines.map((l) => l.text).join(' ').toLowerCase();
  const isFrontMatter =
    pageNumber <= 2 ||
    (pageNumber <= 10 && /\b(?:copyright|isbn|library of congress|all rights reserved|published by|printed in)\b/i.test(joined));

  if (lines.length === 0) {
    return { hasComplexLayout: true, isFrontMatter };
  }

  // Detect multi-column or tabular rows (multiple distinct x-clusters on the same baseline).
  const multiColumnLines = lines.filter((line) => line.width < pageWidth * 0.35).length;
  const totalChars = lines.reduce((sum, l) => sum + l.text.length, 0);
  const sparseVisualPage = totalChars < 120 && pageNumber <= 12;
  const hasComplexLayout = isFrontMatter || sparseVisualPage || (lines.length >= 8 && multiColumnLines / lines.length > 0.72);

  return { hasComplexLayout, isFrontMatter };
}

function normaliseForMatch(value: string): string {
  return value.normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Priority 3 & 4 fallback: Parse printed Table of Contents text and heading typography
 * when a PDF lacks usable bookmarks or internal TOC hyperlinks.
 */
export function detectChaptersFromStructure(
  pages: StructuredPdfPage[],
  existingEntries: PdfOutlineEntry[],
): PdfOutlineEntry[] {
  if (existingEntries.length >= 3) return existingEntries;

  // Compute median body font size across the document.
  const allFontSizes = pages.flatMap((p) => p.lines.map((l) => l.fontSize)).sort((a, b) => a - b);
  const medianFontSize = allFontSizes.length ? allFontSizes[Math.floor(allFontSizes.length / 2)] : 11;

  // Priority 3: Printed TOC text analysis (e.g. "Chapter 1: Title .... 15")
  const tocEntries: Array<{ title: string; printedPage: number }> = [];
  const tocPages = new Set<number>();
  const tocScanLimit = Math.min(pages.length, 25);
  let inToc = false;
  for (let i = 0; i < tocScanLimit; i += 1) {
    const page = pages[i];
    const header = page.lines.slice(0, 4).map((l) => l.text).join(' ');
    if (/\b(?:table\s+of\s+)?contents\b/i.test(header)) {
      inToc = true;
    } else if (inToc && tocEntries.length > 0) {
      const matchedOnPage = page.lines.filter((l) => /^(.{3,90}?)\s*(?:\.{2,}|\s{2,})\s*(\d{1,4})$/.test(l.text)).length;
      if (matchedOnPage < 2) break;
    }
    if (!inToc) continue;
    tocPages.add(page.pageNumber);

    for (const line of page.lines) {
      const match = line.text.match(/^(.{3,90}?)\s*(?:\.{2,}|\s{2,})\s*(\d{1,4})$/);
      if (!match) continue;
      const title = match[1].replace(/[.\s]+$/, '').trim();
      const printedPage = Number(match[2]);
      if (title.length >= 3 && printedPage >= 1 && printedPage <= pages.length + 40) {
        tocEntries.push({ title, printedPage });
      }
    }
  }

  if (tocEntries.length >= 3) {
    // Estimate printed-to-physical page offset by finding matching heading lines in the body.
    const offsets: number[] = [];
    for (const entry of tocEntries.slice(0, 12)) {
      const target = normaliseForMatch(entry.title);
      if (target.length < 4) continue;
      for (const page of pages) {
        if (page.pageNumber <= 2 || tocPages.has(page.pageNumber)) continue;
        const hit = page.lines.slice(0, 8).some((l) => normaliseForMatch(l.text).includes(target));
        if (hit) {
          offsets.push(page.pageNumber - entry.printedPage);
          break;
        }
      }
    }
    offsets.sort((a, b) => a - b);
    const pageOffset = offsets.length ? offsets[Math.floor(offsets.length / 2)] : 0;
    const resolved = tocEntries
      .map((entry) => ({
        title: entry.title,
        pageNumber: Math.max(1, Math.min(pages.length, entry.printedPage + pageOffset)),
        level: 0,
      }))
      .filter((entry) => entry.pageNumber >= 1 && entry.pageNumber <= pages.length);
    if (resolved.length >= 3) return resolved;
  }

  // Priority 4: Typography + structural heading recognition
  const headingPattern = /^(?:(?:chapter|part|section|book)\s+(?:\d+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten)\b|(?:introduction|preface|prologue|epilogue|conclusion|appendix|acknowledgments)\b|\d{1,2}\s+[A-Z][A-Za-z])/i;
  const detectedHeadings: PdfOutlineEntry[] = [];
  const seenPages = new Set<number>();

  for (const page of pages) {
    if (page.pageNumber <= 2 || seenPages.has(page.pageNumber)) continue;
    for (const line of page.lines.slice(0, 6)) {
      if (line.text.length < 3 || line.text.length > 90) continue;
      const isLarger = line.fontSize >= medianFontSize * 1.28;
      const isHeadingPattern = headingPattern.test(line.text);
      if ((isLarger && (line.isBold || isHeadingPattern)) || (isHeadingPattern && line.isBold && line.fontSize >= medianFontSize * 1.05)) {
        seenPages.add(page.pageNumber);
        detectedHeadings.push({
          title: line.text,
          pageNumber: page.pageNumber,
          level: /^(?:part|book)\s+/i.test(line.text) ? 0 : 1,
        });
        break;
      }
    }
  }

  return detectedHeadings.length >= 2 ? detectedHeadings : existingEntries;
}
