import { Bookmark, Headphones, MoreHorizontal, X } from 'lucide-react';
import type { Book } from '../../types/book';
import { BookCover } from '../../components/layout/BookCover';

type Props = { book: Book | null; onClose: () => void; onToast: (message: string) => void };

export function BookDetailsDialog({ book, onClose, onToast }: Props) {
  if (!book) return null;
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="details-dialog" role="dialog" aria-modal="true" aria-labelledby="details-title">
        <div className="details-dialog__top"><span className="eyebrow">A BOOK IN YOUR LIBRARY</span><button className="icon-button" onClick={onClose} aria-label="Close details"><X size={19} /></button></div>
        <div className="details-hero">
          <BookCover book={book} size="large" />
          <div className="details-meta">
            <span className="format-label">{book.format} · {book.category}</span>
            <h2 id="details-title">{book.title}</h2>
            <p>{book.author}</p>
            {book.chapterCount && <span className="subtle-meta">{book.chapterCount} chapters {book.readingTime ? `· ${book.readingTime}` : ''}</span>}
          </div>
        </div>
        {book.description && <div className="details-description"><p className="eyebrow">ABOUT THIS BOOK</p><p>{book.description}</p></div>}
        <div className="details-progress"><div className="progress-head"><span>Your progress</span><strong>{book.progress}%</strong></div><div className="progress-track"><span style={{ width: `${book.progress}%` }} /></div>{book.lastOpened && <span className="subtle-meta">Last opened · {book.lastOpened}</span>}</div>
        <div className="details-actions">
          <button className="button button--primary" onClick={() => { onToast('The reader will be connected in the next milestone.'); onClose(); }}>Open book</button>
          <button className="button button--secondary" onClick={() => { onToast('Audio generation will be connected in a later milestone.'); onClose(); }}><Headphones size={17} /> Listen</button>
          <button className="icon-button bordered" onClick={() => onToast('Bookmarking will be available once the reader is connected.')} aria-label="Bookmark book"><Bookmark size={18} /></button>
          <button className="icon-button bordered" onClick={() => onToast('More book actions are coming soon.')} aria-label="More actions"><MoreHorizontal size={18} /></button>
        </div>
        <div className="details-footnote">Sample book for the design preview. No real document is attached.</div>
      </section>
    </div>
  );
}
