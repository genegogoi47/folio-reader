import { ArrowRight, ArrowUpRight, BookOpen, Plus, Search, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { BookCover } from '../../components/layout/BookCover';
import type { Book, BookCategory } from '../../types/book';

const shelves: { label: string; category: BookCategory; count: string }[] = [
  { label: 'Business & strategy', category: 'Business', count: '03 books' },
  { label: 'Personal growth', category: 'Personal growth', count: '01 book' },
  { label: 'Science & ideas', category: 'Science', count: '01 book' },
];

type Props = { books: Book[]; onImport: () => void; onOpenBook: (book: Book) => void; onToast: (message: string) => void };

export function LibraryPage({ books, onImport, onOpenBook, onToast }: Props) {
  const [query, setQuery] = useState('');
  const [activeShelf, setActiveShelf] = useState<BookCategory | 'All'>('All');
  const visibleBooks = useMemo(() => books.filter((book) => {
    const matchesQuery = `${book.title} ${book.author} ${book.category}`.toLowerCase().includes(query.toLowerCase());
    const matchesShelf = activeShelf === 'All' || book.category === activeShelf;
    return matchesQuery && matchesShelf;
  }), [books, query, activeShelf]);
  const recentBooks = [...visibleBooks].sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  const featured = books.find((book) => book.progress > 0) ?? books[0];

  return (
    <div className="library-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">SUNDAY, NOVEMBER 29</p>
          <h1>A little room for <em>good books.</em></h1>
          <p className="page-subtitle">Your own corner of the world, one page at a time.</p>
        </div>
        <div className="header-actions">
          <label className="search-field"><Search size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a book or author" aria-label="Search your library" />{query && <button onClick={() => setQuery('')} aria-label="Clear search">×</button>}</label>
          <button className="button button--primary add-book-button" onClick={onImport}><Plus size={17} /> Add a book</button>
        </div>
      </header>

      {query && <div className="search-result-note">Showing results for <strong>“{query}”</strong> · {visibleBooks.length} found</div>}

      {!query && featured && (
        <section className="continue-card" aria-labelledby="continue-title">
          <div className="continue-card__copy">
            <p className="eyebrow"><span className="eyebrow-dot" /> PICK UP WHERE YOU LEFT OFF</p>
            <h2 id="continue-title">A good idea is<br /><em>worth returning to.</em></h2>
            <p className="continue-card__book">{featured.title} <span>by {featured.author}</span></p>
            <div className="continue-progress"><div className="progress-track"><span style={{ width: `${featured.progress}%` }} /></div><div className="progress-caption"><span>{featured.progress}% complete</span><span>{featured.lastOpened ?? 'Ready when you are'}</span></div></div>
            <button className="continue-link" onClick={() => onOpenBook(featured)}>Continue reading <ArrowRight size={17} /></button>
          </div>
          <button className="continue-card__art" onClick={() => onOpenBook(featured)} aria-label={`Open ${featured.title}`}>
            <BookCover book={featured} size="large" />
            <span className="art-orbit art-orbit--one"/><span className="art-orbit art-orbit--two"/>
            <span className="art-caption">CURRENTLY READING <ArrowUpRight size={14}/></span>
          </button>
          <div className="continue-card__grain" />
        </section>
      )}

      <section className="library-section">
        <div className="section-heading"><div><p className="eyebrow">YOUR COLLECTION</p><h2>{query || activeShelf !== 'All' ? 'Books you found' : 'Recently added'}</h2></div><button className="quiet-action" onClick={() => { setActiveShelf('All'); setQuery(''); onToast('Showing your full library.'); }}>View all <ArrowRight size={15}/></button></div>
        {visibleBooks.length > 0 ? (
          <div className="book-grid">
            {recentBooks.map((book) => (
              <button className="book-card" key={book.id} onClick={() => onOpenBook(book)}>
                <div className="book-card__cover-wrap"><BookCover book={book}/><span className="book-format">{book.format}</span></div>
                <div className="book-card__info"><strong>{book.title}</strong><span>{book.author}</span>{book.progress > 0 && <div className="mini-progress"><span style={{ width: `${book.progress}%` }}/></div>}</div>
              </button>
            ))}
          </div>
        ) : (
          <div className="empty-search"><Search size={23}/><strong>No books found</strong><span>Try another title, author or shelf.</span><button className="text-button" onClick={() => { setQuery(''); setActiveShelf('All'); }}>Clear filters</button></div>
        )}
      </section>

      {!query && <section className="shelves-section">
        <div className="section-heading"><div><p className="eyebrow">A PLACE FOR EVERYTHING</p><h2>Your shelves</h2></div><button className="icon-button bordered" onClick={() => onToast('Custom shelf creation is planned for a later milestone.')} aria-label="Manage shelves"><SlidersHorizontal size={17}/></button></div>
        <div className="shelf-grid">
          {shelves.map((shelf, index) => (
            <button className={`shelf-card shelf-card--${index + 1} ${activeShelf === shelf.category ? 'is-selected' : ''}`} key={shelf.category} onClick={() => setActiveShelf(activeShelf === shelf.category ? 'All' : shelf.category)}>
              <span className="shelf-index">0{index + 1}</span><span className="shelf-icon"><BookOpen size={20}/></span><strong>{shelf.label}</strong><span className="shelf-count">{shelf.count}</span><ArrowUpRight className="shelf-arrow" size={17}/>
            </button>
          ))}
          <button className="shelf-card shelf-card--add" onClick={() => onToast('Custom shelves will be available in a later milestone.')}><span className="shelf-add-icon"><Plus size={20}/></span><strong>Create a shelf</strong><span className="shelf-count">Organise your library</span></button>
        </div>
      </section>}

      <section className="little-note"><Sparkles size={15}/><span>A quieter kind of screen time. Made for the joy of getting lost in a book.</span></section>
    </div>
  );
}
