import { useMemo, useState } from 'react';
import { Headphones, Play, Search, SlidersHorizontal } from 'lucide-react';
import { BookCover } from '../../components/layout/BookCover';
import type { StoredAudioSegment } from '../../core/storage/audioLibrary';
import type { Book } from '../../types/book';
import '../../styles/listen.css';

type Props = {
  books: Book[];
  segments: StoredAudioSegment[];
  activeSegment: StoredAudioSegment | null;
  onSelectBook: (book: Book) => void;
  onContinueBook: (book: Book) => void;
  onOpenSettings: () => void;
};

export function ListenPage({
  books,
  segments,
  activeSegment,
  onSelectBook,
  onContinueBook,
  onOpenSettings,
}: Props) {
  const [query, setQuery] = useState('');
  const importedBooks = useMemo(() => books.filter((b) => b.isImported), [books]);

  const segmentsByBook = useMemo(() => {
    const map = new Map<string, StoredAudioSegment[]>();
    for (const seg of segments) {
      const list = map.get(seg.bookId) ?? [];
      list.push(seg);
      map.set(seg.bookId, list);
    }
    return map;
  }, [segments]);

  const continueBook = useMemo(() => {
    if (activeSegment) {
      const match = importedBooks.find((b) => b.id === activeSegment.bookId);
      if (match) return match;
    }
    if (segments.length > 0) {
      return importedBooks.find((b) => b.id === segments[0].bookId) ?? null;
    }
    return null;
  }, [activeSegment, importedBooks, segments]);

  const continueSegment = continueBook
    ? activeSegment?.bookId === continueBook.id
      ? activeSegment
      : segmentsByBook.get(continueBook.id)?.[0]
    : undefined;

  const visibleBooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return importedBooks;
    return importedBooks.filter(
      (b) => b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q),
    );
  }, [importedBooks, query]);

  const readyToListenBooks = useMemo(
    () => importedBooks.filter((b) => (segmentsByBook.get(b.id)?.length ?? 0) > 0),
    [importedBooks, segmentsByBook],
  );

  return (
    <div className="listen-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">AUDIOBOOKS</p>
          <h1>Your listening <em>space.</em></h1>
          <p className="page-subtitle">Choose a book, pick a chapter, and listen at your own pace.</p>
        </div>
        <div className="listen-header-actions">
          <label className="search-field">
            <Search size={18} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a book to listen to"
              aria-label="Search audiobooks"
            />
          </label>
          <button
            className="icon-button bordered"
            onClick={onOpenSettings}
            aria-label="Listening preferences"
            title="Voice & listening preferences"
          >
            <SlidersHorizontal size={17} />
          </button>
        </div>
      </header>

      {!query && continueBook && (
        <section className="listen-continue-card" aria-label="Continue listening">
          <div className="listen-continue-cover">
            <BookCover book={continueBook} size="medium" />
          </div>
          <div className="listen-continue-copy">
            <span className="eyebrow">CONTINUE LISTENING</span>
            <h2>{continueBook.title}</h2>
            <span className="listen-continue-meta">
              {continueBook.author}
              {continueSegment ? ` · ${continueSegment.chapterTitle ?? continueSegment.sectionLabel}` : ''}
            </span>
            <div className="listen-controls-row" style={{ marginTop: 6 }}>
              <button className="button button--primary" onClick={() => onContinueBook(continueBook)}>
                <Play size={15} /> Continue listening
              </button>
              <button className="button button--secondary" onClick={() => onSelectBook(continueBook)}>
                View chapters
              </button>
            </div>
          </div>
        </section>
      )}

      {!query && readyToListenBooks.length > 1 && (
        <section style={{ marginBottom: 30 }}>
          <div className="section-heading">
            <div>
              <p className="eyebrow">STARTED</p>
              <h2>Recently listened</h2>
            </div>
          </div>
          <div className="listen-book-grid">
            {readyToListenBooks.map((book) => (
              <button key={`recent-${book.id}`} className="listen-book-card" onClick={() => onSelectBook(book)}>
                <BookCover book={book} />
                <div className="listen-book-card__info">
                  <strong>{book.title}</strong>
                  <span>{book.author}</span>
                  <span className="listen-book-card__cta"><Play size={12} /> Continue</span>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="section-heading">
          <div>
            <p className="eyebrow">AUDIOBOOK COLLECTION</p>
            <h2>{query ? 'Matching books' : 'Your books'}</h2>
          </div>
        </div>

        {visibleBooks.length === 0 ? (
          <div className="empty-search">
            <Headphones size={24} />
            <strong>{importedBooks.length === 0 ? 'Your listening shelf is waiting' : 'No matching books'}</strong>
            <span>
              {importedBooks.length === 0
                ? 'Import a PDF, EPUB, or TXT book in Library to start listening.'
                : 'Try another title or author.'}
            </span>
          </div>
        ) : (
          <div className="listen-book-grid">
            {visibleBooks.map((book) => {
              const hasAudio = (segmentsByBook.get(book.id)?.length ?? 0) > 0;
              return (
                <button key={book.id} className="listen-book-card" onClick={() => onSelectBook(book)}>
                  <BookCover book={book} />
                  <div className="listen-book-card__info">
                    <strong>{book.title}</strong>
                    <span>{book.author}</span>
                    <span className="listen-book-card__cta">
                      <Play size={12} /> {hasAudio ? 'Continue' : 'Start listening'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
