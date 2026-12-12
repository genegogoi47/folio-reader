import { useState } from 'react';
import { ChevronDown, ChevronUp, Cpu, Headphones, Play, Search, SlidersHorizontal } from 'lucide-react';
import { BookCover } from '../../components/layout/BookCover';
import {
  detectRuntimeCapabilities,
  getModeAvailability,
  runGenerationBenchmark,
  type BenchmarkMeasurement,
  type GenerationMode,
  type RuntimeBackendStatus,
} from '../../core/audio/phononAdapter';
import type { StoredAudioSegment } from '../../core/storage/audioLibrary';
import type { Book } from '../../types/book';
import '../../styles/listen.css';

type Props = {
  books: Book[];
  segments: StoredAudioSegment[];
  activeSegment: StoredAudioSegment | null;
  generationMode: GenerationMode;
  runtimeStatus: RuntimeBackendStatus | null;
  reconfiguringMode: boolean;
  onChangeGenerationMode: (mode: GenerationMode) => void;
  onSelectBook: (book: Book) => void;
  onContinueBook: (book: Book) => void;
  onOpenSettings: () => void;
};

const MODE_OPTIONS: Array<{ id: GenerationMode; title: string; description: string }> = [
  {
    id: 'cpu-single',
    title: 'CPU Single-thread',
    description: 'Uses one CPU thread to generate narration. Offers broad compatibility.',
  },
  {
    id: 'cpu-multi',
    title: 'CPU Multi-thread',
    description: 'Uses multiple CPU threads to generate narration faster where supported.',
  },
  {
    id: 'webgpu',
    title: 'WebGPU',
    description: 'Uses a compatible graphics processor to generate narration.',
  },
  {
    id: 'auto',
    title: 'Automatic',
    description: 'Folio selects a compatible generation mode automatically.',
  },
];

function formatActiveRuntime(
  mode: GenerationMode,
  status: RuntimeBackendStatus | null,
  reconfiguring: boolean,
): string {
  if (reconfiguring) return 'Switching generation mode…';
  if (!status || !status.actualDevice) {
    const label = MODE_OPTIONS.find((m) => m.id === mode)?.title ?? mode;
    return `Selected: ${label} (starts on first narration)`;
  }
  if (status.actualDevice === 'webgpu') {
    return 'Currently running: WebGPU';
  }
  const threads = status.actualThreads ?? 1;
  return `Currently running: CPU · ${threads} ${threads === 1 ? 'thread' : 'threads'}`;
}

export function ListenPage({
  books,
  segments,
  activeSegment,
  generationMode,
  runtimeStatus,
  reconfiguringMode,
  onChangeGenerationMode,
  onSelectBook,
  onContinueBook,
  onOpenSettings,
}: Props) {
  const [query, setQuery] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [benchmark, setBenchmark] = useState<BenchmarkMeasurement | null>(null);
  const [benchmarking, setBenchmarking] = useState(false);
  const [benchmarkError, setBenchmarkError] = useState('');
  const caps = detectRuntimeCapabilities();

  const handleBenchmark = async () => {
    if (benchmarking || reconfiguringMode) return;
    setBenchmarking(true);
    setBenchmarkError('');
    try {
      const result = await runGenerationBenchmark(generationMode);
      setBenchmark(result);
    } catch (err) {
      setBenchmarkError(err instanceof Error ? err.message : 'Speed check could not run.');
    } finally {
      setBenchmarking(false);
    }
  };
  const importedBooks = books.filter((b) => b.isImported);

  const segmentsByBook = (() => {
    const map = new Map<string, StoredAudioSegment[]>();
    for (const seg of segments) {
      const list = map.get(seg.bookId) ?? [];
      list.push(seg);
      map.set(seg.bookId, list);
    }
    return map;
  })();

  const continueBook = (() => {
    if (activeSegment) {
      const match = importedBooks.find((b) => b.id === activeSegment.bookId);
      if (match) return match;
    }
    if (segments.length > 0) {
      return importedBooks.find((b) => b.id === segments[0].bookId) ?? null;
    }
    return null;
  })();

  const continueSegment = continueBook
    ? activeSegment?.bookId === continueBook.id
      ? activeSegment
      : segmentsByBook.get(continueBook.id)?.[0]
    : undefined;

  const visibleBooks = (() => {
    const q = query.trim().toLowerCase();
    if (!q) return importedBooks;
    return importedBooks.filter(
      (b) => b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q),
    );
  })();

  const readyToListenBooks = importedBooks.filter((b) => (segmentsByBook.get(b.id)?.length ?? 0) > 0);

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

      {!query && (
        <section className="generation-mode-card" aria-label="Audio Generation Mode">
          <div className="generation-mode-header">
            <div>
              <span className="eyebrow">NARRATION ENGINE</span>
              <h2 style={{ margin: '4px 0 0', fontFamily: "'DM Serif Display', Georgia, serif", fontSize: 21, fontWeight: 400 }}>
                Audio Generation Mode
              </h2>
            </div>
            <div className="generation-mode-status" role="status">
              <Cpu size={13} />
              <span>{formatActiveRuntime(generationMode, runtimeStatus, reconfiguringMode)}</span>
            </div>
          </div>

          <div className="generation-mode-grid">
            {MODE_OPTIONS.map((opt) => {
              const availability = getModeAvailability(opt.id, caps);
              const isSelected = generationMode === opt.id;
              return (
                <button
                  key={opt.id}
                  className={`generation-mode-option ${isSelected ? 'is-selected' : ''}`}
                  disabled={!availability.available || reconfiguringMode}
                  onClick={() => onChangeGenerationMode(opt.id)}
                  aria-pressed={isSelected}
                >
                  <strong>{opt.title}</strong>
                  <span>{availability.available ? opt.description : availability.reason}</span>
                </button>
              );
            })}
          </div>

          {runtimeStatus?.fallbackNotice && (
            <div className="generation-mode-warning" role="alert">
              {runtimeStatus.fallbackNotice}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <button
              className="text-button"
              onClick={() => setDetailsOpen((v) => !v)}
              aria-expanded={detailsOpen}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: 0 }}
            >
              {detailsOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              <span>Advanced Details</span>
            </button>
            <button
              className="button button--secondary"
              style={{ minHeight: 34, padding: '0 12px', fontSize: 11 }}
              onClick={() => void handleBenchmark()}
              disabled={benchmarking || reconfiguringMode}
            >
              {benchmarking ? 'Measuring speed…' : 'Run speed check'}
            </button>
          </div>

          {detailsOpen && (
            <div className="generation-mode-details">
              <div>
                <strong>Requested:</strong> {generationMode} · <strong>Cross-origin isolated:</strong> {caps.crossOriginIsolated ? 'Yes' : 'No'} · <strong>Hardware threads:</strong> {caps.hardwareConcurrency} · <strong>WebGPU adapter API:</strong> {caps.hasWebGpu ? 'Present' : 'Unavailable'}
              </div>
              {runtimeStatus && (
                <div>
                  <strong>Actual runtime:</strong> {runtimeStatus.actualDevice ?? '—'} ({runtimeStatus.actualThreads ?? '—'} threads) · <strong>Device reason:</strong> {runtimeStatus.deviceReason} · <strong>Thread reason:</strong> {runtimeStatus.threadsReason}
                </div>
              )}
              {benchmarkError && <div style={{ color: '#b94a3c' }}>{benchmarkError}</div>}
              {benchmark && (
                <div>
                  <strong>Speed check ({benchmark.mode}):</strong> Actual: <code>{benchmark.actualDevice}</code> ({benchmark.actualThreads} thread{benchmark.actualThreads === 1 ? '' : 's'}) · Model load: {benchmark.modelLoadMs} ms · Generation: {benchmark.generationMs} ms · Audio: {benchmark.audioSeconds.toFixed(2)}s · <strong>Real-time factor: {benchmark.realTimeFactor.toFixed(2)}×</strong>
                </div>
              )}
            </div>
          )}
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
