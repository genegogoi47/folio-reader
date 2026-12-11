import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

import type { Book } from '../../types/book';
import { cleanBookAuthor, cleanBookTitle } from '../documents/metadata';
import { saveImportedPdf } from '../storage/pdfLibrary';
import {
  assessPageLayout,
  detectChaptersFromStructure,
  extractStructuredLines,
  type StructuredPdfPage,
} from './chapterDetection';

// Keep the worker bundled with the same pdfjs-dist version as the API.
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type PdfImportProgress = {
  phase: 'opening' | 'cover' | 'extracting' | 'saving';
  completed: number;
  total: number;
  message: string;
};

export type PdfOutlineEntry = {
  title: string;
  pageNumber?: number;
  level: number;
};

export type PdfContentsLinkEntry = PdfOutlineEntry & {
  /** Physical PDF page on which this internal contents link was found. */
  sourcePage: number;
  /** Approximate linked-text size, used only to estimate hierarchy. */
  fontSize?: number;
};

type PdfLoadingTask = ReturnType<typeof pdfjsLib.getDocument>;
export type PdfDocument = Awaited<PdfLoadingTask['promise']>;
type PdfOutlineNode = NonNullable<Awaited<ReturnType<PdfDocument['getOutline']>>>[number];

export type ImportedPdfResult = {
  book: Book;
  pageTexts: string[];
  outline: PdfOutlineEntry[];
  contentsLinks: PdfContentsLinkEntry[];
  file: Blob;
  coverBlob: Blob;
  hasSelectableText: boolean;
  likelyScanned: boolean;
};

type PositionedPdfTextItem = {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
};

type PdfLinkAnnotation = {
  subtype?: string;
  rect?: number[] | null;
  dest?: unknown;
  url?: string | null;
  unsafeUrl?: string | null;
  action?: string | null;
  title?: string;
  contents?: string;
};

function cleanString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.replace(/\s+/g, ' ').trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

function titleFromFilename(filename: string): string {
  return cleanBookTitle(filename) ?? 'Untitled PDF';
}

function coverFallbackTitle(title: string): string {
  const shortened = title.length > 34 ? `${title.slice(0, 31).trim()}…` : title;
  return shortened.toUpperCase();
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Your browser could not create a cover preview for this PDF.'));
    }, 'image/jpeg', 0.84);
  });
}

async function renderCover(document: PdfDocument): Promise<Blob> {
  const page = await document.getPage(1);
  const originalViewport = page.getViewport({ scale: 1 });
  const scale = Math.min(1.25, 520 / originalViewport.width);
  const viewport = page.getViewport({ scale });
  const canvas = window.document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Your browser could not prepare the PDF cover preview.');
  context.fillStyle = '#f5f1e8';
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, viewport, background: '#f5f1e8' }).promise;
  const blob = await canvasToBlob(canvas);
  canvas.width = 0;
  canvas.height = 0;
  page.cleanup();
  return blob;
}

async function resolveOutline(
  document: PdfDocument,
  nodes: PdfOutlineNode[] | null,
  level = 0,
): Promise<PdfOutlineEntry[]> {
  if (!nodes?.length) return [];
  const entries: PdfOutlineEntry[] = [];
  for (const node of nodes) {
    let pageNumber: number | undefined;
    try {
      const destination = typeof node.dest === 'string'
        ? await document.getDestination(node.dest)
        : node.dest;
      const pageReference = Array.isArray(destination) ? destination[0] : undefined;
      if (pageReference) pageNumber = (await document.getPageIndex(pageReference)) + 1;
    } catch {
      // Some PDFs contain broken bookmark destinations. Keep the title regardless.
    }
    const title = cleanString(node.title);
    if (title) entries.push({ title, pageNumber, level });
    if (node.items?.length) {
      entries.push(...await resolveOutline(document, node.items, level + 1));
    }
  }
  return entries;
}

function extractText(items: Array<{ str?: string; hasEOL?: boolean }>): string {
  return items.map((item) => {
    if (typeof item.str !== 'string') return '';
    return `${item.str}${item.hasEOL ? '\n' : ' '}`;
  }).join('')
    .replace(/[\t ]+\n/g, '\n')
    .replace(/[\t ]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function isLikelyContentsStart(text: string): boolean {
  const prefix = text.trimStart().slice(0, 140);
  return /^(?:(?:\d{1,3}|[ivxlcdm]{1,8})[.)\s-]+)?(?:table\s+of\s+)?contents\b/i.test(prefix);
}

export function normaliseNavigationTitle(title: string): string {
  return title.normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

type TextLineItem = {
  text: string;
  left: number;
  right: number;
  bottom: number;
  top: number;
  baseline: number;
  fontSize: number;
};

type VisualTextLine = {
  items: TextLineItem[];
  left: number;
  right: number;
  bottom: number;
  top: number;
  baseline: number;
  centerY: number;
  fontSize: number;
};

export function groupTextItemsIntoLines(items: PositionedPdfTextItem[]): VisualTextLine[] {
  const positioned: TextLineItem[] = [];
  for (const item of items) {
    if (typeof item.str !== 'string' || !item.str.trim() || !item.transform || item.transform.length < 6) continue;
    const x = item.transform[4];
    const baseline = item.transform[5];
    const fontSize = Math.hypot(item.transform[0], item.transform[1])
      || Math.hypot(item.transform[2], item.transform[3])
      || Math.abs(item.height ?? 0)
      || 10;
    const height = Math.max(Math.abs(item.height ?? 0), Math.hypot(item.transform[2], item.transform[3]), fontSize, 3);
    const width = Math.max(Math.abs(item.width ?? 0), 1);
    positioned.push({
      text: item.str.trim(),
      left: Math.min(x, x + width),
      right: Math.max(x, x + width),
      bottom: baseline - height * 0.2,
      top: baseline + height * 0.8,
      baseline,
      fontSize,
    });
  }

  positioned.sort((a, b) => (Math.abs(a.baseline - b.baseline) > 2 ? b.baseline - a.baseline : a.left - b.left));

  const lines: VisualTextLine[] = [];
  for (const item of positioned) {
    const existing = lines.find(
      (line) => Math.abs(item.baseline - line.baseline) <= Math.max(2.2, Math.min(line.fontSize, item.fontSize) * 0.35),
    );
    if (existing) {
      existing.items.push(item);
      existing.left = Math.min(existing.left, item.left);
      existing.right = Math.max(existing.right, item.right);
      existing.bottom = Math.min(existing.bottom, item.bottom);
      existing.top = Math.max(existing.top, item.top);
      existing.centerY = (existing.bottom + existing.top) / 2;
      existing.fontSize = (existing.fontSize * (existing.items.length - 1) + item.fontSize) / existing.items.length;
    } else {
      lines.push({
        items: [item],
        left: item.left,
        right: item.right,
        bottom: item.bottom,
        top: item.top,
        baseline: item.baseline,
        centerY: (item.bottom + item.top) / 2,
        fontSize: item.fontSize,
      });
    }
  }

  for (const line of lines) {
    line.items.sort((a, b) => a.left - b.left);
  }
  return lines;
}

export function textItemsInsideAnnotation(
  lines: VisualTextLine[],
  rect: number[] | null | undefined,
): { text: string; fontSize?: number } {
  if (!rect || rect.length < 4) return { text: '' };
  const rectLeft = Math.min(rect[0], rect[2]);
  const rectRight = Math.max(rect[0], rect[2]);
  const rectBottom = Math.min(rect[1], rect[3]);
  const rectTop = Math.max(rect[1], rect[3]);
  const rectHeight = Math.max(rectTop - rectBottom, 1);
  const rectCenterY = (rectBottom + rectTop) / 2;

  const candidateLines: Array<{
    line: VisualTextLine;
    items: TextLineItem[];
    distY: number;
    centerInRectStrict: boolean;
  }> = [];

  for (const line of lines) {
    const lineHeight = Math.max(line.top - line.bottom, 1);
    const overlapY = Math.max(0, Math.min(line.top, rectTop) - Math.max(line.bottom, rectBottom));
    const verticalOverlapRatio = overlapY / lineHeight;
    const centerInRect = line.centerY >= rectBottom && line.centerY <= rectTop;
    const centerInRectStrict = line.centerY >= rectBottom + 1 && line.centerY <= rectTop - 1;

    if (verticalOverlapRatio < 0.45 && !(centerInRect && verticalOverlapRatio >= 0.25)) continue;

    const lineItems = line.items.filter((item) => {
      const itemWidth = Math.max(item.right - item.left, 1);
      const overlapX = Math.max(0, Math.min(item.right, rectRight) - Math.max(item.left, rectLeft));
      const itemCenterX = (item.left + item.right) / 2;
      return (itemCenterX >= rectLeft - 1.5 && itemCenterX <= rectRight + 1.5) || overlapX / itemWidth >= 0.4;
    });

    if (lineItems.length > 0) {
      candidateLines.push({
        line,
        items: lineItems,
        distY: Math.abs(line.centerY - rectCenterY),
        centerInRectStrict,
      });
    }
  }

  if (!candidateLines.length) return { text: '' };

  // Only allow multi-line merging when the annotation rect is genuinely >= 2.1 lines tall
  // and every candidate line's vertical center falls strictly inside the rect.
  const avgLineHeight = candidateLines.reduce((sum, c) => sum + (c.line.top - c.line.bottom), 0) / candidateLines.length;
  const strictCentered = candidateLines.filter((c) => c.centerInRectStrict);
  const selectedLines =
    rectHeight >= avgLineHeight * 2.1 && strictCentered.length > 1
      ? strictCentered
      : [candidateLines.reduce((best, curr) => (curr.distY < best.distY ? curr : best))];

  const matchedItems = selectedLines.flatMap((entry) => entry.items);
  const text = matchedItems.map((item) => item.text).join(' ').replace(/\s+/g, ' ').trim();
  const fontSize = matchedItems.length
    ? matchedItems.reduce((sum, item) => sum + item.fontSize, 0) / matchedItems.length
    : undefined;
  return { text, fontSize };
}

async function resolveLinkDestination(document: PdfDocument, destinationValue: unknown): Promise<number | undefined> {
  try {
    const destination = typeof destinationValue === 'string'
      ? await document.getDestination(destinationValue)
      : destinationValue;
    if (!Array.isArray(destination) || !destination[0]) return undefined;
    return (await document.getPageIndex(destination[0])) + 1;
  } catch {
    return undefined;
  }
}

async function extractLinksFromPage(
  document: PdfDocument,
  pageNumber: number,
): Promise<PdfContentsLinkEntry[]> {
  const page = await document.getPage(pageNumber);
  try {
    const [annotations, textContent] = await Promise.all([
      page.getAnnotations({ intent: 'display' }),
      page.getTextContent(),
    ]);
    const positionedItems = textContent.items as unknown as PositionedPdfTextItem[];
    const lines = groupTextItemsIntoLines(positionedItems);
    const links = annotations as unknown as PdfLinkAnnotation[];
    const pageEntries: Array<PdfContentsLinkEntry & { sortY: number; sortX: number }> = [];

    for (const annotation of links) {
      if (annotation.subtype !== 'Link' || annotation.url || annotation.unsafeUrl) continue;
      const pageDestination = await resolveLinkDestination(document, annotation.dest);
      if (!pageDestination || pageDestination < 1 || pageDestination > document.numPages) continue;
      if (pageDestination === pageNumber) continue;

      const matched = textItemsInsideAnnotation(lines, annotation.rect);
      const title = cleanString(matched.text || annotation.contents || annotation.title);
      if (!title || title.length < 2 || /^https?:\/\//i.test(title) || /^(?:\d+|[ivxlcdm]+)$/i.test(title)) continue;

      const rect = annotation.rect ?? [];
      pageEntries.push({
        title,
        pageNumber: pageDestination,
        level: 0,
        sourcePage: pageNumber,
        fontSize: matched.fontSize,
        sortY: rect.length >= 4 ? Math.max(rect[1], rect[3]) : 0,
        sortX: rect.length >= 4 ? Math.min(rect[0], rect[2]) : 0,
      });
    }

    pageEntries.sort((a, b) => Math.abs(a.sortY - b.sortY) > 2.5
      ? b.sortY - a.sortY
      : a.sortX - b.sortX);

    return pageEntries.map((entry) => ({
      title: entry.title,
      pageNumber: entry.pageNumber,
      level: entry.level,
      sourcePage: entry.sourcePage,
      fontSize: entry.fontSize,
    }));
  } finally {
    page.cleanup();
  }
}

/**
 * Extract internal PDF hyperlinks from pages that look like a printed contents spread.
 * Only the first 100 pages are considered for the initial Contents heading; continuation
 * pages are included only while they contain internal links. No OCR or guessed page numbers
 * are used here.
 */
export async function extractPdfContentsLinks(
  document: PdfDocument,
  pageTexts: string[],
): Promise<PdfContentsLinkEntry[]> {
  const scanLimit = Math.min(pageTexts.length, 100);
  const startPages: number[] = [];
  for (let index = 0; index < scanLimit; index += 1) {
    if (isLikelyContentsStart(pageTexts[index] ?? '')) startPages.push(index + 1);
  }
  if (!startPages.length) return [];

  const starts = new Set(startPages);
  const visited = new Set<number>();
  const allEntries: PdfContentsLinkEntry[] = [];

  for (const startPage of startPages) {
    for (let offset = 0; offset < 4; offset += 1) {
      const pageNumber = startPage + offset;
      if (pageNumber > document.numPages || visited.has(pageNumber)) break;
      if (offset > 0 && starts.has(pageNumber)) break;
      visited.add(pageNumber);

      let entries: PdfContentsLinkEntry[] = [];
      try {
        entries = await extractLinksFromPage(document, pageNumber);
      } catch {
        // A malformed annotation on one page should not prevent importing the PDF.
        break;
      }

      if (offset > 0 && entries.length === 0) break;
      allEntries.push(...entries);
    }
  }

  const seen = new Set<string>();
  const unique = allEntries.filter((entry) => {
    const key = `${normaliseNavigationTitle(entry.title)}|${entry.pageNumber}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const sizes = unique.map((entry) => entry.fontSize).filter((value): value is number => typeof value === 'number' && value > 0).sort((a, b) => a - b);
  const medianSize = sizes.length ? sizes[Math.floor(sizes.length / 2)] : 0;
  const hasDistinctHeadingSizes = sizes.length > 2 && sizes[sizes.length - 1] >= medianSize * 1.2;

  return unique.map((entry) => ({
    ...entry,
    // Larger linked headings (for example, "The 1st Law") sit above their smaller entries.
    level: hasDistinctHeadingSizes && (entry.fontSize ?? 0) < medianSize * 1.12 ? 1 : 0,
  }));
}

function stripLeadingChapterPrefix(normalized: string): string {
  return normalized
    .replace(/^(?:chapter|part|section|book)\s+(?:\d+|[ivxlcdm]+)\s+/i, '')
    .replace(/^\d+\s+/, '')
    .trim();
}

function titlesReferToSameEntry(a: string, b: string): boolean {
  const normA = normaliseNavigationTitle(a);
  const normB = normaliseNavigationTitle(b);
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  const strippedA = stripLeadingChapterPrefix(normA);
  const strippedB = stripLeadingChapterPrefix(normB);
  if (strippedA.length >= 4 && strippedA === strippedB) return true;
  // Handle colon/dash-separated titles like "Introduction: My Story" vs "My Story" or "Introduction"
  const shorter = strippedA.length <= strippedB.length ? strippedA : strippedB;
  const longer = strippedA.length <= strippedB.length ? strippedB : strippedA;
  if (shorter.length >= 6 && new RegExp(`(?:^|\\s)${shorter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s|$)`).test(longer)) {
    return true;
  }
  return false;
}

function extractTitleSearchTerms(title: string): string[] {
  const full = stripLeadingChapterPrefix(normaliseNavigationTitle(title));
  const parts = title
    .split(/[:—–-]/)
    .map((p) => stripLeadingChapterPrefix(normaliseNavigationTitle(p)))
    .filter((p) => p.length >= 5);
  const terms = new Set<string>();
  if (full.length >= 5) terms.add(full);
  for (const p of parts) terms.add(p);
  return Array.from(terms);
}

function pageHeadingMatchesTitle(pageText: string, terms: string[]): boolean {
  if (!pageText || !terms.length) return false;
  const head = normaliseNavigationTitle(pageText.slice(0, 500));
  if (!head) return false;
  return terms.some((term) => head.includes(term));
}

/**
 * Verify PDF navigation destinations against extracted page text.
 * If an outline entry points to an empty/cover/title page or a contents page that does not match
 * its heading while a nearby narrative page clearly begins with that heading,
 * resolve to the verified physical PDF page number (1-based).
 */
export function verifyNavigationDestinations(
  entries: PdfOutlineEntry[],
  pageTexts: string[],
  contentsSourcePages: Set<number> = new Set(),
): PdfOutlineEntry[] {
  if (!entries.length || !pageTexts.length) return entries;

  const isContentsPage = (pageNum: number, text: string): boolean => {
    if (contentsSourcePages.has(pageNum)) return true;
    if (isLikelyContentsStart(text)) return true;
    // Also skip immediate continuation of a Contents page if it has many short title-only lines
    if (pageNum > 1 && isLikelyContentsStart(pageTexts[pageNum - 2] ?? '')) {
      const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
      const shortLines = lines.filter((l) => l.length <= 65).length;
      if (lines.length >= 5 && shortLines / lines.length >= 0.8) return true;
    }
    return false;
  };

  return entries.map((entry, idx) => {
    const terms = extractTitleSearchTerms(entry.title);
    if (!terms.length) return entry;
    const isSelfContents = /\b(?:table\s+of\s+)?contents\b/i.test(entry.title);

    const currentPage = entry.pageNumber;
    const currentText = typeof currentPage === 'number' ? (pageTexts[currentPage - 1] ?? '') : '';
    const currentHasText = currentText.replace(/\s+/g, '').length >= 40;
    const currentOnContents = typeof currentPage === 'number' && !isSelfContents && isContentsPage(currentPage, currentText);

    // If current destination has narrative text (and is not a TOC page) and its opening matches the title, trust it.
    if (typeof currentPage === 'number' && currentHasText && !currentOnContents && pageHeadingMatchesTitle(currentText, terms)) {
      return entry;
    }

    // Relocate if the current page is missing/empty/front-matter, lands on a TOC page, or lacks the heading.
    const shouldRelocate =
      typeof currentPage !== 'number' ||
      !currentHasText ||
      currentOnContents ||
      (currentPage <= 5 && !pageHeadingMatchesTitle(currentText, terms));

    if (!shouldRelocate) return entry;

    const prevVerified = entries
      .slice(0, idx)
      .reverse()
      .find((e) => {
        if (typeof e.pageNumber !== 'number') return false;
        const t = pageTexts[e.pageNumber - 1] ?? '';
        return t.trim().length >= 40 && !isContentsPage(e.pageNumber, t);
      })?.pageNumber;
    const nextVerified = entries
      .slice(idx + 1)
      .find((e) => {
        if (typeof e.pageNumber !== 'number') return false;
        const t = pageTexts[e.pageNumber - 1] ?? '';
        return t.trim().length >= 40 && !isContentsPage(e.pageNumber, t);
      })?.pageNumber;

    const minSearch = Math.max(3, prevVerified ?? 3);
    const maxSearch = Math.min(pageTexts.length, nextVerified ?? Math.min(pageTexts.length, (currentPage ?? 1) + 40));

    for (let p = minSearch; p <= maxSearch; p += 1) {
      const candidateText = pageTexts[p - 1] ?? '';
      if (candidateText.replace(/\s+/g, '').length < 60) continue;
      if (!isSelfContents && isContentsPage(p, candidateText)) continue;
      if (pageHeadingMatchesTitle(candidateText, terms)) {
        return { ...entry, pageNumber: p };
      }
    }

    return entry;
  });
}

/**
 * Canonical navigation resolver shared by both the Original PDF Reader and Audiobook Catalogue:
 * 1. Merges PDF outline with verified printed-contents internal hyperlinks.
 * 2. Verifies destinations against extracted page text so misplaced front-matter bookmarks
 *    (e.g., pointing to an image-only title page or TOC page) resolve to the true chapter start page.
 */
export function resolveVerifiedPdfNavigation(
  outline: PdfOutlineEntry[],
  contentsLinks: PdfContentsLinkEntry[],
  pageTexts: string[],
): PdfOutlineEntry[] {
  const merged = mergePdfNavigationEntries(outline, contentsLinks);
  const contentsSourcePages = new Set(contentsLinks.map((l) => l.sourcePage));
  return verifyNavigationDestinations(merged, pageTexts, contentsSourcePages);
}

/** Merge printed contents links into the PDF outline without duplicating matching titles.
 * A direct internal link destination takes precedence over a potentially inaccurate outline
 * destination for the same title. Unmatched printed links are inserted in page order.
 */
export function mergePdfNavigationEntries(
  outline: PdfOutlineEntry[],
  contentsLinks: PdfContentsLinkEntry[],
): PdfOutlineEntry[] {
  if (!contentsLinks.length) return outline;

  const unusedLinks = [...contentsLinks];
  const merged = outline.map((entry) => {
    const matchIndex = unusedLinks.findIndex(
      (link) =>
        titlesReferToSameEntry(entry.title, link.title) ||
        (entry.pageNumber && link.pageNumber === entry.pageNumber && (
          normaliseNavigationTitle(entry.title).includes(normaliseNavigationTitle(link.title)) ||
          normaliseNavigationTitle(link.title).includes(normaliseNavigationTitle(entry.title))
        )),
    );
    if (matchIndex < 0) return entry;
    const [match] = unusedLinks.splice(matchIndex, 1);
    return { ...entry, pageNumber: match.pageNumber ?? entry.pageNumber };
  });

  for (const link of unusedLinks) {
    const key = normaliseNavigationTitle(link.title);
    if (!key) continue;
    const alreadyExists = merged.some(
      (entry) =>
        titlesReferToSameEntry(entry.title, link.title) ||
        (entry.pageNumber && link.pageNumber === entry.pageNumber && (
          normaliseNavigationTitle(entry.title).includes(key) ||
          key.includes(normaliseNavigationTitle(entry.title))
        )),
    );
    if (alreadyExists) continue;

    const newEntry: PdfOutlineEntry = { title: link.title, pageNumber: link.pageNumber, level: link.level };
    if (typeof link.pageNumber === 'number') {
      const insertAt = merged.findIndex(
        (entry) => typeof entry.pageNumber === 'number' && entry.pageNumber > link.pageNumber!,
      );
      if (insertAt >= 0) {
        merged.splice(insertAt, 0, newEntry);
        continue;
      }
    }
    merged.push(newEntry);
  }
  return merged;
}

export async function importPdfFile(
  file: File,
  onProgress: (progress: PdfImportProgress) => void,
): Promise<Book> {
  if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
    throw new Error('Please choose a PDF file. EPUB import will be added in a later milestone.');
  }
  if (file.size === 0) throw new Error('This PDF is empty. Please choose another file.');
  let loadingTask: PdfLoadingTask | undefined;
  try {
    onProgress({ phase: 'opening', completed: 0, total: 1, message: 'Opening your PDF…' });
    const data = new Uint8Array(await file.arrayBuffer());
    loadingTask = pdfjsLib.getDocument({
      data,
      useSystemFonts: true,
    });
    const document = await loadingTask.promise;
    const metadataResult = await document.getMetadata();
    // PDF.js 6.x types metadata info as a generic object; narrow the fields we use.
    const info = metadataResult.info as unknown as { Title?: unknown; Author?: unknown };
    const title = cleanBookTitle(info.Title) ?? titleFromFilename(file.name);
    const author = cleanBookAuthor(info.Author) ?? 'Unknown author';
    const pageCount = document.numPages;

    onProgress({ phase: 'cover', completed: 0, total: pageCount, message: 'Preserving the original first page…' });
    const coverBlob = await renderCover(document);
    const outline = await resolveOutline(document, await document.getOutline());
    const pageTexts: string[] = [];
    const structuredPages: StructuredPdfPage[] = [];
    let pagesWithText = 0;
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      let text = '';
      let lines: StructuredPdfPage['lines'] = [];
      try {
        const content = await page.getTextContent();
        text = extractText(content.items as Array<{ str?: string; hasEOL?: boolean }>);
        lines = extractStructuredLines(
          content.items as Array<{ str?: string; transform?: number[]; width?: number; height?: number; fontName?: string }>,
          content.styles as Record<string, { fontFamily?: string }>,
        );
      } catch {
        // Preserve the page in the source PDF even if its text layer cannot be read.
      }
      const layout = assessPageLayout(pageNumber, lines, viewport.width);
      structuredPages.push({
        pageNumber,
        width: viewport.width,
        height: viewport.height,
        lines,
        hasComplexLayout: layout.hasComplexLayout,
        isFrontMatter: layout.isFrontMatter,
      });
      pageTexts.push(text);
      if (text.replace(/\s/g, '').length >= 20) pagesWithText += 1;
      page.cleanup();
      onProgress({
        phase: 'extracting',
        completed: pageNumber,
        total: pageCount,
        message: `Extracting text · page ${pageNumber} of ${pageCount}`,
      });
    }

    onProgress({ phase: 'extracting', completed: pageCount, total: pageCount, message: 'Checking linked contents entries…' });
    const contentsLinks = await extractPdfContentsLinks(document, pageTexts);
    const mergedOutline = resolveVerifiedPdfNavigation(outline, contentsLinks, pageTexts);
    const navigationEntries = detectChaptersFromStructure(structuredPages, mergedOutline);
    const hasSelectableText = pagesWithText > 0;
    const likelyScanned = pageCount > 0 && pagesWithText / pageCount < 0.35;
    const id = crypto.randomUUID();
    const addedAt = new Date().toISOString().slice(0, 10);
    const book: Book = {
      id,
      title,
      author,
      format: 'PDF',
      category: 'Unsorted',
      progress: 0,
      addedAt,
      cover: 'sand',
      coverEyebrow: author === 'Unknown author' ? 'YOUR LIBRARY' : author.toUpperCase(),
      coverTitle: coverFallbackTitle(title),
      chapterCount: navigationEntries.length || undefined,
      pageCount,
      sourceId: id,
      sourceName: file.name,
      coverImageUrl: undefined,
      isImported: true,
      hasSelectableText,
      likelyScanned,
      textPagesWithContent: pagesWithText,
    };

    onProgress({ phase: 'saving', completed: 0, total: 1, message: 'Saving your book on this device…' });
    await saveImportedPdf({
      id,
      book,
      file,
      coverBlob,
      pageTexts,
      structuredPages,
      outline: navigationEntries,
      contentsLinks,
      contentsLinksScanned: true,
      contentsLinksVersion: 3,
      importedAt: new Date().toISOString(),
    });
    return { ...book, coverImageUrl: URL.createObjectURL(coverBlob) };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'We could not read this PDF.';
    if (/password|encrypted/i.test(message)) {
      throw new Error('This PDF appears to be password-protected. Please import an unlocked copy.');
    }
    throw new Error(message || 'We could not read this PDF.');
  } finally {
    await loadingTask?.destroy().catch(() => undefined);
  }
}
