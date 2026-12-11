import { Moon, Sun } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookDetailsDialog } from '../features/book-details/BookDetailsDialog';
import { DiscoverPage } from '../features/discover/DiscoverPage';
import { ImportDialog } from '../features/import/ImportDialog';
import { LibraryPage } from '../features/library/LibraryPage';
import { AudioMiniPlayer } from '../features/listen/AudioMiniPlayer';
import { ListenPage } from '../features/listen/ListenPage';
import { ProfilePage } from '../features/profile/ProfilePage';
import { MobileNav } from '../components/layout/MobileNav';
import { Sidebar, type View } from '../components/layout/Sidebar';
import { sampleBooks } from '../data/books';
import type { Book } from '../types/book';
import { encodePcmToMp3 } from '../core/audio/mp3Encoder';
import { buildBookAudioQueue } from '../core/audio/audioQueue';
import {
  detectPhononCapabilities,
  generateNarrationPcm,
  PHONON_VOICES,
  splitTextForTts,
  type TtsBackend,
} from '../core/audio/phononAdapter';
import {
  deleteAudioSegment,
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
  const [selectedVoice, setSelectedVoice] = useState(PHONON_VOICES[0].id);
  const [selectedBackend, setSelectedBackend] = useState<TtsBackend>(() => detectPhononCapabilities().recommendedBackend);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const books = useMemo(() => [...importedBooks, ...sampleBooks], [importedBooks]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 3600);
  }, []);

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

  const handleListenUnit = useCallback(async (book: Book, unitNumber: number, text: string) => {
    const locator = `${book.format === 'PDF' ? 'page' : 'section'}:${unitNumber}`;
    const existing = audioSegments.find((s) => s.bookId === book.id && s.locator === locator && s.voiceId === selectedVoice);
    if (existing) {
      setActiveAudio(existing);
      showToast(`Playing saved audio for ${existing.sectionLabel}.`);
      return;
    }
    const chunks = splitTextForTts(text);
    if (!chunks.length) {
      showToast('No readable text on this page to narrate.');
      return;
    }
    ttsAbortRef.current?.abort();
    const controller = new AbortController();
    ttsAbortRef.current = controller;
    setGeneratingAudio(`Loading Phonon 31M (${selectedBackend})…`);
    try {
      const pcmChunks: Float32Array[] = [];
      let sampleRate = 24000;
      for (let i = 0; i < chunks.length; i += 1) {
        if (controller.signal.aborted) throw new Error('Audio generation cancelled.');
        const pcm = await generateNarrationPcm(chunks[i], {
          voiceId: selectedVoice,
          backend: selectedBackend,
          signal: controller.signal,
          onDownloadProgress: (p) => {
            const pct = p.total ? ` ${Math.round((p.loaded / p.total) * 100)}%` : '';
            setGeneratingAudio(p.cached ? `Loading cached ${p.file}…` : `Downloading Phonon 31M (${p.file}${pct})…`);
          },
          onChunkGenerated: (count) => {
            setGeneratingAudio(`Synthesizing speech · section ${i + 1}/${chunks.length} (${count} frames)…`);
          },
        });
        sampleRate = pcm.sampleRate;
        pcmChunks.push(pcm.samples);
      }
      if (controller.signal.aborted) throw new Error('Audio generation cancelled.');
      const totalLen = pcmChunks.reduce((sum, c) => sum + c.length, 0);
      const merged = new Float32Array(totalLen);
      let offset = 0;
      for (const c of pcmChunks) {
        merged.set(c, offset);
        offset += c.length;
      }
      pcmChunks.length = 0; // Release intermediate PCM chunks before MP3 encoding
      if (controller.signal.aborted) throw new Error('Audio generation cancelled.');
      setGeneratingAudio('Encoding 64 kbps MP3 in worker…');
      const { blob, durationSeconds } = await encodePcmToMp3(merged, sampleRate, 64);
      const segment: StoredAudioSegment = {
        id: crypto.randomUUID(),
        bookId: book.id,
        bookTitle: book.title,
        bookAuthor: book.author,
        locator,
        sectionLabel: `${book.format === 'PDF' ? 'Page' : 'Section'} ${unitNumber}`,
        textExcerpt: text.slice(0, 140),
        voiceId: selectedVoice,
        bitrateKbps: 64,
        durationSeconds,
        mp3Blob: blob,
        createdAt: new Date().toISOString(),
      };
      await saveAudioSegment(segment);
      setAudioSegments((prev) => [segment, ...prev]);
      setAudioAutoPlay(true);
      setActiveAudio(segment);
      try { window.localStorage.setItem('folio-last-audio-id', segment.id); } catch { /* ignore */ }
      showToast('Audio saved offline and ready to play.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not generate audio.');
    } finally {
      setGeneratingAudio(null);
    }
  }, [audioSegments, selectedBackend, selectedVoice, showToast]);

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
    const existing = audioSegments.find((s) => s.bookId === book.id);
    if (existing) {
      setActiveAudio(existing);
      setActiveView('listen');
    } else {
      handleOpenBook(book);
      showToast('Open any page and tap the headphones icon to narrate.');
    }
  }, [audioSegments, handleOpenBook, showToast]);

  const activeQueue = useMemo(
    () => (activeAudio ? buildBookAudioQueue(audioSegments, activeAudio.bookId) : []),
    [activeAudio, audioSegments],
  );
  const activeAudioIndex = activeAudio ? activeQueue.findIndex((s) => s.id === activeAudio.id) : -1;

  const selectAudioSegment = useCallback((seg: StoredAudioSegment | null) => {
    setAudioAutoPlay(true);
    setActiveAudio(seg);
    try {
      if (seg) window.localStorage.setItem('folio-last-audio-id', seg.id);
      else window.localStorage.removeItem('folio-last-audio-id');
    } catch { /* ignore */ }
  }, []);

  return (
    <div className={`app-shell ${isDark ? 'theme-dark' : ''}`}>
      <Sidebar active={activeView} onNavigate={setActiveView}/>
      <main className="main-panel">
        <div className="topbar">
          <div className="topbar-breadcrumb"><span>YOUR SPACE</span><span className="breadcrumb-slash">/</span><strong>{activeView.toUpperCase()}</strong></div>
          <div className="topbar-actions"><span className="privacy-note"><span/> YOUR PRIVATE LIBRARY</span><button className="icon-button" onClick={() => setIsDark((value) => !value)} aria-label={isDark ? 'Switch to light appearance' : 'Switch to dark appearance'}>{isDark ? <Sun size={18}/> : <Moon size={18}/>}</button><button className="avatar-button" onClick={() => setActiveView('profile')} aria-label="Open profile">G</button></div>
        </div>
        {activeView === 'library' && <LibraryPage books={books} onImport={() => setImportOpen(true)} onOpenBook={setSelectedBook} onToast={showToast}/>}
        {activeView === 'listen' && (
          <ListenPage
            segments={audioSegments}
            activeSegment={activeAudio}
            generatingStatus={generatingAudio}
            onPlaySegment={(seg) => selectAudioSegment(seg)}
            onDeleteSegment={(id) => {
              void deleteAudioSegment(id);
              setAudioSegments((prev) => prev.filter((s) => s.id !== id));
              if (activeAudio?.id === id) selectAudioSegment(null);
            }}
            selectedVoice={selectedVoice}
            onSelectVoice={setSelectedVoice}
            selectedBackend={selectedBackend}
            onSelectBackend={setSelectedBackend}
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
      <MobileNav active={activeView} onNavigate={setActiveView}/>
      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} onImported={handleImported}/>
      <BookDetailsDialog
        book={selectedBook}
        onClose={() => setSelectedBook(null)}
        onOpenBook={handleOpenBook}
        onListenBook={handleListenBookFromDetails}
        onDeleteBook={(b) => void handleDeleteBook(b)}
      />
      {readingBook && readingBook.format === 'PDF' && (
        <Suspense fallback={<div className="pdf-reader-fallback" role="status">Opening your reader…</div>}>
          <PdfReader book={readingBook} onClose={() => setReadingBook(null)} onProgress={handleReadingProgress} onToast={showToast} onListenPage={(b, p, t) => void handleListenUnit(b, p, t)}/>
        </Suspense>
      )}
      {readingBook && readingBook.format !== 'PDF' && (
        <Suspense fallback={<div className="pdf-reader-fallback" role="status">Opening your reader…</div>}>
          <TextBookReader book={readingBook} onClose={() => setReadingBook(null)} onProgress={handleReadingProgress} onToast={showToast} onListenSection={(b, s, t) => void handleListenUnit(b, s, t)}/>
        </Suspense>
      )}
      <AudioMiniPlayer
        segment={activeAudio}
        autoPlay={audioAutoPlay}
        hasPrev={activeAudioIndex > 0}
        hasNext={activeAudioIndex >= 0 && activeAudioIndex < activeQueue.length - 1}
        onPrev={() => { if (activeAudioIndex > 0) selectAudioSegment(activeQueue[activeAudioIndex - 1]); }}
        onNext={() => { if (activeAudioIndex >= 0 && activeAudioIndex < activeQueue.length - 1) selectAudioSegment(activeQueue[activeAudioIndex + 1]); }}
        onEnded={() => { if (activeAudioIndex >= 0 && activeAudioIndex < activeQueue.length - 1) selectAudioSegment(activeQueue[activeAudioIndex + 1]); }}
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
