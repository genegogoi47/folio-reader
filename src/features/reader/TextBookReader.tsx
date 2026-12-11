import { useCallback, useEffect, useRef, useState, type TouchEvent } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Headphones,
  Highlighter,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type { Book } from '../../types/book';
import { renderHighlightedText } from '../../core/pdf/highlightText';
import {
  deleteAnnotation,
  deleteBookmark,
  getAnnotationsForBook,
  getBookmarksForBook,
  loadReaderPreferences,
  saveAnnotation,
  saveBookmark,
  saveReaderPreferences,
  type BookAnnotation,
  type BookBookmark,
  type ReaderPreferences,
} from '../../core/storage/annotations';
import {
  getStoredTextBook,
  updateTextBookProgress,
  type TextBookSection,
  type TextBookTocEntry,
} from '../../core/storage/textLibrary';
import '../../styles/reader-contents.css';
import '../../styles/reader-hybrid.css';

type Props = {
  book: Book;
  onClose: () => void;
  onProgress: (book: Book) => void;
  onToast: (message: string) => void;
  onListenSection?: (book: Book, sectionIndex: number, text: string) => void;
};

export function TextBookReader({ book, onClose, onProgress, onToast, onListenSection }: Props) {
  const [sections, setSections] = useState<TextBookSection[]>([]);
  const [toc, setToc] = useState<TextBookTocEntry[]>([]);
  const [sectionIndex, setSectionIndex] = useState(Math.max(0, (book.lastPage ?? 1) - 1));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [contentsOpen, setContentsOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'contents' | 'bookmarks' | 'notes'>('contents');
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [prefs, setPrefs] = useState<ReaderPreferences>(() => loadReaderPreferences());
  const [bookmarks, setBookmarks] = useState<BookBookmark[]>([]);
  const [annotations, setAnnotations] = useState<BookAnnotation[]>([]);
  const [noteDraft, setNoteDraft] = useState('');
  const [selectedQuote, setSelectedQuote] = useState('');
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void Promise.all([
      getStoredTextBook(book.id),
      getBookmarksForBook(book.id),
      getAnnotationsForBook(book.id),
    ])
      .then(([stored, savedBm, savedAnn]) => {
        if (!active) return;
        if (!stored) {
          setError('This book could not be found in local storage.');
          setLoading(false);
          return;
        }
        setSections(stored.sections);
        setToc(stored.toc);
        setBookmarks(savedBm);
        setAnnotations(savedAnn);
        setSectionIndex(Math.max(0, Math.min(stored.sections.length - 1, (book.lastPage ?? 1) - 1)));
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Could not open this book.');
        setLoading(false);
      });
    return () => { active = false; };
  }, [book.id, book.lastPage]);

  useEffect(() => {
    if (loading || sections.length === 0) return;
    const timer = window.setTimeout(() => {
      void updateTextBookProgress(book.id, sectionIndex, sections.length)
        .then((updated) => { if (updated) onProgress(updated); })
        .catch(() => undefined);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [book.id, loading, onProgress, sectionIndex, sections.length]);

  const goToSection = useCallback((next: number) => {
    setSectionIndex(Math.max(0, Math.min(sections.length - 1, next)));
  }, [sections.length]);

  const prevSection = useCallback(() => goToSection(sectionIndex - 1), [goToSection, sectionIndex]);
  const nextSection = useCallback(() => goToSection(sectionIndex + 1), [goToSection, sectionIndex]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (event.key === 'ArrowLeft' && !contentsOpen) { event.preventDefault(); prevSection(); }
      if (event.key === 'ArrowRight' && !contentsOpen) { event.preventDefault(); nextSection(); }
      if (event.key === 'Escape') {
        if (contentsOpen) setContentsOpen(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [contentsOpen, nextSection, onClose, prevSection]);

  const updatePrefs = (patch: Partial<ReaderPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveReaderPreferences(next);
      return next;
    });
  };

  const currentSection = sections[sectionIndex];
  const currentPageNum = sectionIndex + 1;
  const totalSections = sections.length;
  const percentage = totalSections > 0 ? Math.round((currentPageNum / totalSections) * 100) : 0;
  const currentBookmark = bookmarks.find((b) => b.pageNumber === currentPageNum);

  const toggleBookmark = async () => {
    if (currentBookmark) {
      await deleteBookmark(currentBookmark.id);
      setBookmarks((prev) => prev.filter((b) => b.id !== currentBookmark.id));
      onToast(`Removed bookmark on section ${currentPageNum}.`);
    } else {
      const next: BookBookmark = {
        id: crypto.randomUUID(),
        bookId: book.id,
        locator: `section:${currentPageNum}`,
        pageNumber: currentPageNum,
        label: currentSection?.title || `Section ${currentPageNum}`,
        createdAt: new Date().toISOString(),
      };
      await saveBookmark(next);
      setBookmarks((prev) => [...prev, next]);
      onToast(`Bookmarked ${next.label}.`);
    }
  };

  const handleSaveNote = async () => {
    const trimmed = noteDraft.trim();
    const quote = selectedQuote.trim() || currentSection?.plainText.slice(0, 140).trim() || '';
    if (!trimmed && !quote) return;
    const item: BookAnnotation = {
      id: crypto.randomUUID(),
      bookId: book.id,
      locator: `section:${currentPageNum}`,
      pageNumber: currentPageNum,
      quote: quote || `Section ${currentPageNum}`,
      note: trimmed || undefined,
      color: 'amber',
      createdAt: new Date().toISOString(),
    };
    await saveAnnotation(item);
    setAnnotations((prev) => [item, ...prev]);
    setNoteDraft('');
    setSelectedQuote('');
    onToast('Saved note locally.');
  };

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    touchStartX.current = e.changedTouches[0]?.clientX ?? null;
  };
  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null) return;
    const delta = (e.changedTouches[0]?.clientX ?? touchStartX.current) - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < 55) return;
    if (delta < 0) nextSection();
    else prevSection();
  };

  return (
    <div className="pdf-reader" role="dialog" aria-modal="true" aria-label={`Reading ${book.title}`}>
      <header className="pdf-reader__topbar">
        <button className="pdf-reader__back" onClick={onClose} aria-label="Return to library">
          <ArrowLeft size={19} /> <span>Library</span>
        </button>
        <div className="pdf-reader__book-heading">
          <strong>{book.title}</strong>
          <span>{book.author} · {book.format}</span>
        </div>
        <div className="pdf-reader__top-actions">
          <button className="pdf-reader__icon" onClick={() => setContentsOpen(true)} aria-label="Open contents" title="Contents, bookmarks & notes">
            <BookOpen size={18} />
          </button>
          <button className={`pdf-reader__icon ${currentBookmark ? 'is-active' : ''}`} onClick={() => void toggleBookmark()} aria-label="Toggle bookmark" title="Bookmark section">
            <Bookmark size={17} />
          </button>
          <button className={`pdf-reader__icon ${appearanceOpen ? 'is-active' : ''}`} onClick={() => setAppearanceOpen((v) => !v)} aria-label="Appearance" title="Typography & theme">
            <SlidersHorizontal size={17} />
          </button>
          {onListenSection && currentSection && (
            <button className="pdf-reader__icon" onClick={() => onListenSection(book, currentPageNum, currentSection.plainText)} aria-label="Listen to section" title="Listen to this section">
              <Headphones size={17} />
            </button>
          )}
        </div>
      </header>

      {appearanceOpen && (
        <div className="pdf-reader__popover" role="dialog" aria-label="Reading preferences">
          <div className="pdf-reader__popover-row">
            <span className="pdf-reader__popover-label">Theme</span>
            <div className="pdf-reader__segmented">
              {(['sepia', 'white', 'dark'] as const).map((t) => (
                <button key={t} className={prefs.theme === t ? 'is-active' : ''} onClick={() => updatePrefs({ theme: t })}>
                  {t[0].toUpperCase() + t.slice(1)}
                </button>
              ))}
            </div>
          </div>
          <div className="pdf-reader__popover-row">
            <span className="pdf-reader__popover-label">Typeface</span>
            <div className="pdf-reader__segmented">
              <button className={prefs.fontFamily === 'literata' ? 'is-active' : ''} onClick={() => updatePrefs({ fontFamily: 'literata' })}>Literata</button>
              <button className={prefs.fontFamily === 'source-serif' ? 'is-active' : ''} onClick={() => updatePrefs({ fontFamily: 'source-serif' })}>Source Serif</button>
              <button className={prefs.fontFamily === 'inter' ? 'is-active' : ''} onClick={() => updatePrefs({ fontFamily: 'inter' })}>Inter</button>
            </div>
          </div>
          <div className="pdf-reader__popover-row">
            <span className="pdf-reader__popover-label">Text Size · {prefs.fontSize}px</span>
            <input type="range" min="14" max="26" value={prefs.fontSize} onChange={(e) => updatePrefs({ fontSize: Number(e.target.value) })} />
          </div>
          <div className="pdf-reader__popover-row">
            <span className="pdf-reader__popover-label">Line Spacing · {prefs.lineHeight.toFixed(1)}</span>
            <input type="range" min="1.3" max="2.1" step="0.1" value={prefs.lineHeight} onChange={(e) => updatePrefs({ lineHeight: Number(e.target.value) })} />
          </div>
          <div className="pdf-reader__popover-row">
            <span className="pdf-reader__popover-label">Margins</span>
            <div className="pdf-reader__segmented">
              {(['compact', 'comfortable', 'wide'] as const).map((m) => (
                <button key={m} className={prefs.margin === m ? 'is-active' : ''} onClick={() => updatePrefs({ margin: m })}>
                  {m[0].toUpperCase() + m.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <main className="pdf-reader__main">
        <div className="pdf-reader__stage" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
          {loading && <div className="pdf-reader__state"><span className="pdf-reader__spinner"/><strong>Opening your book…</strong></div>}
          {!loading && error && <div className="pdf-reader__state pdf-reader__state--error"><strong>Could not open book</strong><span>{error}</span><button className="button button--secondary" onClick={onClose}>Return to library</button></div>}
          {!loading && !error && currentSection && (
            <>
              <button className="pdf-reader__edge pdf-reader__edge--left" onClick={prevSection} disabled={sectionIndex <= 0} aria-label="Previous section"><ChevronLeft size={28} /></button>
              <div
                className={`pdf-reader__reflow-wrap theme-${prefs.theme}`}
                key={currentSection.id}
                onMouseUp={() => {
                  const sel = window.getSelection()?.toString().trim() ?? '';
                  if (sel.length >= 4) setSelectedQuote(sel);
                }}
              >
                <article
                  className={`pdf-reader__reflow-article font-${prefs.fontFamily} margin-${prefs.margin}`}
                  style={{ fontSize: `${prefs.fontSize}px`, lineHeight: prefs.lineHeight }}
                >
                  <div className="pdf-reader__reflow-badge">
                    <span>{currentSection.title}</span>
                    {selectedQuote && (
                      <button className="text-button" onClick={() => { setDrawerTab('notes'); setContentsOpen(true); }}>
                        <Highlighter size={12} /> Save note
                      </button>
                    )}
                  </div>
                  {currentSection.blocks.map((block, idx) => {
                    const secQuotes = annotations.filter((a) => a.pageNumber === currentPageNum).map((a) => a.quote);
                    if (block.kind === 'image') {
                      return (
                        <figure key={idx} className="epub-inline-figure">
                          <img src={block.src} alt={block.alt ?? ''} loading="lazy" />
                          {block.alt && <figcaption>{block.alt}</figcaption>}
                        </figure>
                      );
                    }
                    if (block.kind === 'quote') {
                      return <blockquote key={idx} className="epub-inline-quote">{renderHighlightedText(block.text, secQuotes)}</blockquote>;
                    }
                    return block.kind === 'heading'
                      ? <h2 key={idx}>{renderHighlightedText(block.text, secQuotes)}</h2>
                      : <p key={idx}>{renderHighlightedText(block.text, secQuotes)}</p>;
                  })}
                </article>
              </div>
              <button className="pdf-reader__edge pdf-reader__edge--right" onClick={nextSection} disabled={sectionIndex >= totalSections - 1} aria-label="Next section"><ChevronRight size={28} /></button>
            </>
          )}
        </div>
      </main>

      <footer className="pdf-reader__footer">
        <button className="pdf-reader__nav-button" onClick={prevSection} disabled={loading || sectionIndex <= 0} aria-label="Previous section"><ChevronLeft size={19} /><span>Previous</span></button>
        <div className="pdf-reader__progress">
          <div className="pdf-reader__page-label"><strong>Section {currentPageNum}</strong><span>of {totalSections}</span><span>{percentage}%</span></div>
          <input aria-label="Go to section" type="range" min="1" max={Math.max(1, totalSections)} value={currentPageNum} disabled={loading || totalSections <= 1} onChange={(e) => goToSection(Number(e.target.value) - 1)} />
        </div>
        <button className="pdf-reader__nav-button" onClick={nextSection} disabled={loading || sectionIndex >= totalSections - 1} aria-label="Next section"><span>Next</span><ChevronRight size={19} /></button>
      </footer>

      {contentsOpen && (
        <div className="pdf-reader__contents-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setContentsOpen(false); }}>
          <aside className="pdf-reader__contents-panel" role="dialog" aria-modal="true" aria-label="Contents and notes">
            <header className="pdf-reader__contents-header">
              <div>
                <span className="pdf-reader__contents-eyebrow">YOUR BOOK</span>
                <h2>{drawerTab === 'contents' ? 'Contents' : drawerTab === 'bookmarks' ? 'Bookmarks' : 'Notes'}</h2>
                <p>{drawerTab === 'contents' ? `${toc.length} chapters` : drawerTab === 'bookmarks' ? `${bookmarks.length} saved` : `${annotations.length} notes`}</p>
              </div>
              <button className="pdf-reader__contents-close" onClick={() => setContentsOpen(false)} aria-label="Close"><X size={19} /></button>
            </header>
            <div className="pdf-reader__contents-tabs" role="tablist">
              <button role="tab" aria-selected={drawerTab === 'contents'} className={drawerTab === 'contents' ? 'is-active' : ''} onClick={() => setDrawerTab('contents')}>Contents</button>
              <button role="tab" aria-selected={drawerTab === 'bookmarks'} className={drawerTab === 'bookmarks' ? 'is-active' : ''} onClick={() => setDrawerTab('bookmarks')}>Bookmarks</button>
              <button role="tab" aria-selected={drawerTab === 'notes'} className={drawerTab === 'notes' ? 'is-active' : ''} onClick={() => setDrawerTab('notes')}>Notes</button>
            </div>
            {drawerTab === 'contents' && (
              <nav className="pdf-reader__contents-list">
                {toc.map((entry, idx) => (
                  <button
                    key={`${entry.title}-${idx}`}
                    className={`pdf-reader__contents-entry ${entry.sectionIndex === sectionIndex ? 'is-active' : ''}`}
                    style={{ paddingInlineStart: `${16 + entry.level * 17}px` }}
                    onClick={() => { goToSection(entry.sectionIndex); setContentsOpen(false); }}
                  >
                    <span className="pdf-reader__contents-entry-title">{entry.title}</span>
                    <span className="pdf-reader__contents-page">{entry.sectionIndex + 1}</span>
                  </button>
                ))}
              </nav>
            )}
            {drawerTab === 'bookmarks' && (
              <div className="pdf-reader__contents-list">
                {bookmarks.map((bm) => (
                  <div key={bm.id} className="pdf-reader__note-card">
                    <div className="pdf-reader__note-card-footer">
                      <button className="text-button" onClick={() => { if (bm.pageNumber) goToSection(bm.pageNumber - 1); setContentsOpen(false); }}>{bm.label}</button>
                      <button className="icon-button" aria-label="Delete bookmark" onClick={() => { void deleteBookmark(bm.id); setBookmarks((p) => p.filter((x) => x.id !== bm.id)); }}><Trash2 size={14} /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {drawerTab === 'notes' && (
              <>
                <div className="pdf-reader__note-form">
                  {selectedQuote && <blockquote style={{ margin: 0, fontSize: 11, color: '#685e4f' }}>“{selectedQuote.slice(0, 140)}”</blockquote>}
                  <textarea placeholder="Add a note…" value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} />
                  <button className="button button--primary" onClick={() => void handleSaveNote()}>Save note</button>
                </div>
                <div className="pdf-reader__contents-list">
                  {annotations.map((ann) => (
                    <div key={ann.id} className="pdf-reader__note-card">
                      {ann.quote && <blockquote>{ann.quote}</blockquote>}
                      {ann.note && <p>{ann.note}</p>}
                      <div className="pdf-reader__note-card-footer">
                        <button className="text-button" onClick={() => { if (ann.pageNumber) goToSection(ann.pageNumber - 1); setContentsOpen(false); }}>Section {ann.pageNumber}</button>
                        <button className="icon-button" aria-label="Delete note" onClick={() => { void deleteAnnotation(ann.id); setAnnotations((p) => p.filter((x) => x.id !== ann.id)); }}><Trash2 size={14} /></button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
            <div className="pdf-reader__contents-footer">Stored locally on this device.</div>
          </aside>
        </div>
      )}
    </div>
  );
}
