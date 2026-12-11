import type { Book } from '../../types/book';
import { cleanImportedBookMetadata } from '../documents/metadata';
import type { StructuredPdfPage } from '../pdf/chapterDetection';
import type { PdfContentsLinkEntry, PdfOutlineEntry } from '../pdf/pdfImport';

const DATABASE_NAME = 'folio-local-library';
const DATABASE_VERSION = 1;
const STORE_NAME = 'imported-pdfs';

export type StoredPdfBook = {
  id: string;
  book: Book;
  file: Blob;
  coverBlob: Blob;
  pageTexts: string[];
  structuredPages?: StructuredPdfPage[];
  outline: PdfOutlineEntry[];
  contentsLinks?: PdfContentsLinkEntry[];
  contentsLinksScanned?: boolean;
  contentsLinksVersion?: number;
  importedAt: string;
};

function openLibraryDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('This browser does not support local book storage.'));
      return;
    }
    const request = window.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open local book storage.'));
    request.onblocked = () => reject(new Error('Local book storage is busy in another Folio tab. Close other tabs and try again.'));
  });
}

export async function saveImportedPdf(record: StoredPdfBook): Promise<void> {
  const database = await openLibraryDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).put(record);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not save this PDF on your device.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Saving this PDF was cancelled.'));
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (/quota/i.test(message)) {
      throw new Error('Your browser is running low on storage. Free up device storage and try importing again.');
    }
    throw error;
  } finally {
    database.close();
  }
}

export async function getImportedPdfBooks(): Promise<Book[]> {
  const database = await openLibraryDatabase();
  try {
    const records = await new Promise<StoredPdfBook[]>((resolve, reject) => {
      const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll();
      request.onsuccess = () => resolve(request.result as StoredPdfBook[]);
      request.onerror = () => reject(request.error ?? new Error('Could not load your saved books.'));
    });
    return records
      .sort((a, b) => b.importedAt.localeCompare(a.importedAt))
      .map((record) => ({
        ...record.book,
        ...cleanImportedBookMetadata(record.book),
        coverImageUrl: record.coverBlob instanceof Blob && record.coverBlob.size > 0
          ? URL.createObjectURL(record.coverBlob)
          : undefined,
      }));
  } finally {
    database.close();
  }
}

export async function getStoredPdf(id: string): Promise<StoredPdfBook | null> {
  const database = await openLibraryDatabase();
  try {
    return await new Promise<StoredPdfBook | null>((resolve, reject) => {
      const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(id);
      request.onsuccess = () => resolve((request.result as StoredPdfBook | undefined) ?? null);
      request.onerror = () => reject(request.error ?? new Error('Could not open the stored PDF.'));
    });
  } finally {
    database.close();
  }
}

export async function deleteImportedPdf(id: string): Promise<void> {
  const database = await openLibraryDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).delete(id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not delete this PDF.'));
    });
  } finally {
    database.close();
  }
}

/** Save the result of inspecting printed contents pages. Existing PDFs are re-indexed on first open. */
export async function updatePdfContentsLinks(
  id: string,
  contentsLinks: PdfContentsLinkEntry[],
): Promise<void> {
  const database = await openLibraryDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(id);
      request.onsuccess = () => {
        const record = request.result as StoredPdfBook | undefined;
        if (!record) return;
        store.put({ ...record, contentsLinks, contentsLinksScanned: true, contentsLinksVersion: 3 });
      };
      request.onerror = () => reject(request.error ?? new Error('Could not read the saved PDF while updating its contents.'));
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not save detected contents links.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Saving detected contents links was cancelled.'));
    });
  } finally {
    database.close();
  }
}

/** Cache OCR-extracted text for a single PDF page so it does not need to be scanned again. */
export async function updatePdfOcrPageText(
  id: string,
  pageNumber: number,
  text: string,
): Promise<void> {
  const database = await openLibraryDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(id);
      request.onsuccess = () => {
        const record = request.result as StoredPdfBook | undefined;
        if (!record) return;
        const pageTexts = [...(record.pageTexts ?? [])];
        pageTexts[pageNumber - 1] = text;
        store.put({ ...record, pageTexts });
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not save OCR text.'));
    });
  } finally {
    database.close();
  }
}

/** Persist the last-read PDF page and a percentage for the library card. */
export async function updatePdfReadingProgress(
  id: string,
  pageNumber: number,
  totalPages: number,
): Promise<Book | null> {
  const database = await openLibraryDatabase();
  try {
    return await new Promise<Book | null>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(id);
      let updatedBook: Book | null = null;
      request.onsuccess = () => {
        const record = request.result as StoredPdfBook | undefined;
        if (!record) return;
        const safePage = Math.max(1, Math.min(totalPages || 1, Math.floor(pageNumber)));
        updatedBook = {
          ...record.book,
          ...cleanImportedBookMetadata(record.book),
          lastPage: safePage,
          progress: totalPages > 0 ? Math.round((safePage / totalPages) * 100) : 0,
          lastOpened: new Date().toISOString().slice(0, 10),
        };
        store.put({ ...record, book: updatedBook });
      };
      request.onerror = () => reject(request.error ?? new Error('Could not save your reading position.'));
      transaction.oncomplete = () => resolve(updatedBook);
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not save your reading position.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Saving your reading position was cancelled.'));
    });
  } finally {
    database.close();
  }
}
