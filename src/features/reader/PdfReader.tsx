import { useCallback, useEffect, useRef, useState, type TouchEvent } from 'react';

import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

import type { Book } from '../../types/book';
import type { PdfOutlineEntry } from '../../core/pdf/pdfImport';
import { getStoredPdf, updatePdfReadingProgress } from '../../core/storage/pdfLibrary';
import '../../styles/reader-contents.css';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

type PdfLoadingTask = ReturnType<typeof pdfjsLib.getDocument>;
type PdfDocument = Awaited<PdfLoadingTask['promise']>;
type RenderTaskLike = { cancel: () => void; promise: Promise<void> };

type Props = {
  book: Book;
  onClose: () => void;
  onProgress: (book: Book) => void;
  onToast: (message: string) => void;
};

export function PdfReader({ book, onClose, onProgress, onToast }: Props) {
  const [pdf, setPdf] = useState<PdfDocument | null>(null);
  const [outline, setOutline] = useState<PdfOutlineEntry[]>([]);
  const [contentsOpen, setContentsOpen] = useState(false);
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
        setOutline(stored.outline ?? []);
        setLoadMessage('Preparing the original pages…');
        const bytes = new Uint8Array(await stored.file.arrayBuffer());
        if (cancelled) return;
        loadingTask = pdfjsLib.getDocument({ data: bytes, useSystemFonts: true });
        const documentProxy = await loadingTask.promise;
        if (cancelled) return;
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

  useEffect(() => {
    if (!pdf || !canvasRef.current || stageSize.width <= 0 || stageSize.height <= 0) return;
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
  }, [pdf, pageNumber, zoom, stageSize.width, stageSize.height]);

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

  return (
    <div className="pdf-reader" role="dialog" aria-modal="true" aria-label={`Reading ${book.title}`}>
      <header className="pdf-reader__topbar">
        <button className="pdf-reader__back" onClick={onClose} aria-label="Return to book details">
          <ArrowLeft size={19} /> <span>Library</span>
        </button>
        <div className="pdf-reader__book-heading">
          <strong>{book.title}</strong>
          <span>{book.author} · Original page layout</span>
        </div>
        <div className="pdf-reader__top-actions">
          <button className="pdf-reader__icon" onClick={() => setContentsOpen(true)} aria-label="Open table of contents" title="Table of contents">
            <BookOpen size={18}/>
          </button>
          <button className="pdf-reader__icon" onClick={() => setZoom((value) => Math.max(0.65, Number((value - 0.15).toFixed(2))))} disabled={zoom <= 0.65} aria-label="Zoom out"><ZoomOut size={18}/></button>
          <span className="pdf-reader__zoom-label">{Math.round(zoom * 100)}%</span>
          <button className="pdf-reader__icon" onClick={() => setZoom((value) => Math.min(2.5, Number((value + 0.15).toFixed(2))))} disabled={zoom >= 2.5} aria-label="Zoom in"><ZoomIn size={18}/></button>
          <button className="pdf-reader__icon pdf-reader__reset" onClick={() => setZoom(1)} aria-label="Reset zoom"><RotateCcw size={16}/></button>
        </div>
      </header>

      <main className="pdf-reader__main">
        <div className={`pdf-reader__stage ${zoom > 1 ? 'is-zoomed' : ''}`} ref={stageRef} onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
          {loading && <div className="pdf-reader__state"><span className="pdf-reader__spinner"/><strong>{loadMessage}</strong><span>Your book stays on this device.</span></div>}
          {!loading && error && <div className="pdf-reader__state pdf-reader__state--error"><strong>We couldn't open this page</strong><span>{error}</span><button className="button button--secondary" onClick={onClose}>Return to library</button></div>}
          {!loading && !error && pdf && <>
            <button className="pdf-reader__edge pdf-reader__edge--left" onClick={previousPage} disabled={pageNumber <= 1} aria-label="Previous page"><ChevronLeft size={28}/></button>
            <div className="pdf-reader__page-shell" key={pageNumber}>
              <canvas ref={canvasRef} className="pdf-reader__canvas" aria-label={`PDF page ${pageNumber} of ${pageCount}`}/>
            </div>
            <button className="pdf-reader__edge pdf-reader__edge--right" onClick={nextPage} disabled={pageNumber >= pageCount} aria-label="Next page"><ChevronRight size={28}/></button>
            {rendering && <div className="pdf-reader__rendering">Preparing page…</div>}
          </>}
        </div>
      </main>

      <footer className="pdf-reader__footer">
        <button className="pdf-reader__nav-button" onClick={previousPage} disabled={loading || pageNumber <= 1}><ChevronLeft size={19}/><span>Previous</span></button>
        <div className="pdf-reader__progress">
          <div className="pdf-reader__page-label"><strong>Page {pageNumber.toLocaleString()}</strong><span>of {pageCount.toLocaleString()}</span><span>{percentage}%</span></div>
          <input aria-label="Go to page" type="range" min="1" max={Math.max(1, pageCount)} value={pageNumber} disabled={loading || pageCount <= 1} onChange={(event) => goToPage(Number(event.target.value))}/>
        </div>
        <button className="pdf-reader__nav-button" onClick={nextPage} disabled={loading || pageNumber >= pageCount}><span>Next</span><ChevronRight size={19}/></button>
      </footer>

      {contentsOpen && (
        <div className="pdf-reader__contents-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setContentsOpen(false); }}>
          <aside className="pdf-reader__contents-panel" role="dialog" aria-modal="true" aria-label="Table of contents">
            <header className="pdf-reader__contents-header">
              <div>
                <span className="pdf-reader__contents-eyebrow">YOUR BOOK</span>
                <h2>Contents</h2>
                <p>{outline.length ? `${outline.length} bookmark ${outline.length === 1 ? 'entry' : 'entries'}` : 'Chapter navigation'}</p>
              </div>
              <button className="pdf-reader__contents-close" onClick={() => setContentsOpen(false)} aria-label="Close contents"><X size={19}/></button>
            </header>
            {outline.length > 0 ? (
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
                <h3>No bookmarks found</h3>
                <p>This PDF doesn't include a built-in table of contents. Automatic chapter detection from printed contents pages and headings is a planned next step.</p>
              </div>
            )}
            <div className="pdf-reader__contents-footer">Select a chapter to open its original PDF page.</div>
          </aside>
        </div>
      )}
    </div>
  );
}
