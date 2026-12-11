import type { Book } from '../../types/book';
import { cleanBookTitle } from '../documents/metadata';
import type { DocumentImportProgress } from '../epub/epubImport';
import { saveImportedTextBook, type TextBookSection, type TextBookTocEntry } from '../storage/textLibrary';

export async function importTxtFile(
  file: File,
  onProgress: (progress: DocumentImportProgress) => void,
): Promise<Book> {
  onProgress({ phase: 'opening', completed: 0, total: 1, message: 'Reading text file…' });
  const raw = await file.text();
  const title = cleanBookTitle(file.name.replace(/\.txt$/i, '')) ?? 'Untitled Text';

  const paragraphs = raw
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const sections: TextBookSection[] = [];
  const toc: TextBookTocEntry[] = [];
  const chunkSize = 25;

  for (let i = 0; i < paragraphs.length; i += chunkSize) {
    const slice = paragraphs.slice(i, i + chunkSize);
    const secIdx = sections.length;
    const firstLine = slice[0] ?? '';
    const headingMatch = /^(?:chapter|part|section)\s+\w+/i.test(firstLine) && firstLine.length < 90;
    const secTitle = headingMatch ? firstLine : `Section ${secIdx + 1}`;
    sections.push({
      id: `txt-${secIdx + 1}`,
      href: `section-${secIdx + 1}`,
      title: secTitle,
      blocks: slice.map((text, idx) => ({
        kind: idx === 0 && headingMatch ? 'heading' : 'paragraph',
        text,
      })),
      plainText: slice.join('\n\n'),
    });
    toc.push({ title: secTitle, sectionIndex: secIdx, level: 0 });
  }

  if (sections.length === 0) {
    sections.push({
      id: 'txt-1',
      href: 'section-1',
      title: 'Section 1',
      blocks: [{ kind: 'paragraph', text: raw.trim() || 'Empty document.' }],
      plainText: raw.trim(),
    });
    toc.push({ title: 'Section 1', sectionIndex: 0, level: 0 });
  }

  const id = crypto.randomUUID();
  const book: Book = {
    id,
    title,
    author: 'Unknown author',
    format: 'TXT',
    category: 'Unsorted',
    progress: 0,
    addedAt: new Date().toISOString().slice(0, 10),
    cover: 'ink',
    coverEyebrow: 'TEXT DOCUMENT',
    coverTitle: (title.length > 34 ? `${title.slice(0, 31).trim()}…` : title).toUpperCase(),
    chapterCount: toc.length,
    pageCount: sections.length,
    sourceId: id,
    sourceName: file.name,
    isImported: true,
    hasSelectableText: true,
    likelyScanned: false,
  };

  onProgress({ phase: 'saving', completed: 1, total: 1, message: 'Saving your document locally…' });
  await saveImportedTextBook({
    id,
    book,
    file,
    sections,
    toc,
    importedAt: new Date().toISOString(),
  });

  return book;
}
