import type { Book } from '../../types/book';
import { cleanImportedBookMetadata } from '../documents/metadata';

export type TextBookBlock =
  | { kind: 'heading' | 'paragraph' | 'quote'; text: string }
  | { kind: 'image'; text: string; src: string; alt?: string };

export type TextBookSection = {
  id: string;
  href: string;
  title: string;
  blocks: TextBookBlock[];
  plainText: string;
};

export type TextBookTocEntry = {
  title: string;
  sectionIndex: number;
  level: number;
};

export type StoredTextBook = {
  id: string;
  book: Book;
  file: Blob;
  coverBlob?: Blob;
  sections: TextBookSection[];
  toc: TextBookTocEntry[];
  importedAt: string;
};

const DB_NAME = 'folio-text-library';
const DB_VERSION = 1;
const STORE_NAME = 'books';

function openTextLibraryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open text book storage.'));
  });
}

export async function saveImportedTextBook(record: StoredTextBook): Promise<void> {
  const db = await openTextLibraryDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not save this book on your device.'));
    });
  } finally {
    db.close();
  }
}

export async function getImportedTextBooks(): Promise<Book[]> {
  const db = await openTextLibraryDb();
  try {
    const records = await new Promise<StoredTextBook[]>((resolve, reject) => {
      const req = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result as StoredTextBook[]);
      req.onerror = () => reject(req.error ?? new Error('Could not load saved EPUB/TXT books.'));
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
    db.close();
  }
}

export async function getStoredTextBook(id: string): Promise<StoredTextBook | null> {
  const db = await openTextLibraryDb();
  try {
    return await new Promise<StoredTextBook | null>((resolve, reject) => {
      const req = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as StoredTextBook | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('Could not open the stored book.'));
    });
  } finally {
    db.close();
  }
}

export async function deleteImportedTextBook(id: string): Promise<void> {
  const db = await openTextLibraryDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not delete this book.'));
    });
  } finally {
    db.close();
  }
}

export async function updateTextBookProgress(
  id: string,
  sectionIndex: number,
  totalSections: number,
): Promise<Book | null> {
  const db = await openTextLibraryDb();
  try {
    return await new Promise<Book | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      let updatedBook: Book | null = null;
      req.onsuccess = () => {
        const record = req.result as StoredTextBook | undefined;
        if (!record) return;
        const safeSection = Math.max(1, Math.min(totalSections || 1, sectionIndex + 1));
        updatedBook = {
          ...record.book,
          ...cleanImportedBookMetadata(record.book),
          lastPage: safeSection,
          progress: totalSections > 0 ? Math.round((safeSection / totalSections) * 100) : 0,
          lastOpened: new Date().toISOString().slice(0, 10),
        };
        store.put({ ...record, book: updatedBook });
      };
      tx.oncomplete = () => resolve(updatedBook);
      tx.onerror = () => reject(tx.error ?? new Error('Could not save reading progress.'));
    });
  } finally {
    db.close();
  }
}
