import { createWorker, type Worker as TesseractWorker } from 'tesseract.js';
import type { PdfDocument } from '../pdf/pdfImport';

let sharedWorkerPromise: Promise<TesseractWorker> | null = null;
let progressHandler: ((status: string, progress: number) => void) | undefined;

async function getSharedOcrWorker(): Promise<TesseractWorker> {
  if (!sharedWorkerPromise) {
    sharedWorkerPromise = createWorker('eng', 1, {
      logger: (m) => {
        if (progressHandler && typeof m.progress === 'number') {
          progressHandler(m.status, Math.round(m.progress * 100));
        }
      },
    }).catch((err) => {
      sharedWorkerPromise = null;
      throw err;
    });
  }
  return sharedWorkerPromise;
}

export async function terminateOcrWorker(): Promise<void> {
  if (!sharedWorkerPromise) return;
  const pending = sharedWorkerPromise;
  sharedWorkerPromise = null;
  progressHandler = undefined;
  try {
    const worker = await pending;
    await worker.terminate();
  } catch {
    // Ignore termination errors on already-closed workers.
  }
}

/**
 * Render a single PDF page to an offscreen canvas and run Tesseract.js OCR
 * using a reusable Web Worker without blocking the main UI thread.
 */
export async function ocrPdfPage(
  pdf: PdfDocument,
  pageNumber: number,
  onProgress?: (status: string, progress: number) => void,
  signal?: AbortSignal,
): Promise<string> {
  if (signal?.aborted) throw new Error('OCR cancelled.');

  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1.75 });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    page.cleanup();
    throw new Error('Canvas 2D context is unavailable for OCR.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  try {
    await page.render({ canvas, viewport, background: '#ffffff' }).promise;
    if (signal?.aborted) throw new Error('OCR cancelled.');

    progressHandler = onProgress;
    const worker = await getSharedOcrWorker();
    if (signal?.aborted) throw new Error('OCR cancelled.');

    const result = await worker.recognize(canvas);
    return result.data.text.replace(/\n{3,}/g, '\n\n').trim();
  } catch (err) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('OCR requires English language data to be cached on first use while online.');
    }
    throw err;
  } finally {
    progressHandler = undefined;
    canvas.width = 0;
    canvas.height = 0;
    page.cleanup();
  }
}
