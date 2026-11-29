import { Moon, Sun } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { BookDetailsDialog } from '../features/book-details/BookDetailsDialog';
import { ImportDialog } from '../features/import/ImportDialog';
import { LibraryPage } from '../features/library/LibraryPage';
import { PlaceholderPage } from '../features/library/PlaceholderPage';
import { MobileNav } from '../components/layout/MobileNav';
import { Sidebar, type View } from '../components/layout/Sidebar';
import { sampleBooks } from '../data/books';
import type { Book } from '../types/book';
import { getImportedPdfBooks } from '../core/storage/pdfLibrary';

const PdfReader = lazy(() => import('../features/reader/PdfReader').then((module) => ({ default: module.PdfReader })));

export default function App() {
  const [activeView, setActiveView] = useState<View>('library');
  const [isDark, setIsDark] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [readingBook, setReadingBook] = useState<Book | null>(null);
  const [toast, setToast] = useState('');
  const [importedBooks, setImportedBooks] = useState<Book[]>([]);
  const books = useMemo(() => [...importedBooks, ...sampleBooks], [importedBooks]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 3600);
  }, []);

  useEffect(() => {
    let isMounted = true;
    getImportedPdfBooks()
      .then((savedBooks) => {
        if (isMounted) setImportedBooks(savedBooks);
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'Your local library could not be loaded.';
        if (isMounted) showToast(message);
      });
    return () => { isMounted = false; };
  }, [showToast]);

  const handleImported = (book: Book) => {
    setImportedBooks((current) => [book, ...current.filter((item) => item.id !== book.id)]);
    setImportOpen(false);
    showToast(`“${book.title}” was added to your library.`);
  };

  const handleOpenBook = useCallback((book: Book) => {
    if (!book.isImported || book.format !== 'PDF') {
      showToast('This is a sample book preview. Import a PDF to try the working reader.');
      return;
    }
    setSelectedBook(null);
    setReadingBook(book);
  }, [showToast]);

  const handleReadingProgress = useCallback((updatedBook: Book) => {
    setImportedBooks((current) =>
      current.map((item) =>
        item.id === updatedBook.id
          ? {
              ...item,
              ...updatedBook,
              // Preserve the original extracted cover image URL.
              coverImageUrl: item.coverImageUrl ?? updatedBook.coverImageUrl,
            }
          : item,
      ),
    );
  }, []);

  return (
    <div className={`app-shell ${isDark ? 'theme-dark' : ''}`}>
      <Sidebar active={activeView} onNavigate={setActiveView}/>
      <main className="main-panel">
        <div className="topbar">
          <div className="topbar-breadcrumb"><span>YOUR SPACE</span><span className="breadcrumb-slash">/</span><strong>{activeView.toUpperCase()}</strong></div>
          <div className="topbar-actions"><span className="privacy-note"><span/> YOUR PRIVATE LIBRARY</span><button className="icon-button" onClick={() => setIsDark((value) => !value)} aria-label={isDark ? 'Switch to light appearance' : 'Switch to dark appearance'}>{isDark ? <Sun size={18}/> : <Moon size={18}/>}</button><button className="avatar-button" onClick={() => setActiveView('profile')} aria-label="Open profile">G</button></div>
        </div>
        {activeView === 'library' ? <LibraryPage books={books} onImport={() => setImportOpen(true)} onOpenBook={setSelectedBook} onToast={showToast}/> : <PlaceholderPage view={activeView}/>}
      </main>
      <MobileNav active={activeView} onNavigate={setActiveView}/>
      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} onImported={handleImported}/>
      <BookDetailsDialog book={selectedBook} onClose={() => setSelectedBook(null)} onToast={showToast} onOpenBook={handleOpenBook}/>
      {readingBook && (
        <Suspense fallback={<div className="pdf-reader-fallback" role="status">Opening your reader…</div>}>
          <PdfReader book={readingBook} onClose={() => setReadingBook(null)} onProgress={handleReadingProgress} onToast={showToast}/>
        </Suspense>
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
