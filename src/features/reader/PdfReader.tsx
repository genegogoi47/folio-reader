import { useCallback, useEffect, useRef, useState, type TouchEvent } from 'react';

import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  Headphones,
  Highlighter,
  Layers,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

import type { Book } from '../../types/book';
import type { StructuredPdfPage } from '../../core/pdf/chapterDetection';
import { renderHighlightedText } from '../../core/pdf/highlightText';
import { buildReflowBlocks } from '../../core/pdf/reflow';
import { extractPdfContentsLinks, resolveVerifiedPdfNavigation, type PdfOutlineEntry } from '../../core/pdf/pdfImport';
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
import { getStoredPdf, updatePdfContentsLinks, updatePdfOcrPageText, updatePdfReadingProgress } from '../../core/storage/pdfLibrary';
import '../../styles/reader-contents.css';
import '../../styles/reader-hybrid.css';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

type PdfLoadingTask = ReturnType<typeof pdfjsLib.getDocument>;
type PdfDocument = Awaited<PdfLoadingTask['promise']>;
type RenderTaskLike = { cancel: () => void; promise: Promise<void> };

type Props = {
  book: Book;
  onClose: () => void;
  onProgress: (book: Book) => void;
  onToast: (message: string) => void;
  onListenPage?: (book: Book, pageNumber: number, text: string) => void;
};

export function PdfReader({ book, onClose, onProgress, onToast, onListenPage }: Props) {
  const [pdf, setPdf] = useState<PdfDocument | null>(null);
  const [outline, setOutline] = useState<PdfOutlineEntry[]>([]);
  const [pageTexts, setPageTexts] = useState<string[]>([]);
  const [structuredPages, setStructuredPages] = useState<StructuredPdfPage[]>([]);
  const [contentsOpen, setContentsOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'contents' | 'bookmarks' | 'notes'>('contents');
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [prefs, setPrefs] = useState<ReaderPreferences>(() => loadReaderPreferences());
  const [bookmarks, setBookmarks] = useState<BookBookmark[]>([]);
  const [annotations, setAnnotations] = useState<BookAnnotation[]>([]);
  const [noteDraft, setNoteDraft] = useState('');
  const [selectedQuote, setSelectedQuote] = useState('');
  const [ocrStatus, setOcrStatus] = useState<string | null>(null);
  const [pageNumber, setPageNumber] = useState(Math.max(1, book.lastPage ?? 1));
  const [pageCount, setPageCount] = useState(book.pageCount ?? 0);
  const [zoom, setZoom] = useState(1);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [loading, setLoading] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState('');
  const [loadMessage, setLoadMessage] = useState('Opening your book…');

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const touchStartX = useRef<number | null>(null);
  const saveProgressTimer = useRef<number | null>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
      if (saveProgressTimer.current !== null) window.clearTimeout(saveProgressTimer.current);
      void import('../../core/ocr/pdfOcr').then((m) => m.terminateOcrWorker()).catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const measure = () => setStageSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let loadingTask: PdfLoadingTask | undefined;
    const openPdf = async () => {
      setLoading(true);
      setError('');
      setLoadMessage('Retrieving your saved PDF…');
      try {
        const stored = await getStoredPdf(book.id);
        if (!stored) {
          throw new Error('This PDF could not be found in this browser\'s local library. Please import it again on this device.');
        }
        if (cancelled) return;
        setLoadMessage('Preparing the original pages…');
        const bytes = new Uint8Array(await stored.file.arrayBuffer());
        if (cancelled) return;
        loadingTask = pdfjsLib.getDocument({ data: bytes, useSystemFonts: true });
        const documentProxy = await loadingTask.promise;
        if (cancelled) return;

        let contentsLinks = stored.contentsLinks ?? [];
        if (!stored.contentsLinksScanned || (stored.contentsLinksVersion ?? 1) < 3) {
          setLoadMessage('Checking the printed contents links…');
          try {
            contentsLinks = await extractPdfContentsLinks(documentProxy, stored.pageTexts ?? []);
            if (cancelled) return;
            await updatePdfContentsLinks(book.id, contentsLinks);
          } catch (contentsError) {
            // Contents detection is optional. A malformed link must never block opening the PDF.
            console.warn('Folio could not inspect printed contents links:', contentsError);
          }
        }
        if (cancelled) return;
        setPageTexts(stored.pageTexts ?? []);
        setStructuredPages(stored.structuredPages ?? []);
        setOutline(resolveVerifiedPdfNavigation(stored.outline ?? [], contentsLinks, stored.pageTexts ?? []));
        setPdf(documentProxy);
        setPageCount(documentProxy.numPages);
        setPageNumber(Math.max(1, Math.min(documentProxy.numPages, book.lastPage ?? 1)));
        setLoading(false);
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'We could not open this PDF.');
          setLoading(false);
        }
      }
    };
    void openPdf();
    return () => {
      cancelled = true;
      void loadingTask?.destroy();
    };
  }, [book.id, book.lastPage]);

  const currentStructuredPage = structuredPages[pageNumber - 1];
  const currentPageText = pageTexts[pageNumber - 1] ?? '';
  const hasReflowText = currentPageText.trim().length > 0 || (currentStructuredPage?.lines.length ?? 0) > 0;
  const autoUseOriginal = !hasReflowText || Boolean(currentStructuredPage?.hasComplexLayout) || pageNumber <= 2;
  const showOriginalPage =
    prefs.layoutMode === 'original' ||
    (prefs.layoutMode === 'hybrid' && autoUseOriginal);

  const updatePrefs = useCallback((patch: Partial<ReaderPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveReaderPreferences(next);
      return next;
    });
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([getBookmarksForBook(book.id), getAnnotationsForBook(book.id)])
      .then(([savedBookmarks, savedAnnotations]) => {
        if (!active) return;
        setBookmarks(savedBookmarks);
        setAnnotations(savedAnnotations);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [book.id]);

  const currentBookmark = bookmarks.find((b) => b.pageNumber === pageNumber);

  const toggleBookmark = useCallback(async () => {
    if (currentBookmark) {
      await deleteBookmark(currentBookmark.id);
      setBookmarks((prev) => prev.filter((b) => b.id !== currentBookmark.id));
      onToast(`Removed bookmark on page ${pageNumber}.`);
    } else {
      const next: BookBookmark = {
        id: crypto.randomUUID(),
        bookId: book.id,
        locator: `page:${pageNumber}`,
        pageNumber,
        label: `Page ${pageNumber}`,
        createdAt: new Date().toISOString(),
      };
      await saveBookmark(next);
      setBookmarks((prev) => [...prev, next]);
      onToast(`Bookmarked page ${pageNumber}.`);
    }
  }, [book.id, currentBookmark, onToast, pageNumber]);

  const handleRunOcr = useCallback(async () => {
    if (!pdf || ocrStatus) return;
    setOcrStatus('Preparing OCR worker…');
    try {
      const { ocrPdfPage } = await import('../../core/ocr/pdfOcr');
      const extracted = await ocrPdfPage(pdf, pageNumber, (status, pct) => {
        setOcrStatus(`${status} (${pct}%)`);
      });
      if (!extracted) {
        onToast('No readable text was detected on this page.');
      } else {
        await updatePdfOcrPageText(book.id, pageNumber, extracted);
        setPageTexts((prev) => {
          const next = [...prev];
          next[pageNumber - 1] = extracted;
          return next;
        });
        onToast(`Extracted text from page ${pageNumber}.`);
      }
    } catch (ocrErr) {
      onToast(ocrErr instanceof Error ? ocrErr.message : 'OCR could not process this page.');
    } finally {
      setOcrStatus(null);
    }
  }, [book.id, ocrStatus, onToast, pageNumber, pdf]);

  const handleSaveNote = useCallback(async () => {
    const trimmedNote = noteDraft.trim();
    const quote = selectedQuote.trim() || currentPageText.slice(0, 140).trim();
    if (!trimmedNote && !quote) return;
    const item: BookAnnotation = {
      id: crypto.randomUUID(),
      bookId: book.id,
      locator: `page:${pageNumber}`,
      pageNumber,
      quote: quote || `Page ${pageNumber}`,
      note: trimmedNote || undefined,
      color: 'amber',
      createdAt: new Date().toISOString(),
    };
    await saveAnnotation(item);
    setAnnotations((prev) => [item, ...prev]);
    setNoteDraft('');
    setSelectedQuote('');
    onToast('Saved highlight & note locally.');
  }, [book.id, currentPageText, noteDraft, onToast, pageNumber, selectedQuote]);

  useEffect(() => {
    if (!pdf || !showOriginalPage || !canvasRef.current || stageSize.width <= 0 || stageSize.height <= 0) return;
    let cancelled = false;
    let renderTask: RenderTaskLike | undefined;
    let pageProxy: Awaited<ReturnType<PdfDocument['getPage']>> | undefined;
    const renderPage = async () => {
      setRendering(true);
      setError('');
      try {
        pageProxy = await pdf.getPage(pageNumber);
        if (cancelled || !canvasRef.current) return;
        const baseViewport = pageProxy.getViewport({ scale: 1 });
        const availableWidth = Math.max(180, stageSize.width - 36);
        const availableHeight = Math.max(220, stageSize.height - 36);
        const fitScale = Math.min(availableWidth / baseViewport.width, availableHeight / baseViewport.height);
        const scale = Math.min(2.5, Math.max(0.25, fitScale * zoom));
        const viewport = pageProxy.getViewport({ scale });
        const canvas = canvasRef.current;
        const outputScale = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.max(1, Math.floor(viewport.width * outputScale));
        canvas.height = Math.max(1, Math.floor(viewport.height * outputScale));
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        renderTask = pageProxy.render({
          canvas,
          viewport,
          transform: outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0],
          background: '#ffffff',
        });
        await renderTask.promise;
        if (!cancelled) setRendering(false);
      } catch (renderError) {
        if (!cancelled) {
          const message = renderError instanceof Error ? renderError.message : 'This page could not be rendered.';
          if (!/cancel/i.test(message)) setError(message);
          setRendering(false);
        }
      }
    };
    void renderPage();
    return () => {
      cancelled = true;
      renderTask?.cancel();
      pageProxy?.cleanup();
    };
  }, [pdf, pageNumber, zoom, stageSize.width, stageSize.height, showOriginalPage]);

  useEffect(() => {
    if (!pdf || pageCount <= 0 || loading) return;
    if (saveProgressTimer.current !== null) window.clearTimeout(saveProgressTimer.current);
    saveProgressTimer.current = window.setTimeout(() => {
      void updatePdfReadingProgress(book.id, pageNumber, pageCount)
        .then((updated) => { if (updated) onProgress(updated); })
        .catch(() => onToast('Your page opened, but Folio could not save the latest reading position.'));
    }, 350);
    return () => {
      if (saveProgressTimer.current !== null) window.clearTimeout(saveProgressTimer.current);
    };
  }, [book.id, pageNumber, pageCount, pdf, loading, onProgress, onToast]);

  const goToPage = useCallback((nextPage: number) => {
    setPageNumber(Math.max(1, Math.min(pageCount, nextPage)));
  }, [pageCount]);

  const previousPage = useCallback(() => goToPage(pageNumber - 1), [goToPage, pageNumber]);
  const nextPage = useCallback(() => goToPage(pageNumber + 1), [goToPage, pageNumber]);

  const openOutlineEntry = useCallback((entry: PdfOutlineEntry) => {
    if (typeof entry.pageNumber !== 'number' || !Number.isFinite(entry.pageNumber)) {
      onToast('This PDF bookmark does not contain a page destination.');
      return;
    }
    goToPage(entry.pageNumber);
    setContentsOpen(false);
  }, [goToPage, onToast]);

  const activeOutlineIndex = outline.reduce((activeIndex, entry, index) => {
    if (typeof entry.pageNumber !== 'number' || entry.pageNumber > pageNumber) return activeIndex;
    if (activeIndex < 0) return index;
    const activePage = outline[activeIndex]?.pageNumber ?? 0;
    return entry.pageNumber >= activePage ? index : activeIndex;
  }, -1);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (event.key === 'ArrowLeft' && !contentsOpen) { event.preventDefault(); previousPage(); }
      if (event.key === 'ArrowRight' && !contentsOpen) { event.preventDefault(); nextPage(); }
      if (event.key === 'Escape') {
        if (contentsOpen) setContentsOpen(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [nextPage, onClose, previousPage, contentsOpen]);

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    touchStartX.current = event.changedTouches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null) return;
    const endX = event.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < 55) return;
    if (delta < 0) nextPage();
    else previousPage();
  };

  const percentage = pageCount > 0 ? Math.round((pageNumber / pageCount) * 100) : 0;
  const reflowBlocks = showOriginalPage ? [] : buildReflowBlocks(currentStructuredPage, currentPageText);
  const pageQuotes = annotations.filter((a) => a.pageNumber === pageNumber).map((a) => a.quote);

  return (
    <div className="pdf-reader" role="dialog" aria-modal="true" aria-label={`Reading ${book.title}`}>
      <header className="pdf-reader__topbar">
        <button className="pdf-reader__back" onClick={onClose} aria-label="Return to book details">
          <ArrowLeft size={19} /> <span>Library</span>
        </button>
        <div className="pdf-reader__book-heading">
          <strong>{book.title}</strong>
          <span>{book.author} · {showOriginalPage ? 'Original page' : 'Reflowable text'}</span>
        </div>
        <div className="pdf-reader__top-actions">
          <button
            className="pdf-reader__mode-pill"
            onClick={() => updatePrefs({ layoutMode: showOriginalPage ? 'reflow' : 'original' })}
            title="Switch between reflowable text and original PDF page"
          >
            {showOriginalPage ? <FileText size={14} /> : <Layers size={14} />}
            <span>{showOriginalPage ? 'Reflow' : 'Original'}</span>
          </button>
          <button className="pdf-reader__icon" onClick={() => setContentsOpen(true)} aria-label="Open table of contents" title="Contents, bookmarks & notes">
            <BookOpen size={18}/>
          </button>
          <button
            className={`pdf-reader__icon ${currentBookmark ? 'is-active' : ''}`}
            onClick={() => void toggleBookmark()}
            aria-label={currentBookmark ? 'Remove bookmark' : 'Bookmark page'}
            title="Bookmark this page"
          >
            <Bookmark size={17} />
          </button>
          <button
            className={`pdf-reader__icon ${appearanceOpen ? 'is-active' : ''}`}
            onClick={() => setAppearanceOpen((v) => !v)}
            aria-label="Reader appearance and typography"
            title="Typography & theme"
          >
            <SlidersHorizontal size={17} />
          </button>
          {onListenPage && (
            <button
              className="pdf-reader__icon"
              onClick={() => onListenPage(book, pageNumber, currentPageText)}
              aria-label="Listen to this page"
              title="Generate or play audio for this page"
            >
              <Headphones size={17} />
            </button>
          )}
          {showOriginalPage && (
            <>
              <button className="pdf-reader__icon" onClick={() => setZoom((value) => Math.max(0.65, Number((value - 0.15).toFixed(2))))} disabled={zoom <= 0.65} aria-label="Zoom out"><ZoomOut size={18}/></button>
              <span className="pdf-reader__zoom-label">{Math.round(zoom * 100)}%</span>
              <button className="pdf-reader__icon" onClick={() => setZoom((value) => Math.min(2.5, Number((value + 0.15).toFixed(2))))} disabled={zoom >= 2.5} aria-label="Zoom in"><ZoomIn size={18}/></button>
              <button className="pdf-reader__icon pdf-reader__reset" onClick={() => setZoom(1)} aria-label="Reset zoom"><RotateCcw size={16}/></button>
            </>
          )}
        </div>
      </header>

      {appearanceOpen && (
        <div className="pdf-reader__popover" role="dialog" aria-label="Reading preferences">
          <div className="pdf-reader__popover-row">
            <span className="pdf-reader__popover-label">Layout Mode</span>
            <div className="pdf-reader__segmented">
              {(['hybrid', 'reflow', 'original'] as const).map((mode) => (
                <button key={mode} className={prefs.layoutMode === mode ? 'is-active' : ''} onClick={() => updatePrefs({ layoutMode: mode })}>
                  {mode === 'hybrid' ? 'Hybrid' : mode === 'reflow' ? 'Reflow' : 'Original'}
                </button>
              ))}
            </div>
          </div>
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
        <div className={`pdf-reader__stage ${showOriginalPage && zoom > 1 ? 'is-zoomed' : ''}`} ref={stageRef} onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
          {loading && <div className="pdf-reader__state"><span className="pdf-reader__spinner"/><strong>{loadMessage}</strong><span>Your book stays on this device.</span></div>}
          {!loading && error && <div className="pdf-reader__state pdf-reader__state--error"><strong>We couldn't open this page</strong><span>{error}</span><button className="button button--secondary" onClick={onClose}>Return to library</button></div>}
          {!loading && !error && pdf && <>
            <button className="pdf-reader__edge pdf-reader__edge--left" onClick={previousPage} disabled={pageNumber <= 1} aria-label="Previous page"><ChevronLeft size={28}/></button>
            {showOriginalPage ? (
              <div className="pdf-reader__page-shell" key={`orig-${pageNumber}`}>
                <canvas ref={canvasRef} className="pdf-reader__canvas" aria-label={`PDF page ${pageNumber} of ${pageCount}`}/>
              </div>
            ) : (
              <div
                className={`pdf-reader__reflow-wrap theme-${prefs.theme}`}
                key={`reflow-${pageNumber}`}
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
                    <span>Reflowable view · Page {pageNumber}</span>
                    {selectedQuote && (
                      <button
                        className="text-button"
                        onClick={() => { setDrawerTab('notes'); setContentsOpen(true); }}
                      >
                        <Highlighter size={12} /> Save note
                      </button>
                    )}
                  </div>
                  {reflowBlocks.length > 0 ? (
                    reflowBlocks.map((block, idx) =>
                      block.kind === 'heading'
                        ? <h2 key={idx}>{renderHighlightedText(block.text, pageQuotes)}</h2>
                        : <p key={idx}>{renderHighlightedText(block.text, pageQuotes)}</p>,
                    )
                  ) : (
                    <div className="pdf-reader__reflow-empty">
                      <p>No extractable text on this page. Switch to <strong>Original</strong> to view the page artwork, or run local OCR.</p>
                      <button className="button button--secondary" onClick={() => void handleRunOcr()} disabled={Boolean(ocrStatus)}>
                        {ocrStatus ?? 'Run local OCR on this page'}
                      </button>
                    </div>
                  )}
                </article>
              </div>
            )}
            <button className="pdf-reader__edge pdf-reader__edge--right" onClick={nextPage} disabled={pageNumber >= pageCount} aria-label="Next page"><ChevronRight size={28}/></button>
            {showOriginalPage && rendering && <div className="pdf-reader__rendering">Preparing page…</div>}
          </>}
        </div>
      </main>

      <footer className="pdf-reader__footer">
        <button className="pdf-reader__nav-button" onClick={previousPage} disabled={loading || pageNumber <= 1} aria-label="Previous page"><ChevronLeft size={19}/><span>Previous</span></button>
        <div className="pdf-reader__progress">
          <div className="pdf-reader__page-label"><strong>Page {pageNumber.toLocaleString()}</strong><span>of {pageCount.toLocaleString()}</span><span>{percentage}%</span></div>
          <input aria-label="Go to page" type="range" min="1" max={Math.max(1, pageCount)} value={pageNumber} disabled={loading || pageCount <= 1} onChange={(event) => goToPage(Number(event.target.value))}/>
        </div>
        <button className="pdf-reader__nav-button" onClick={nextPage} disabled={loading || pageNumber >= pageCount} aria-label="Next page"><span>Next</span><ChevronRight size={19}/></button>
      </footer>

      {contentsOpen && (
        <div className="pdf-reader__contents-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setContentsOpen(false); }}>
          <aside className="pdf-reader__contents-panel" role="dialog" aria-modal="true" aria-label="Book navigation and notes">
            <header className="pdf-reader__contents-header">
              <div>
                <span className="pdf-reader__contents-eyebrow">YOUR BOOK</span>
                <h2>{drawerTab === 'contents' ? 'Contents' : drawerTab === 'bookmarks' ? 'Bookmarks' : 'Notes'}</h2>
                <p>
                  {drawerTab === 'contents'
                    ? (outline.length ? `${outline.length} navigation ${outline.length === 1 ? 'entry' : 'entries'}` : 'Chapter navigation')
                    : drawerTab === 'bookmarks'
                      ? `${bookmarks.length} saved ${bookmarks.length === 1 ? 'bookmark' : 'bookmarks'}`
                      : `${annotations.length} ${annotations.length === 1 ? 'note' : 'notes'}`}
                </p>
              </div>
              <button className="pdf-reader__contents-close" onClick={() => setContentsOpen(false)} aria-label="Close contents"><X size={19}/></button>
            </header>
            <div className="pdf-reader__contents-tabs" role="tablist">
              <button role="tab" aria-selected={drawerTab === 'contents'} className={drawerTab === 'contents' ? 'is-active' : ''} onClick={() => setDrawerTab('contents')}>Contents</button>
              <button role="tab" aria-selected={drawerTab === 'bookmarks'} className={drawerTab === 'bookmarks' ? 'is-active' : ''} onClick={() => setDrawerTab('bookmarks')}>Bookmarks</button>
              <button role="tab" aria-selected={drawerTab === 'notes'} className={drawerTab === 'notes' ? 'is-active' : ''} onClick={() => setDrawerTab('notes')}>Notes</button>
            </div>
            {drawerTab === 'contents' && (outline.length > 0 ? (
              <nav className="pdf-reader__contents-list" aria-label="PDF bookmarks">
                {outline.map((entry, index) => {
                  const level = Math.max(0, Math.min(4, entry.level));
                  const isActive = index === activeOutlineIndex;
                  return (
                    <button
                      key={`${entry.title}-${entry.pageNumber ?? 'none'}-${index}`}
                      className={`pdf-reader__contents-entry ${isActive ? 'is-active' : ''} ${typeof entry.pageNumber !== 'number' ? 'is-unavailable' : ''}`}
                      style={{ paddingInlineStart: `${16 + level * 17}px` }}
                      onClick={() => openOutlineEntry(entry)}
                      disabled={typeof entry.pageNumber !== 'number'}
                      aria-current={isActive ? 'location' : undefined}
                    >
                      <span className="pdf-reader__contents-entry-title">{entry.title}</span>
                      <span className="pdf-reader__contents-page">{typeof entry.pageNumber === 'number' ? entry.pageNumber.toLocaleString() : '—'}</span>
                    </button>
                  );
                })}
              </nav>
            ) : (
              <div className="pdf-reader__contents-empty">
                <BookOpen size={28}/>
                <h3>No chapter links found</h3>
                <p>This PDF doesn't include bookmarks or detected internal contents links.</p>
              </div>
            ))}
            {drawerTab === 'bookmarks' && (bookmarks.length > 0 ? (
              <div className="pdf-reader__contents-list">
                {bookmarks.map((bm) => (
                  <div key={bm.id} className="pdf-reader__note-card">
                    <div className="pdf-reader__note-card-footer">
                      <button className="text-button" onClick={() => { if (bm.pageNumber) goToPage(bm.pageNumber); setContentsOpen(false); }}>
                        {bm.label}
                      </button>
                      <button className="icon-button" aria-label="Delete bookmark" onClick={() => { void deleteBookmark(bm.id); setBookmarks((prev) => prev.filter((x) => x.id !== bm.id)); }}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="pdf-reader__contents-empty">
                <Bookmark size={28}/>
                <h3>No bookmarks yet</h3>
                <p>Tap the bookmark icon in the top bar to save your place on any page.</p>
              </div>
            ))}
            {drawerTab === 'notes' && (
              <>
                <div className="pdf-reader__note-form">
                  {selectedQuote && <blockquote style={{ margin: 0, fontSize: 11, color: '#685e4f' }}>“{selectedQuote.slice(0, 140)}”</blockquote>}
                  <textarea
                    placeholder={`Add a note for page ${pageNumber}…`}
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                  />
                  <button className="button button--primary" onClick={() => void handleSaveNote()}>
                    Save note on page {pageNumber}
                  </button>
                </div>
                {annotations.length > 0 ? (
                  <div className="pdf-reader__contents-list">
                    {annotations.map((ann) => (
                      <div key={ann.id} className="pdf-reader__note-card">
                        {ann.quote && <blockquote>{ann.quote}</blockquote>}
                        {ann.note && <p>{ann.note}</p>}
                        <div className="pdf-reader__note-card-footer">
                          <button className="text-button" onClick={() => { if (ann.pageNumber) goToPage(ann.pageNumber); setContentsOpen(false); }}>
                            Page {ann.pageNumber ?? '—'}
                          </button>
                          <button className="icon-button" aria-label="Delete note" onClick={() => { void deleteAnnotation(ann.id); setAnnotations((prev) => prev.filter((x) => x.id !== ann.id)); }}>
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="pdf-reader__contents-empty">
                    <Highlighter size={28}/>
                    <h3>No notes yet</h3>
                    <p>Select text in Reflowable view or write a note above to save it locally.</p>
                  </div>
                )}
              </>
            )}
            <div className="pdf-reader__contents-footer">All bookmarks and notes stay on this device.</div>
          </aside>
        </div>
      )}
    </div>
  );
}
