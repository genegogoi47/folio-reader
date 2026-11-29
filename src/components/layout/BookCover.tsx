import type { Book } from '../../types/book';

type Props = {
  book: Pick<Book, 'cover' | 'coverEyebrow' | 'coverTitle' | 'coverSubtitle' | 'coverImageUrl' | 'title'>;
  size?: 'small' | 'medium' | 'large';
};

export function BookCover({ book, size = 'medium' }: Props) {
  return (
    <div className={`book-cover book-cover--${book.cover} book-cover--${size} ${book.coverImageUrl ? 'book-cover--image' : ''}`} aria-label={`Cover artwork for ${book.title}`}>
      {book.coverImageUrl ? (
        <img src={book.coverImageUrl} alt={`Cover of ${book.title}`} loading="lazy" />
      ) : (
        <>
          <div className="book-cover__spine" />
          <div className="book-cover__content">
            <span className="book-cover__eyebrow">{book.coverEyebrow}</span>
            <span className="book-cover__title">{book.coverTitle.split('\n').map((line) => <span key={line}>{line}</span>)}</span>
            {book.coverSubtitle && <span className="book-cover__subtitle">{book.coverSubtitle}</span>}
          </div>
          <span className="book-cover__publisher">FOLIO EDITION</span>
        </>
      )}
    </div>
  );
}
