import type { ReadAlongCue } from '../audio/readAlong';

export type StoredAudioSegment = {
  id: string;
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  locator: string;
  unitNumber?: number;
  totalUnits?: number;
  chapterId?: string;
  sectionLabel: string;
  chapterTitle?: string;
  textExcerpt: string;
  sourceText?: string;
  cues?: ReadAlongCue[];
  voiceId: string;
  voiceLabel?: string;
  bitrateKbps: number;
  durationSeconds: number;
  lastPositionSeconds?: number;
  mp3Blob: Blob;
  createdAt: string;
};

const DB_NAME = 'folio-audio-library';
const DB_VERSION = 1;
const STORE_NAME = 'audio-segments';

function openAudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('bookId', 'bookId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open local audio library.'));
  });
}

export async function saveAudioSegment(segment: StoredAudioSegment): Promise<void> {
  const db = await openAudioDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(segment);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not save generated audio.'));
    });
  } finally {
    db.close();
  }
}

export async function getAllAudioSegments(): Promise<StoredAudioSegment[]> {
  const db = await openAudioDb();
  try {
    return await new Promise((resolve, reject) => {
      const req = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredAudioSegment[]).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      req.onerror = () => reject(req.error ?? new Error('Could not load saved audio.'));
    });
  } finally {
    db.close();
  }
}

export async function updateAudioPosition(id: string, positionSeconds: number): Promise<void> {
  const db = await openAudioDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => {
        const record = req.result as StoredAudioSegment | undefined;
        if (!record) return;
        store.put({ ...record, lastPositionSeconds: Math.max(0, positionSeconds) });
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not save audio playback position.'));
    });
  } finally {
    db.close();
  }
}

export async function deleteAudioSegment(id: string): Promise<void> {
  const db = await openAudioDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not remove audio segment.'));
    });
  } finally {
    db.close();
  }
}
