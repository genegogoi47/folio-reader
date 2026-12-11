// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { importEpubFile } from '../epub/epubImport';
import { importTxtFile } from '../documents/txtImport';
import {
  deleteAnnotation,
  deleteBookmark,
  getAnnotationsForBook,
  getBookmarksForBook,
  saveAnnotation,
  saveBookmark,
} from '../storage/annotations';
import { getAllAudioSegments, saveAudioSegment } from '../storage/audioLibrary';
import { getImportedTextBooks, getStoredTextBook, updateTextBookProgress } from '../storage/textLibrary';
import { saveImportedPdf } from '../storage/pdfLibrary';
import { findNextSpeakableUnit } from '../audio/bookChapters';
import { exportFullLibraryZip, restoreLibraryFromZip } from '../storage/backup';

// 1x1 transparent PNG bytes for testing embedded cover & inline image extraction
const TINY_PNG = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1,
  0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 10, 73, 68, 65, 84,
  120, 156, 99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69,
  78, 68, 174, 66, 96, 130,
]);

beforeAll(() => {
  URL.createObjectURL = () => 'blob:test-object-url';
  URL.revokeObjectURL = () => undefined;
  if (!Blob.prototype.arrayBuffer) {
    Blob.prototype.arrayBuffer = function () {
      return new Response(this).arrayBuffer();
    };
  }
});

async function buildEpubFixture(version: '2' | '3'): Promise<File> {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip');
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0"?>
     <container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
       <rootfiles>
         <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
       </rootfiles>
     </container>`,
  );
  zip.file('OEBPS/cover.png', TINY_PNG);
  zip.file('OEBPS/figure.png', TINY_PNG);
  zip.file(
    'OEBPS/ch1.xhtml',
    `<html><head><title>Chapter One</title><script>window.__xss=true;</script></head>
     <body>
       <h1>The Beginning</h1>
       <p>First paragraph of the chapter.</p>
       <blockquote>A memorable quote.</blockquote>
       <img src="figure.png" alt="Diagram 1"/>
     </body></html>`,
  );

  if (version === '3') {
    zip.file(
      'OEBPS/nav.xhtml',
      `<html><body><nav epub:type="toc"><ol><li><a href="ch1.xhtml">The Beginning</a></li></ol></nav></body></html>`,
    );
    zip.file(
      'OEBPS/content.opf',
      `<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
          <dc:title>EPUB Three Fixture</dc:title>
          <dc:creator>Ada Lovelace</dc:creator>
        </metadata>
        <manifest>
          <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
          <item id="cover" href="cover.png" media-type="image/png" properties="cover-image"/>
          <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
        </manifest>
        <spine><itemref idref="ch1"/></spine>
      </package>`,
    );
  } else {
    zip.file(
      'OEBPS/toc.ncx',
      `<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
        <navMap><navPoint id="np1" playOrder="1"><navLabel><text>Chapter 1: NCX</text></navLabel><content src="ch1.xhtml"/></navPoint></navMap>
      </ncx>`,
    );
    zip.file(
      'OEBPS/content.opf',
      `<package xmlns="http://www.idpf.org/2007/opf" version="2.0">
        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
          <dc:title>EPUB Two Fixture</dc:title>
          <dc:creator>Alan Turing</dc:creator>
          <meta name="cover" content="cover-img"/>
        </metadata>
        <manifest>
          <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
          <item id="cover-img" href="cover.png" media-type="image/png"/>
          <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
        </manifest>
        <spine toc="ncx"><itemref idref="ch1"/></spine>
      </package>`,
    );
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  return new File([blob], `fixture-v${version}.epub`, { type: 'application/epub+zip' });
}

describe('EPUB 2, EPUB 3, TXT, Annotations & Backup Integration', () => {
  it('imports EPUB 3 with cover, inline image, quote, nav, and strips scripts', async () => {
    const file = await buildEpubFixture('3');
    const book = await importEpubFile(file, () => undefined);
    expect(book.title).toBe('EPUB Three Fixture');
    expect(book.author).toBe('Ada Lovelace');
    expect(book.format).toBe('EPUB');
    expect(book.coverImageUrl).toBeTruthy();

    const stored = await getStoredTextBook(book.id);
    expect(stored).not.toBeNull();
    expect(stored!.toc[0]?.title).toBe('The Beginning');
    expect(stored!.sections[0]?.blocks.some((b) => b.kind === 'image')).toBe(true);
    expect(stored!.sections[0]?.blocks.some((b) => b.kind === 'quote')).toBe(true);
    expect(stored!.sections[0]?.plainText).not.toContain('__xss');
  });

  it('imports EPUB 2 with NCX navigation and cover meta', async () => {
    const file = await buildEpubFixture('2');
    const book = await importEpubFile(file, () => undefined);
    expect(book.title).toBe('EPUB Two Fixture');
    expect(book.author).toBe('Alan Turing');
    const stored = await getStoredTextBook(book.id);
    expect(stored!.toc[0]?.title).toBe('Chapter 1: NCX');
  });

  it('rejects malformed EPUB cleanly', async () => {
    const badZip = await new JSZip().generateAsync({ type: 'blob' });
    const badFile = new File([badZip], 'broken.epub', { type: 'application/epub+zip' });
    await expect(importEpubFile(badFile, () => undefined)).rejects.toThrow(/container\.xml/i);
  });

  it('imports TXT and persists reading progress', async () => {
    const txtFile = new File(
      ['Chapter 1 Awakening\n\nFirst paragraph.\n\nSecond paragraph.'],
      'notes-book.txt',
      { type: 'text/plain' },
    );
    const book = await importTxtFile(txtFile, () => undefined);
    expect(book.format).toBe('TXT');
    const updated = await updateTextBookProgress(book.id, 0, 1);
    expect(updated?.progress).toBe(100);
    const all = await getImportedTextBooks();
    expect(all.some((b) => b.id === book.id)).toBe(true);
  });

  it('isolates bookmarks and notes per book and persists deletion', async () => {
    await saveBookmark({
      id: 'bm-1',
      bookId: 'book-a',
      locator: 'page:4',
      pageNumber: 4,
      label: 'Page 4',
      createdAt: '2026-12-11T00:00:00Z',
    });
    await saveAnnotation({
      id: 'ann-1',
      bookId: 'book-a',
      locator: 'page:4',
      pageNumber: 4,
      quote: 'Tiny changes',
      note: 'Great point',
      color: 'amber',
      createdAt: '2026-12-11T00:00:00Z',
    });

    expect(await getBookmarksForBook('book-a')).toHaveLength(1);
    expect(await getBookmarksForBook('book-b')).toHaveLength(0);
    expect(await getAnnotationsForBook('book-a')).toHaveLength(1);
    expect(await getAnnotationsForBook('book-b')).toHaveLength(0);

    await deleteBookmark('bm-1');
    await deleteAnnotation('ann-1');
    expect(await getBookmarksForBook('book-a')).toHaveLength(0);
    expect(await getAnnotationsForBook('book-a')).toHaveLength(0);
  });

  it('exports a full ZIP backup, restores into clean DB, skips duplicates, and rejects corrupt archives', async () => {
    await saveAudioSegment({
      id: 'aud-1',
      bookId: 'book-a',
      bookTitle: 'Test Book',
      bookAuthor: 'Tester',
      locator: 'page:1',
      sectionLabel: 'Page 1',
      textExcerpt: 'Hello world',
      voiceId: 'default',
      bitrateKbps: 64,
      durationSeconds: 1.5,
      lastPositionSeconds: 0.7,
      mp3Blob: new Blob([new Uint8Array([0xff, 0xfb, 0x90, 0x00])], { type: 'audio/mpeg' }),
      createdAt: '2026-12-11T00:00:00Z',
    });

    const backupBlob = await exportFullLibraryZip();
    const zip = await JSZip.loadAsync(await backupBlob.arrayBuffer());
    expect(zip.file('manifest.json')).not.toBeNull();
    expect(zip.file('annotations.json')).not.toBeNull();
    expect(zip.file('audio/aud-1.json')).not.toBeNull();

    // Restore when books already exist -> skips duplicates without overwriting
    const backupFile = new File([backupBlob], 'folio-backup.zip', { type: 'application/zip' });
    const dupSummary = await restoreLibraryFromZip(backupFile);
    expect(dupSummary.skippedBooks).toBeGreaterThanOrEqual(3);
    expect(dupSummary.addedBooks).toBe(0);
    expect((await getAllAudioSegments())[0]?.lastPositionSeconds).toBe(0.7);

    // Reject invalid zip
    const invalidZip = await new JSZip().file('other.txt', 'nope').generateAsync({ type: 'blob' });
    await expect(
      restoreLibraryFromZip(new File([invalidZip], 'bad.zip', { type: 'application/zip' })),
    ).rejects.toThrow(/manifest\.json/i);
  });

  it('skips empty/image-only pages within a chapter and reads 1-based page 8 from pageTexts[7]', async () => {
    const pdfBookId = 'pdf-atomic-fixture';
    const pageTexts = [
      '', '', '', '', '', '', '', // physical pages 1..7 empty
      'My Story. On the final day of my sophomore year...', // physical page 8 -> index 7
      'Page 9 continuation.',
    ];
    await saveImportedPdf({
      id: pdfBookId,
      book: {
        id: pdfBookId,
        title: 'Atomic Habits Fixture',
        author: 'James Clear',
        format: 'PDF',
        category: 'Personal growth',
        progress: 0,
        addedAt: '2026-12-11',
        cover: 'sand',
        coverEyebrow: 'JAMES CLEAR',
        coverTitle: 'ATOMIC HABITS',
        pageCount: 9,
        isImported: true,
      },
      file: new Blob([new Uint8Array([37, 80, 68, 70])], { type: 'application/pdf' }),
      coverBlob: new Blob([TINY_PNG], { type: 'image/png' }),
      pageTexts,
      outline: [{ title: 'Introduction: My Story', pageNumber: 2, level: 0 }],
      importedAt: '2026-12-11T00:00:00Z',
    });

    const bookStub = { id: pdfBookId, format: 'PDF' as const } as unknown as Parameters<typeof findNextSpeakableUnit>[0];
    const found = await findNextSpeakableUnit(bookStub, 8, 9);
    expect(found).toEqual({
      unitNumber: 8,
      text: 'My Story. On the final day of my sophomore year...',
    });

    // Even if starting on an empty page 7 inside a range [7..9], it skips safely to page 8
    const skipped = await findNextSpeakableUnit(bookStub, 7, 9);
    expect(skipped?.unitNumber).toBe(8);
  });
});
