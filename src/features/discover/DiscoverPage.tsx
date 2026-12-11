import { useState } from 'react';
import { BookOpen, ExternalLink, Search, WifiOff } from 'lucide-react';
import '../../styles/listen.css';

type PublicDomainBook = {
  id: number;
  title: string;
  author: string;
  epubUrl?: string;
  webUrl: string;
  subjects?: string[];
};

const CURATED_CLASSICS: PublicDomainBook[] = [
  {
    id: 2680,
    title: 'Meditations',
    author: 'Marcus Aurelius',
    epubUrl: 'https://www.gutenberg.org/ebooks/2680.epub3.images',
    webUrl: 'https://www.gutenberg.org/ebooks/2680',
    subjects: ['Philosophy', 'Stoicism'],
  },
  {
    id: 1342,
    title: 'Pride and Prejudice',
    author: 'Jane Austen',
    epubUrl: 'https://www.gutenberg.org/ebooks/1342.epub3.images',
    webUrl: 'https://www.gutenberg.org/ebooks/1342',
    subjects: ['Classic Fiction'],
  },
  {
    id: 84,
    title: 'Frankenstein',
    author: 'Mary Wollstonecraft Shelley',
    epubUrl: 'https://www.gutenberg.org/ebooks/84.epub3.images',
    webUrl: 'https://www.gutenberg.org/ebooks/84',
    subjects: ['Gothic Fiction', 'Science Fiction'],
  },
  {
    id: 132,
    title: 'The Art of War',
    author: 'Sun Tzu',
    epubUrl: 'https://www.gutenberg.org/ebooks/132.epub3.images',
    webUrl: 'https://www.gutenberg.org/ebooks/132',
    subjects: ['Strategy', 'History'],
  },
];

export function DiscoverPage() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PublicDomainBook[]>(CURATED_CLASSICS);
  const [searching, setSearching] = useState(false);
  const [offlineNote, setOfflineNote] = useState('');

  const searchCatalog = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(CURATED_CLASSICS);
      setOfflineNote('');
      return;
    }
    setSearching(true);
    setOfflineNote('');
    try {
      const response = await fetch(`https://gutendex.com/books?search=${encodeURIComponent(trimmed)}`);
      if (!response.ok) throw new Error('Catalog lookup failed.');
      const data = (await response.json()) as {
        results?: Array<{
          id: number;
          title: string;
          authors?: Array<{ name: string }>;
          formats?: Record<string, string>;
          subjects?: string[];
        }>;
      };
      const mapped: PublicDomainBook[] = (data.results ?? []).slice(0, 12).map((item) => ({
        id: item.id,
        title: item.title,
        author: item.authors?.[0]?.name ?? 'Public domain',
        epubUrl: item.formats?.['application/epub+zip'],
        webUrl: `https://www.gutenberg.org/ebooks/${item.id}`,
        subjects: item.subjects?.slice(0, 2),
      }));
      setResults(mapped);
    } catch {
      setOfflineNote('Public catalog search is unavailable offline. Showing curated public-domain classics.');
      const q = trimmed.toLowerCase();
      setResults(
        CURATED_CLASSICS.filter(
          (b) => b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q),
        ),
      );
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="listen-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">PUBLIC DOMAIN CATALOG</p>
          <h1>Find your <em>next classic.</em></h1>
          <p className="page-subtitle">
            Browse lawful public-domain EPUBs from Project Gutenberg. Searches query Gutendex directly without sharing your private library.
          </p>
        </div>
        <form className="header-actions" onSubmit={(e) => void searchCatalog(e)}>
          <label className="search-field">
            <Search size={18} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search public-domain books"
              aria-label="Search public domain catalog"
            />
          </label>
          <button className="button button--primary" type="submit" disabled={searching}>
            {searching ? 'Searching…' : 'Search'}
          </button>
        </form>
      </header>

      {offlineNote && (
        <div className="pdf-import-message" style={{ marginBottom: 16 }}>
          <WifiOff size={16} /> <span>{offlineNote}</span>
        </div>
      )}

      <div className="audio-segment-list">
        {results.map((book) => (
          <div className="audio-segment-card" key={book.id}>
            <div className="audio-segment-meta">
              <strong>{book.title}</strong>
              <span>{book.author}{book.subjects?.length ? ` · ${book.subjects.join(', ')}` : ''}</span>
            </div>
            <div className="listen-controls-row">
              {book.epubUrl && (
                <a className="button button--primary" href={book.epubUrl} target="_blank" rel="noreferrer">
                  <BookOpen size={14} /> Download EPUB
                </a>
              )}
              <a className="button button--secondary" href={book.webUrl} target="_blank" rel="noreferrer">
                <ExternalLink size={14} /> Gutenberg
              </a>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
