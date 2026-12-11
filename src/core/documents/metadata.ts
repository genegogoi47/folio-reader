import type { Book } from '../../types/book';

/** Remove download-site suffixes and filename noise without changing legitimate title wording. */
export function cleanBookTitle(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;

  let result = value
    .normalize('NFKC')
    // Some download filenames escape parentheses and separators literally.
    .replace(/\\([()[\]{}])/g, '$1')
    .replace(/\\([._-])/g, '$1')
    .replace(/\.(?:pdf|epub)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Remove source labels when appended in brackets, such as "(PDFDrive.com)".
  result = result.replace(
    /\s*[([]\s*(?:(?:https?:\/\/)?(?:www\.)?)?[a-z0-9-]+(?:\.[a-z0-9-]+){1,3}\s*[)\]]\s*$/i,
    '',
  );

  // Remove common ebook-download labels, with or without a domain suffix.
  const knownSource = '(?:pdf[\\s_-]*drive(?:\\.com)?|pdf[\\s_-]*coffee(?:\\.com)?|z[\\s_-]*library(?:\\.org)?|anna\'?s[\\s_-]*archive(?:\\.org)?|library[\\s_-]*gen(?:\\.li)?)';
  result = result.replace(new RegExp(`\\s*[([]\\s*${knownSource}\\s*[)\\]]\\s*$`, 'i'), '');
  result = result.replace(new RegExp(`\\s*(?:[-–—|_]\\s*)?${knownSource}\\s*$`, 'i'), '');

  // Also remove a trailing bare domain or a domain separated from the title by punctuation.
  result = result.replace(
    /\s*(?:[-–—|_]\s*)?(?:(?:https?:\/\/)?(?:www\.)?)?[a-z0-9-]+(?:\.[a-z0-9-]+){1,3}\/?\s*$/i,
    '',
  );

  result = result
    .replace(/[\s._–—|,:;-]+$/g, '')
    .replace(/^[\s._–—|,:;-]+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return result || undefined;
}

export function cleanBookAuthor(value: unknown): string | undefined {
  const cleaned = cleanBookTitle(value);
  if (!cleaned) return undefined;
  if (/^(?:unknown(?: author)?|n\/?a|none|null)$/i.test(cleaned)) return undefined;
  return cleaned;
}

/** Clean imported records when restoring the library, including books imported before this fix. */
export function cleanImportedBookMetadata(book: Book): Partial<Book> {
  const title = cleanBookTitle(book.title) ?? book.title;
  const author = cleanBookAuthor(book.author) ?? book.author;
  const titleChanged = title !== book.title;
  const authorChanged = author !== book.author;
  const coverTitle = titleChanged
    ? (title.length > 34 ? `${title.slice(0, 31).trim()}…` : title).toUpperCase()
    : book.coverTitle;

  return {
    title,
    author,
    coverTitle,
    coverEyebrow: authorChanged
      ? (author === 'Unknown author' ? 'YOUR LIBRARY' : author.toUpperCase())
      : book.coverEyebrow,
  };
}
