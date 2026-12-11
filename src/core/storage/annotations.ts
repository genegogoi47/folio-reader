export type ReaderTheme = 'sepia' | 'white' | 'dark';
export type ReaderFont = 'literata' | 'source-serif' | 'inter';
export type ReaderMargin = 'compact' | 'comfortable' | 'wide';
export type ReaderLayoutMode = 'hybrid' | 'original' | 'reflow';

export type ReaderPreferences = {
  theme: ReaderTheme;
  fontFamily: ReaderFont;
  fontSize: number;
  lineHeight: number;
  margin: ReaderMargin;
  layoutMode: ReaderLayoutMode;
};

export const DEFAULT_READER_PREFERENCES: ReaderPreferences = {
  theme: 'sepia',
  fontFamily: 'literata',
  fontSize: 18,
  lineHeight: 1.7,
  margin: 'comfortable',
  layoutMode: 'hybrid',
};

export type BookBookmark = {
  id: string;
  bookId: string;
  locator: string; // e.g. "page:12" or "section:3"
  pageNumber?: number;
  label: string;
  createdAt: string;
};

export type BookAnnotation = {
  id: string;
  bookId: string;
  locator: string;
  pageNumber?: number;
  quote: string;
  note?: string;
  color: 'amber' | 'sage' | 'rose';
  createdAt: string;
};

const DB_NAME = 'folio-annotations';
const DB_VERSION = 1;
const PREFS_KEY = 'folio-reader-preferences';

function openAnnotationsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('bookmarks')) {
        const store = db.createObjectStore('bookmarks', { keyPath: 'id' });
        store.createIndex('bookId', 'bookId', { unique: false });
      }
      if (!db.objectStoreNames.contains('annotations')) {
        const store = db.createObjectStore('annotations', { keyPath: 'id' });
        store.createIndex('bookId', 'bookId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open annotations storage.'));
  });
}

export function loadReaderPreferences(): ReaderPreferences {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_READER_PREFERENCES;
    return { ...DEFAULT_READER_PREFERENCES, ...(JSON.parse(raw) as Partial<ReaderPreferences>) };
  } catch {
    return DEFAULT_READER_PREFERENCES;
  }
}

export function saveReaderPreferences(prefs: ReaderPreferences): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors for lightweight UI preferences.
  }
}

export async function getBookmarksForBook(bookId: string): Promise<BookBookmark[]> {
  const db = await openAnnotationsDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('bookmarks', 'readonly');
      const index = tx.objectStore('bookmarks').index('bookId');
      const req = index.getAll(bookId);
      req.onsuccess = () => resolve((req.result as BookBookmark[]).sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
      req.onerror = () => reject(req.error ?? new Error('Could not load bookmarks.'));
    });
  } finally {
    db.close();
  }
}

export async function saveBookmark(bookmark: BookBookmark): Promise<void> {
  const db = await openAnnotationsDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('bookmarks', 'readwrite');
      tx.objectStore('bookmarks').put(bookmark);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not save bookmark.'));
    });
  } finally {
    db.close();
  }
}

export async function deleteBookmark(id: string): Promise<void> {
  const db = await openAnnotationsDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('bookmarks', 'readwrite');
      tx.objectStore('bookmarks').delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not remove bookmark.'));
    });
  } finally {
    db.close();
  }
}

export async function getAnnotationsForBook(bookId: string): Promise<BookAnnotation[]> {
  const db = await openAnnotationsDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('annotations', 'readonly');
      const index = tx.objectStore('annotations').index('bookId');
      const req = index.getAll(bookId);
      req.onsuccess = () => resolve((req.result as BookAnnotation[]).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      req.onerror = () => reject(req.error ?? new Error('Could not load highlights and notes.'));
    });
  } finally {
    db.close();
  }
}

export async function saveAnnotation(annotation: BookAnnotation): Promise<void> {
  const db = await openAnnotationsDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('annotations', 'readwrite');
      tx.objectStore('annotations').put(annotation);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not save note.'));
    });
  } finally {
    db.close();
  }
}

export async function deleteAnnotation(id: string): Promise<void> {
  const db = await openAnnotationsDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('annotations', 'readwrite');
      tx.objectStore('annotations').delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not delete note.'));
    });
  } finally {
    db.close();
  }
}
