import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Book } from '../../types/book';

import { cleanBookAuthor, cleanBookTitle } from '../documents/metadata';
import { saveImportedPdf } from '../storage/pdfLibrary';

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

type PdfLoadingTask = ReturnType<typeof pdfjsLib.getDocument>;
type PdfDocument = Awaited<PdfLoadingTask['promise']>;
type PdfOutlineNode = NonNullable<Awaited<ReturnType<PdfDocument['getOutline']>>>[number];

export type ImportedPdfResult = {
  book: Book;
  pageTexts: string[];
  outline: PdfOutlineEntry[];
  file: Blob;
  coverBlob: Blob;
  hasSelectableText: boolean;
  likelyScanned: boolean;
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
    let pagesWithText = 0;
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      let text = '';
      try {
        const content = await page.getTextContent();
        text = extractText(content.items as Array<{ str?: string; hasEOL?: boolean }>);
      } catch {
        // Preserve the page in the source PDF even if its text layer cannot be read.
      }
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
      chapterCount: outline.length || undefined,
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
      outline,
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
