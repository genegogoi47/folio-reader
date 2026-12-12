import { Moon, Sun } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookDetailsDialog } from '../features/book-details/BookDetailsDialog';
import { DiscoverPage } from '../features/discover/DiscoverPage';
import { ImportDialog } from '../features/import/ImportDialog';
import { LibraryPage } from '../features/library/LibraryPage';
import { AudioMiniPlayer } from '../features/listen/AudioMiniPlayer';
import { BookListenPage } from '../features/listen/BookListenPage';
import { ListenPage } from '../features/listen/ListenPage';
import { ListeningSettingsModal } from '../features/listen/ListeningSettingsModal';
import { ProfilePage } from '../features/profile/ProfilePage';
import { MobileNav } from '../components/layout/MobileNav';
import { Sidebar, type View } from '../components/layout/Sidebar';
import { sampleBooks } from '../data/books';
import type { Book } from '../types/book';
import { encodePcmToMp3 } from '../core/audio/mp3Encoder';
import { recordAudioTrace } from '../core/audio/audioDiagnostics';
import { buildBookAudioQueue } from '../core/audio/audioQueue';
import {
  findNextSpeakableUnit,
  loadBookListenCatalogue,
  type ListenChapter,
} from '../core/audio/bookChapters';
import {
  CURATED_ENGLISH_VOICES,
  generateNarrationPcm,
  loadGenerationMode,
  loadSelectedVoice,
  reconfigureNarrationEngine,
  saveGenerationMode,
  saveSelectedVoice,
  subscribeRuntimeStatus,
  type GenerationMode,
  type RuntimeBackendStatus,
} from '../core/audio/phononAdapter';
import { splitSentencesForReadAlong, type ReadAlongCue } from '../core/audio/readAlong';
import {
  getAllAudioSegments,
  saveAudioSegment,
  updateAudioPosition,
  type StoredAudioSegment,
} from '../core/storage/audioLibrary';
import { deleteImportedPdf, getImportedPdfBooks } from '../core/storage/pdfLibrary';
import { deleteImportedTextBook, getImportedTextBooks } from '../core/storage/textLibrary';

const PdfReader = lazy(() => import('../features/reader/PdfReader').then((module) => ({ default: module.PdfReader })));
const TextBookReader = lazy(() => import('../features/reader/TextBookReader').then((module) => ({ default: module.TextBookReader })));

export default function App() {
  const [activeView, setActiveView] = useState<View>('library');
  const [isDark, setIsDark] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [readingBook, setReadingBook] = useState<Book | null>(null);
  const [toast, setToast] = useState('');
  const [importedBooks, setImportedBooks] = useState<Book[]>([]);
  const [audioSegments, setAudioSegments] = useState<StoredAudioSegment[]>([]);
  const [activeAudio, setActiveAudio] = useState<StoredAudioSegment | null>(null);
  const [audioAutoPlay, setAudioAutoPlay] = useState(true);
  const [generatingAudio, setGeneratingAudio] = useState<string | null>(null);
  const [selectedVoice, setSelectedVoice] = useState(() => loadSelectedVoice());
  const [generationMode, setGenerationMode] = useState<GenerationMode>(() => loadGenerationMode());
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeBackendStatus | null>(null);
  const [reconfiguringMode, setReconfiguringMode] = useState(false);
  const [listeningSettingsOpen, setListeningSettingsOpen] = useState(false);
  const [listenBook, setListenBook] = useState<Book | null>(null);
  const [activeBookChapters, setActiveBookChapters] = useState<ListenChapter[]>([]);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const prebufferAbortRef = useRef<AbortController | null>(null);
  const inFlightJobsRef = useRef<Map<string, Promise<StoredAudioSegment | null>>>(new Map());
  const slowWarnedRef = useRef(false);
  const books = useMemo(() => [...importedBooks, ...sampleBooks], [importedBooks]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 3600);
  }, []);

  useEffect(() => {
    return subscribeRuntimeStatus(setRuntimeStatus);
  }, []);

  const handleChangeGenerationMode = useCallback(async (nextMode: GenerationMode) => {
    setGenerationMode(nextMode);
    saveGenerationMode(nextMode);
    // Cancel outstanding generation/prebuffer jobs safely without interrupting current audio playback.
    ttsAbortRef.current?.abort();
    prebufferAbortRef.current?.abort();
    setGeneratingAudio(null);
    setReconfiguringMode(true);
    try {
      const status = await reconfigureNarrationEngine(nextMode);
      if (status.fallbackNotice) {
        showToast(status.fallbackNotice);
      } else {
        const label = status.actualDevice === 'webgpu'
          ? 'WebGPU'
          : `CPU · ${status.actualThreads ?? 1} ${(status.actualThreads ?? 1) === 1 ? 'thread' : 'threads'}`;
        showToast(`Generation mode active: ${label}.`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not switch generation mode.');
    } finally {
      setReconfiguringMode(false);
    }
  }, [showToast]);

  useEffect(() => {
    let isMounted = true;
    Promise.all([getImportedPdfBooks(), getImportedTextBooks(), getAllAudioSegments()])
      .then(([pdfs, texts, audios]) => {
        if (!isMounted) return;
        setImportedBooks([...pdfs, ...texts].sort((a, b) => b.addedAt.localeCompare(a.addedAt)));
        setAudioSegments(audios);
        try {
          const lastAudioId = window.localStorage.getItem('folio-last-audio-id');
          if (lastAudioId) {
            const match = audios.find((a) => a.id === lastAudioId);
            if (match && (match.lastPositionSeconds ?? 0) > 1) {
              setAudioAutoPlay(false);
              setActiveAudio(match);
            }
          }
        } catch {
          // Ignore localStorage access errors.
        }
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
    if (!book.isImported) {
      showToast('This is a sample book preview. Import a PDF, EPUB, or TXT to open the reader.');
      return;
    }
    setSelectedBook(null);
    setReadingBook(book);
  }, [showToast]);

  const prepareAndPlayUnit = useCallback(async (
    book: Book,
    unitNumber: number,
    chapterTitle?: string,
    providedText?: string,
    autoPlayNow = true,
    chapterEndUnit?: number,
  ): Promise<StoredAudioSegment | null> => {
    let targetUnit = unitNumber;
    let text = providedText;
    if (text === undefined) {
      const boundEnd = chapterEndUnit ?? unitNumber;
      const found = await findNextSpeakableUnit(book, unitNumber, boundEnd);
      if (!found) {
        if (autoPlayNow) showToast('No readable text was found in this section.');
        return null;
      }
      targetUnit = found.unitNumber;
      text = found.text;
    }

    const locator = `${book.format === 'PDF' ? 'page' : 'section'}:${targetUnit}`;
    const existing = audioSegments.find(
      (s) => s.bookId === book.id && s.locator === locator && s.voiceId === selectedVoice,
    );
    if (existing) {
      if (autoPlayNow) {
        setAudioAutoPlay(true);
        setActiveAudio(existing);
        try { window.localStorage.setItem('folio-last-audio-id', existing.id); } catch { /* ignore */ }
        const maxUnit = chapterEndUnit ?? book.pageCount ?? 0;
        if (targetUnit + 1 <= maxUnit) {
          void prepareAndPlayUnit(book, targetUnit + 1, chapterTitle, undefined, false, chapterEndUnit).catch(() => undefined);
        }
      }
      return existing;
    }

    const jobKey = `${book.id}|${targetUnit}|${selectedVoice}`;
    const alreadyInFlight = inFlightJobsRef.current.get(jobKey);
    if (alreadyInFlight) {
      if (!autoPlayNow) return alreadyInFlight;
      // Current playback reached the next unit while its background pre-buffer is still finishing:
      // promote & await it instead of starting a duplicate job.
      setGeneratingAudio('Preparing audio…');
      const resolved = await alreadyInFlight;
      setGeneratingAudio(null);
      if (resolved) {
        setAudioAutoPlay(true);
        setActiveAudio(resolved);
        try { window.localStorage.setItem('folio-last-audio-id', resolved.id); } catch { /* ignore */ }
        const maxUnit = chapterEndUnit ?? book.pageCount ?? 0;
        if (targetUnit + 1 <= maxUnit) {
          void prepareAndPlayUnit(book, targetUnit + 1, chapterTitle, undefined, false, chapterEndUnit).catch(() => undefined);
        }
      }
      return resolved;
    }

    const chunks = splitSentencesForReadAlong(text);
    if (!chunks.length) {
      if (autoPlayNow) showToast('No readable text was found in this section.');
      return null;
    }

    if (autoPlayNow) {
      ttsAbortRef.current?.abort();
      prebufferAbortRef.current?.abort();
    } else {
      prebufferAbortRef.current?.abort();
    }
    const controller = new AbortController();
    if (autoPlayNow) {
      ttsAbortRef.current = controller;
      setGeneratingAudio('Getting your chapter ready…');
    } else {
      prebufferAbortRef.current = controller;
    }

    const mode = autoPlayNow ? 'foreground' : 'prebuffer';
    const jobStart = performance.now();
    recordAudioTrace({
      event: autoPlayNow ? 'generation_started' : 'prebuffer_started',
      bookId: book.id,
      chapterTitle,
      unitNumber: targetUnit,
      mode,
    });

    const jobPromise = (async (): Promise<StoredAudioSegment | null> => {
      try {
        const pcmChunks: Float32Array[] = [];
        const cues: ReadAlongCue[] = [];
        let sampleRate = 24000;
        let totalRtf = 0;
        let sampleOffset = 0;

        for (let i = 0; i < chunks.length; i += 1) {
          if (controller.signal.aborted) throw new Error('Audio preparation cancelled.');
          const pcm = await generateNarrationPcm(chunks[i], {
            voiceId: selectedVoice,
            mode: generationMode,
            signal: controller.signal,
            onSetupProgress: (p) => {
              if (!autoPlayNow) return;
              if (!p.cached && p.file === 'weights') {
                const pct = p.total ? ` ${Math.round((p.loaded / p.total) * 100)}%` : '';
                setGeneratingAudio(`Setting up your listening experience… (one-time download${pct})`);
              } else {
                setGeneratingAudio('Preparing audio…');
              }
            },
            onChunkGenerated: () => {
              if (autoPlayNow) {
                setGeneratingAudio(
                  chunks.length > 1
                    ? `Preparing audio (${i + 1} of ${chunks.length})…`
                    : 'Preparing audio…',
                );
              }
            },
          });
          sampleRate = pcm.sampleRate;
          totalRtf += pcm.realTimeFactor;
          cues.push({
            text: chunks[i],
            startSeconds: sampleOffset / sampleRate,
            endSeconds: (sampleOffset + pcm.samples.length) / sampleRate,
          });
          sampleOffset += pcm.samples.length;
          pcmChunks.push(pcm.samples);
        }

        if (controller.signal.aborted) throw new Error('Audio preparation cancelled.');

        const avgRtf = totalRtf / Math.max(1, chunks.length);
        if (autoPlayNow && avgRtf < 0.85 && generationMode === 'cpu-single' && !slowWarnedRef.current) {
          slowWarnedRef.current = true;
          showToast('Audio is taking a little longer on this device. Try Automatic or WebGPU if supported.');
        }

        const totalLen = pcmChunks.reduce((sum, c) => sum + c.length, 0);
        const merged = new Float32Array(totalLen);
        let offset = 0;
        for (const c of pcmChunks) {
          merged.set(c, offset);
          offset += c.length;
        }
        pcmChunks.length = 0;

        if (controller.signal.aborted) throw new Error('Audio preparation cancelled.');
        if (autoPlayNow) setGeneratingAudio('Finishing up…');

        recordAudioTrace({
          event: 'generation_completed',
          bookId: book.id,
          chapterTitle,
          unitNumber: targetUnit,
          mode,
          durationMs: Math.round(performance.now() - jobStart),
        });
        recordAudioTrace({
          event: 'mp3_encode_started',
          bookId: book.id,
          chapterTitle,
          unitNumber: targetUnit,
          mode,
        });

        const { blob, durationSeconds } = await encodePcmToMp3(merged, sampleRate, 64);
        const voiceMeta = CURATED_ENGLISH_VOICES.find((v) => v.id === selectedVoice);
        const segment: StoredAudioSegment = {
          id: crypto.randomUUID(),
          bookId: book.id,
          bookTitle: book.title,
          bookAuthor: book.author,
          locator,
          unitNumber: targetUnit,
          totalUnits: book.pageCount,
          sectionLabel: `${book.format === 'PDF' ? 'Page' : 'Section'} ${targetUnit}`,
          chapterTitle: chapterTitle ?? `${book.format === 'PDF' ? 'Page' : 'Section'} ${targetUnit}`,
          textExcerpt: text.slice(0, 140),
          sourceText: text,
          cues,
          voiceId: selectedVoice,
          voiceLabel: voiceMeta?.name.replace(/\s*\(Default\)/, '') ?? selectedVoice,
          bitrateKbps: 64,
          durationSeconds,
          mp3Blob: blob,
          createdAt: new Date().toISOString(),
        };
        await saveAudioSegment(segment);
        setAudioSegments((prev) => [segment, ...prev]);

        recordAudioTrace({
          event: autoPlayNow ? 'mp3_saved' : 'prebuffer_completed',
          bookId: book.id,
          chapterTitle,
          unitNumber: targetUnit,
          mode,
          durationMs: Math.round(performance.now() - jobStart),
          audioSeconds: durationSeconds,
        });

        if (autoPlayNow) {
          setAudioAutoPlay(true);
          setActiveAudio(segment);
          try { window.localStorage.setItem('folio-last-audio-id', segment.id); } catch { /* ignore */ }
          // Silently pre-buffer ONLY the immediate next page/section within the current chapter boundary.
          const maxUnit = chapterEndUnit ?? book.pageCount ?? 0;
          if (targetUnit + 1 <= maxUnit) {
            void prepareAndPlayUnit(book, targetUnit + 1, chapterTitle, undefined, false, chapterEndUnit).catch(() => undefined);
          }
        }
        return segment;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (/cancel/i.test(msg)) {
          recordAudioTrace({
            event: 'generation_cancelled',
            bookId: book.id,
            chapterTitle,
            unitNumber: targetUnit,
            mode,
          });
        }
        if (autoPlayNow) {
          showToast(/cancel/i.test(msg) ? 'Audio preparation cancelled.' : 'Unable to prepare this section. Try again.');
        }
        return null;
      } finally {
        inFlightJobsRef.current.delete(jobKey);
        if (autoPlayNow) setGeneratingAudio(null);
      }
    })();

    inFlightJobsRef.current.set(jobKey, jobPromise);
    return jobPromise;
  }, [audioSegments, generationMode, selectedVoice, showToast]);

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

  const handleDeleteBook = useCallback(async (book: Book) => {
    try {
      if (book.format === 'PDF') await deleteImportedPdf(book.id);
      else await deleteImportedTextBook(book.id);
      setImportedBooks((current) => current.filter((b) => b.id !== book.id));
      if (readingBook?.id === book.id) setReadingBook(null);
      showToast(`Removed “${book.title}” from this device.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not remove this book.');
    }
  }, [readingBook?.id, showToast]);

  const handleListenBookFromDetails = useCallback((book: Book) => {
    setListenBook(book);
    setActiveView('listen');
  }, []);

  const handleOpenBookToListen = useCallback(async (book: Book) => {
    setListenBook(book);
    const { chapters } = await loadBookListenCatalogue(book);
    setActiveBookChapters(chapters);
  }, []);

  const handleContinueBook = useCallback(async (book: Book) => {
    const bookQueue = buildBookAudioQueue(audioSegments, book.id);
    const existing = bookQueue.find((s) => (s.lastPositionSeconds ?? 0) > 1) ?? bookQueue[0];
    const { chapters } = await loadBookListenCatalogue(book);
    setActiveBookChapters(chapters);
    if (existing) {
      setAudioAutoPlay(true);
      setActiveAudio(existing);
      try { window.localStorage.setItem('folio-last-audio-id', existing.id); } catch { /* ignore */ }
    } else if (chapters[0]) {
      void prepareAndPlayUnit(book, chapters[0].startUnit, chapters[0].title, undefined, true, chapters[0].endUnit);
    }
  }, [audioSegments, prepareAndPlayUnit]);

  const activeQueue = useMemo(
    () => (activeAudio ? buildBookAudioQueue(audioSegments, activeAudio.bookId) : []),
    [activeAudio, audioSegments],
  );
  const activeAudioIndex = activeAudio ? activeQueue.findIndex((s) => s.id === activeAudio.id) : -1;
  const activeAudioBook = activeAudio ? books.find((b) => b.id === activeAudio.bookId) : undefined;
  const activeUnitNumber = activeAudio ? Number(activeAudio.locator.match(/:(\d+)$/)?.[1] ?? 0) : 0;
  const activeChapterIndex = activeBookChapters.findIndex(
    (c) => activeUnitNumber >= c.startUnit && activeUnitNumber <= c.endUnit,
  );
  const activeChapter = activeChapterIndex >= 0 ? activeBookChapters[activeChapterIndex] : undefined;

  useEffect(() => {
    if (!activeAudioBook) return;
    void loadBookListenCatalogue(activeAudioBook).then((res) => setActiveBookChapters(res.chapters));
  }, [activeAudioBook?.id]);

  const selectAudioSegment = useCallback((seg: StoredAudioSegment | null) => {
    if (!seg) {
      ttsAbortRef.current?.abort();
      prebufferAbortRef.current?.abort();
    }
    setAudioAutoPlay(true);
    setActiveAudio(seg);
    try {
      if (seg) window.localStorage.setItem('folio-last-audio-id', seg.id);
      else window.localStorage.removeItem('folio-last-audio-id');
    } catch { /* ignore */ }
  }, []);

  const handleUnitEnded = useCallback(() => {
    if (!activeAudio || !activeAudioBook) return;
    recordAudioTrace({
      event: 'playback_ended',
      bookId: activeAudio.bookId,
      chapterTitle: activeChapter?.title ?? activeAudio.chapterTitle,
      unitNumber: activeUnitNumber,
    });
    const endBound = activeChapter?.endUnit ?? activeAudioBook.pageCount ?? activeUnitNumber;
    if (activeUnitNumber > 0 && activeUnitNumber < endBound) {
      recordAudioTrace({
        event: 'queue_advanced',
        bookId: activeAudio.bookId,
        chapterTitle: activeChapter?.title,
        unitNumber: activeUnitNumber + 1,
      });
      void prepareAndPlayUnit(
        activeAudioBook,
        activeUnitNumber + 1,
        activeChapter?.title,
        undefined,
        true,
        endBound,
      );
      return;
    }
    if (activeChapter) {
      showToast(`Finished “${activeChapter.title}”.`);
    }
  }, [activeAudio, activeAudioBook, activeChapter, activeUnitNumber, prepareAndPlayUnit, showToast]);

  const handlePrevChapter = useCallback(() => {
    if (activeAudioBook && activeChapterIndex > 0) {
      const prevCh = activeBookChapters[activeChapterIndex - 1];
      void prepareAndPlayUnit(activeAudioBook, prevCh.startUnit, prevCh.title, undefined, true, prevCh.endUnit);
      return;
    }
    if (activeAudioIndex > 0) selectAudioSegment(activeQueue[activeAudioIndex - 1]);
  }, [activeAudioBook, activeAudioIndex, activeBookChapters, activeChapterIndex, activeQueue, prepareAndPlayUnit, selectAudioSegment]);

  const handleNextChapter = useCallback(() => {
    if (activeAudioBook && activeChapterIndex >= 0 && activeChapterIndex < activeBookChapters.length - 1) {
      const nextCh = activeBookChapters[activeChapterIndex + 1];
      void prepareAndPlayUnit(activeAudioBook, nextCh.startUnit, nextCh.title, undefined, true, nextCh.endUnit);
      return;
    }
    if (activeAudioIndex >= 0 && activeAudioIndex < activeQueue.length - 1) {
      selectAudioSegment(activeQueue[activeAudioIndex + 1]);
    }
  }, [activeAudioBook, activeAudioIndex, activeBookChapters, activeChapterIndex, activeQueue, prepareAndPlayUnit, selectAudioSegment]);

  return (
    <div className={`app-shell ${isDark ? 'theme-dark' : ''}`}>
      <Sidebar active={activeView} onNavigate={(v) => { if (v !== 'listen') setListenBook(null); setActiveView(v); }}/>
      <main className="main-panel">
        <div className="topbar">
          <div className="topbar-breadcrumb"><span>YOUR SPACE</span><span className="breadcrumb-slash">/</span><strong>{activeView.toUpperCase()}</strong></div>
          <div className="topbar-actions"><span className="privacy-note"><span/> YOUR PRIVATE LIBRARY</span><button className="icon-button" onClick={() => setIsDark((value) => !value)} aria-label={isDark ? 'Switch to light appearance' : 'Switch to dark appearance'}>{isDark ? <Sun size={18}/> : <Moon size={18}/>}</button><button className="avatar-button" onClick={() => setActiveView('profile')} aria-label="Open profile">G</button></div>
        </div>
        {activeView === 'library' && <LibraryPage books={books} onImport={() => setImportOpen(true)} onOpenBook={setSelectedBook} onToast={showToast}/>}
        {activeView === 'listen' && !listenBook && (
          <ListenPage
            books={books}
            segments={audioSegments}
            activeSegment={activeAudio}
            generationMode={generationMode}
            runtimeStatus={runtimeStatus}
            reconfiguringMode={reconfiguringMode}
            onChangeGenerationMode={(m) => void handleChangeGenerationMode(m)}
            onSelectBook={(b) => void handleOpenBookToListen(b)}
            onContinueBook={(b) => void handleContinueBook(b)}
            onOpenSettings={() => setListeningSettingsOpen(true)}
          />
        )}
        {activeView === 'listen' && listenBook && (
          <BookListenPage
            book={listenBook}
            bookSegments={audioSegments.filter((s) => s.bookId === listenBook.id)}
            activeSegment={activeAudio}
            onBack={() => setListenBook(null)}
            onOpenSettings={() => setListeningSettingsOpen(true)}
            onPlayChapter={(b, ch, allCh) => {
              setActiveBookChapters(allCh);
              void prepareAndPlayUnit(b, ch.startUnit, ch.title, undefined, true, ch.endUnit);
            }}
          />
        )}
        {activeView === 'profile' && (
          <ProfilePage
            books={books}
            onRestored={(restored) => setImportedBooks((cur) => [...restored, ...cur])}
            onToast={showToast}
          />
        )}
        {activeView === 'discover' && <DiscoverPage />}
      </main>
      <MobileNav active={activeView} onNavigate={(v) => { if (v !== 'listen') setListenBook(null); setActiveView(v); }}/>
      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} onImported={handleImported}/>
      <BookDetailsDialog
        book={selectedBook}
        onClose={() => setSelectedBook(null)}
        onOpenBook={handleOpenBook}
        onListenBook={handleListenBookFromDetails}
        onDeleteBook={(b) => void handleDeleteBook(b)}
      />
      <ListeningSettingsModal
        open={listeningSettingsOpen}
        onClose={() => setListeningSettingsOpen(false)}
        selectedVoice={selectedVoice}
        onSelectVoice={(v) => {
          setSelectedVoice(v);
          saveSelectedVoice(v);
          showToast('Voice updated for newly prepared chapters.');
        }}
        performanceMode={generationMode}
        onChangePerformance={(m) => void handleChangeGenerationMode(m)}
        onToast={showToast}
      />
      {readingBook && readingBook.format === 'PDF' && (
        <Suspense fallback={<div className="pdf-reader-fallback" role="status">Opening your reader…</div>}>
          <PdfReader book={readingBook} onClose={() => setReadingBook(null)} onProgress={handleReadingProgress} onToast={showToast} onListenPage={(b, p, t) => void prepareAndPlayUnit(b, p, undefined, t, true)}/>
        </Suspense>
      )}
      {readingBook && readingBook.format !== 'PDF' && (
        <Suspense fallback={<div className="pdf-reader-fallback" role="status">Opening your reader…</div>}>
          <TextBookReader book={readingBook} onClose={() => setReadingBook(null)} onProgress={handleReadingProgress} onToast={showToast} onListenSection={(b, s, t) => void prepareAndPlayUnit(b, s, undefined, t, true)}/>
        </Suspense>
      )}
      <AudioMiniPlayer
        segment={activeAudio}
        book={activeAudioBook}
        chapters={activeBookChapters}
        autoPlay={audioAutoPlay}
        hasPrev={activeChapterIndex > 0 || activeAudioIndex > 0}
        hasNext={
          (activeChapterIndex >= 0 && activeChapterIndex < activeBookChapters.length - 1) ||
          (activeAudioIndex >= 0 && activeAudioIndex < activeQueue.length - 1)
        }
        onPrev={handlePrevChapter}
        onNext={handleNextChapter}
        onPlaybackStarted={(seg) => {
          recordAudioTrace({
            event: 'playback_started',
            bookId: seg.bookId,
            chapterTitle: seg.chapterTitle,
            unitNumber: seg.unitNumber ?? (Number(seg.locator.match(/:(\d+)$/)?.[1] ?? 0) || 0),
            audioSeconds: seg.durationSeconds,
          });
        }}
        onEnded={handleUnitEnded}
        onOpenSettings={() => setListeningSettingsOpen(true)}
        onSelectChapter={(ch) => {
          if (activeAudioBook) {
            void prepareAndPlayUnit(activeAudioBook, ch.startUnit, ch.title, undefined, true, ch.endUnit);
          }
        }}
        onOpenInReader={(targetBook, unitNum) => {
          setReadingBook({ ...targetBook, lastPage: unitNum });
        }}
        onSavePosition={(id, sec) => {
          void updateAudioPosition(id, sec).catch(() => undefined);
          setAudioSegments((prev) => prev.map((s) => (s.id === id ? { ...s, lastPositionSeconds: sec } : s)));
        }}
        onError={(msg) => {
          showToast(msg);
          selectAudioSegment(null);
        }}
        onClose={() => selectAudioSegment(null)}
      />
      {generatingAudio && (
        <div className="tts-progress-banner" role="status" aria-live="polite">
          <span>{generatingAudio}</span>
          <button
            className="audio-mini-player__btn"
            onClick={() => {
              ttsAbortRef.current?.abort();
              setGeneratingAudio(null);
            }}
          >
            Cancel
          </button>
        </div>
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
