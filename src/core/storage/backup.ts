import JSZip from 'jszip';
import type { Book } from '../../types/book';
import type { BookAnnotation, BookBookmark } from './annotations';
import { saveAnnotation, saveBookmark } from './annotations';
import { getAllAudioSegments, saveAudioSegment, type StoredAudioSegment } from './audioLibrary';
import { getStoredPdf, saveImportedPdf, type StoredPdfBook } from './pdfLibrary';
import { getStoredTextBook, saveImportedTextBook, type StoredTextBook } from './textLibrary';

type BackupManifest = {
  app: 'Folio';
  version: 1;
  exportedAt: string;
  pdfIds: string[];
  textIds: string[];
  audioIds: string[];
};

async function getAllFromStore<T>(dbName: string, storeName: string): Promise<T[]> {
  return new Promise((resolve) => {
    const req = window.indexedDB.open(dbName);
    req.onupgradeneeded = () => {
      // Database did not exist yet; abort so we do not create an empty v1 shell without stores.
      req.transaction?.abort();
    };
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(storeName)) {
        db.close();
        resolve([]);
        return;
      }
      const tx = db.transaction(storeName, 'readonly');
      const getAll = tx.objectStore(storeName).getAll();
      getAll.onsuccess = () => {
        db.close();
        resolve((getAll.result as T[]) ?? []);
      };
      getAll.onerror = () => {
        db.close();
        resolve([]);
      };
    };
    req.onerror = () => resolve([]);
  });
}

export async function exportFullLibraryZip(): Promise<Blob> {
  const zip = new JSZip();

  const [pdfs, texts, bookmarks, annotations, audios] = await Promise.all([
    getAllFromStore<StoredPdfBook>('folio-local-library', 'imported-pdfs'),
    getAllFromStore<StoredTextBook>('folio-text-library', 'books'),
    getAllFromStore<BookBookmark>('folio-annotations', 'bookmarks'),
    getAllFromStore<BookAnnotation>('folio-annotations', 'annotations'),
    getAllAudioSegments().catch(() => [] as StoredAudioSegment[]),
  ]);

  const manifest: BackupManifest = {
    app: 'Folio',
    version: 1,
    exportedAt: new Date().toISOString(),
    pdfIds: pdfs.map((p) => p.id),
    textIds: texts.map((t) => t.id),
    audioIds: audios.map((a) => a.id),
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('annotations.json', JSON.stringify({ bookmarks, annotations }, null, 2));

  for (const pdf of pdfs) {
    const { file, coverBlob, ...meta } = pdf;
    zip.file(`pdfs/${pdf.id}/meta.json`, JSON.stringify(meta));
    if (file instanceof Blob) {
      zip.file(`pdfs/${pdf.id}/source.pdf`, file);
    }
    if (coverBlob instanceof Blob && coverBlob.size > 0) {
      zip.file(`pdfs/${pdf.id}/cover.jpg`, coverBlob);
    }
  }

  for (const text of texts) {
    const { file, coverBlob, ...meta } = text;
    zip.file(`texts/${text.id}/meta.json`, JSON.stringify(meta));
    if (file instanceof Blob) {
      zip.file(`texts/${text.id}/source.bin`, file);
    }
    if (coverBlob instanceof Blob && coverBlob.size > 0) {
      zip.file(`texts/${text.id}/cover.bin`, coverBlob);
    }
  }

  for (const audio of audios) {
    const { mp3Blob, ...meta } = audio;
    zip.file(`audio/${audio.id}.json`, JSON.stringify(meta));
    if (mp3Blob instanceof Blob) {
      zip.file(`audio/${audio.id}.mp3`, mp3Blob);
    }
  }

  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 5 } });
}

export type RestoreSummary = {
  addedBooks: number;
  skippedBooks: number;
  addedAnnotations: number;
  addedAudio: number;
  restoredBooks: Book[];
};

export async function restoreLibraryFromZip(file: File): Promise<RestoreSummary> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const manifestRaw = await zip.file('manifest.json')?.async('string');
  if (!manifestRaw) {
    throw new Error('This archive is missing manifest.json and is not a valid Folio backup.');
  }

  const manifest = JSON.parse(manifestRaw) as Partial<BackupManifest>;
  if (manifest.app !== 'Folio' || manifest.version !== 1) {
    throw new Error('Unsupported Folio backup version.');
  }

  let addedBooks = 0;
  let skippedBooks = 0;
  let addedAnnotations = 0;
  let addedAudio = 0;
  const restoredBooks: Book[] = [];

  for (const id of manifest.pdfIds ?? []) {
    const existing = await getStoredPdf(id);
    if (existing) {
      skippedBooks += 1;
      continue;
    }
    const metaRaw = await zip.file(`pdfs/${id}/meta.json`)?.async('string');
    const sourceBytes = await zip.file(`pdfs/${id}/source.pdf`)?.async('blob');
    const coverBlob = await zip.file(`pdfs/${id}/cover.jpg`)?.async('blob');
    if (!metaRaw || !sourceBytes) continue;
    const meta = JSON.parse(metaRaw) as Omit<StoredPdfBook, 'file' | 'coverBlob'>;
    const record: StoredPdfBook = {
      ...meta,
      file: new Blob([sourceBytes], { type: 'application/pdf' }),
      coverBlob: coverBlob ?? new Blob([], { type: 'image/jpeg' }),
    };
    await saveImportedPdf(record);
    restoredBooks.push({
      ...record.book,
      coverImageUrl: coverBlob ? URL.createObjectURL(coverBlob) : undefined,
    });
    addedBooks += 1;
  }

  for (const id of manifest.textIds ?? []) {
    const existing = await getStoredTextBook(id);
    if (existing) {
      skippedBooks += 1;
      continue;
    }
    const metaRaw = await zip.file(`texts/${id}/meta.json`)?.async('string');
    const sourceBytes = await zip.file(`texts/${id}/source.bin`)?.async('blob');
    const coverBlob = await zip.file(`texts/${id}/cover.bin`)?.async('blob');
    if (!metaRaw || !sourceBytes) continue;
    const meta = JSON.parse(metaRaw) as Omit<StoredTextBook, 'file' | 'coverBlob'>;
    const record: StoredTextBook = {
      ...meta,
      file: sourceBytes,
      coverBlob: coverBlob ?? undefined,
    };
    await saveImportedTextBook(record);
    restoredBooks.push({
      ...record.book,
      coverImageUrl: coverBlob ? URL.createObjectURL(coverBlob) : undefined,
    });
    addedBooks += 1;
  }

  const annRaw = await zip.file('annotations.json')?.async('string');
  if (annRaw) {
    const parsed = JSON.parse(annRaw) as { bookmarks?: BookBookmark[]; annotations?: BookAnnotation[] };
    for (const bm of parsed.bookmarks ?? []) {
      await saveBookmark(bm);
      addedAnnotations += 1;
    }
    for (const ann of parsed.annotations ?? []) {
      await saveAnnotation(ann);
      addedAnnotations += 1;
    }
  }

  for (const id of manifest.audioIds ?? []) {
    const metaRaw = await zip.file(`audio/${id}.json`)?.async('string');
    const mp3Blob = await zip.file(`audio/${id}.mp3`)?.async('blob');
    if (!metaRaw || !mp3Blob) continue;
    const meta = JSON.parse(metaRaw) as Omit<StoredAudioSegment, 'mp3Blob'>;
    await saveAudioSegment({ ...meta, mp3Blob: new Blob([mp3Blob], { type: 'audio/mpeg' }) });
    addedAudio += 1;
  }

  return { addedBooks, skippedBooks, addedAnnotations, addedAudio, restoredBooks };
}
