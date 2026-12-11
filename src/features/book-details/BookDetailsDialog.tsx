import { useState } from 'react';
import { Headphones, Trash2, X } from 'lucide-react';
import type { Book } from '../../types/book';
import { BookCover } from '../../components/layout/BookCover';

type Props = {
  book: Book | null;
  onClose: () => void;
  onOpenBook: (book: Book) => void;
  onListenBook?: (book: Book) => void;
  onDeleteBook?: (book: Book) => void;
};

export function BookDetailsDialog({ book, onClose, onOpenBook, onListenBook, onDeleteBook }: Props) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  if (!book) return null;
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) { setConfirmDelete(false); onClose(); } }}>
      <section className="details-dialog" role="dialog" aria-modal="true" aria-labelledby="details-title">
        <div className="details-dialog__top"><span className="eyebrow">A BOOK IN YOUR LIBRARY</span><button className="icon-button" onClick={() => { setConfirmDelete(false); onClose(); }} aria-label="Close details"><X size={19} /></button></div>
        <div className="details-hero">
          <BookCover book={book} size="large" />
          <div className="details-meta">
            <span className="format-label">{book.format} · {book.category}</span>
            <h2 id="details-title">{book.title}</h2>
            <p>{book.author}</p>
            {(book.chapterCount || book.pageCount) && <span className="subtle-meta">{book.chapterCount ? `${book.chapterCount} outline entries` : ''}{book.chapterCount && book.pageCount ? ' · ' : ''}{book.pageCount ? `${book.pageCount} ${book.format === 'PDF' ? 'pages' : 'sections'}` : ''}{book.readingTime ? ` · ${book.readingTime}` : ''}</span>}
          </div>
        </div>
        {book.description && <div className="details-description"><p className="eyebrow">ABOUT THIS BOOK</p><p>{book.description}</p></div>}
        {book.isImported && <div className={`pdf-detection-note ${book.likelyScanned ? 'pdf-detection-note--scanned' : ''}`}>
          <strong>{book.likelyScanned ? 'Scanned or image-only pages may be present' : 'Text detected and extracted automatically'}</strong>
          <span>{book.likelyScanned ? 'The original pages are preserved. Local OCR is available inside the reader.' : `${book.textPagesWithContent ?? book.pageCount ?? 0} of ${book.pageCount ?? 0} ${book.format === 'PDF' ? 'pages' : 'sections'} contain extractable text.`}</span>
        </div>}
        <div className="details-progress"><div className="progress-head"><span>Your progress</span><strong>{book.progress}%</strong></div><div className="progress-track"><span style={{ width: `${book.progress}%` }} /></div>{book.lastOpened && <span className="subtle-meta">Last opened · {book.lastOpened}</span>}</div>
        <div className="details-actions">
          <button className="button button--primary" onClick={() => onOpenBook(book)}>{book.isImported ? 'Open book' : 'Preview book'}</button>
          {book.isImported && onListenBook && (
            <button className="button button--secondary" onClick={() => { onListenBook(book); onClose(); }}><Headphones size={17} /> Listen</button>
          )}
          {book.isImported && onDeleteBook && (
            confirmDelete ? (
              <button className="button button--secondary" style={{ borderColor: '#b94a3c', color: '#b94a3c' }} onClick={() => { onDeleteBook(book); setConfirmDelete(false); onClose(); }}>
                Confirm remove
              </button>
            ) : (
              <button className="icon-button bordered" onClick={() => setConfirmDelete(true)} aria-label="Remove book from library" title="Remove book">
                <Trash2 size={17} />
              </button>
            )
          )}
        </div>
        <div className="details-footnote">{book.isImported ? `Original ${book.format} · ${book.pageCount ?? 'Unknown'} ${book.format === 'PDF' ? 'pages' : 'sections'} · Stored on this device.` : 'Sample book shown for the design preview.'}</div>
      </section>
    </div>
  );
}
