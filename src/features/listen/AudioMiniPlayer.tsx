import { useEffect, useRef, useState } from 'react';
import { Headphones, Pause, Play, X } from 'lucide-react';
import type { ListenChapter } from '../../core/audio/bookChapters';
import type { StoredAudioSegment } from '../../core/storage/audioLibrary';
import type { Book } from '../../types/book';
import { NowPlayingModal } from './NowPlayingModal';

type Props = {
  segment: StoredAudioSegment | null;
  book?: Book;
  chapters?: ListenChapter[];
  autoPlay?: boolean;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onSavePosition?: (id: string, seconds: number) => void;
  onClose: () => void;
  onPlaybackStarted?: (segment: StoredAudioSegment) => void;
  onEnded?: () => void;
  onError?: (message: string) => void;
  onOpenSettings: () => void;
  onSelectChapter?: (chapter: ListenChapter) => void;
  onOpenInReader?: (book: Book, unitNumber: number) => void;
};

const SPEEDS = [0.8, 1, 1.25, 1.5, 1.75, 2];
const SLEEP_OPTIONS = [0, 15, 30, 45, 60];

export function AudioMiniPlayer({
  segment,
  book,
  chapters = [],
  autoPlay = true,
  hasPrev = false,
  hasNext = false,
  onPrev,
  onNext,
  onSavePosition,
  onClose,
  onPlaybackStarted,
  onEnded,
  onError,
  onOpenSettings,
  onSelectChapter,
  onOpenInReader,
}: Props) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const onPrevRef = useRef(onPrev);
  const onNextRef = useRef(onNext);
  const onStartedRef = useRef(onPlaybackStarted);
  const onEndedRef = useRef(onEnded);
  const onSaveRef = useRef(onSavePosition);
  const onErrorRef = useRef(onError);
  onPrevRef.current = onPrev;
  onNextRef.current = onNext;
  onStartedRef.current = onPlaybackStarted;
  onEndedRef.current = onEnded;
  onSaveRef.current = onSavePosition;
  onErrorRef.current = onError;

  const [expanded, setExpanded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [sleepMinutes, setSleepMinutes] = useState<number>(0);

  useEffect(() => {
    if (!segment) return;
    if (!(segment.mp3Blob instanceof Blob) || segment.mp3Blob.size === 0) {
      onErrorRef.current?.('This audio section is unavailable.');
      return;
    }

    const url = URL.createObjectURL(segment.mp3Blob);
    const audio = new Audio(url);
    audio.playbackRate = speed;
    audioRef.current = audio;
    let lastSaved = 0;
    let startedNotified = false;

    const onPlay = () => {
      setPlaying(true);
      if (!startedNotified) {
        startedNotified = true;
        onStartedRef.current?.(segment);
      }
    };
    const onPause = () => {
      setPlaying(false);
      onSaveRef.current?.(segment.id, audio.currentTime);
    };
    const onTime = () => {
      setCurrentTime(audio.currentTime);
      if (Math.abs(audio.currentTime - lastSaved) >= 2) {
        lastSaved = audio.currentTime;
        onSaveRef.current?.(segment.id, audio.currentTime);
      }
    };
    const onMeta = () => {
      const total = audio.duration && Number.isFinite(audio.duration) ? audio.duration : segment.durationSeconds;
      setDuration(total);
      if (segment.lastPositionSeconds && segment.lastPositionSeconds < total - 1) {
        audio.currentTime = segment.lastPositionSeconds;
        setCurrentTime(segment.lastPositionSeconds);
      } else {
        setCurrentTime(0);
      }
    };
    const onEnd = () => {
      setPlaying(false);
      onSaveRef.current?.(segment.id, 0);
      onEndedRef.current?.();
    };
    const handleAudioErr = () => {
      setPlaying(false);
      onErrorRef.current?.('Could not play this section.');
    };

    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('loadedmetadata', onMeta);
    audio.addEventListener('ended', onEnd);
    audio.addEventListener('error', handleAudioErr);

    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: segment.chapterTitle ?? segment.sectionLabel,
        artist: segment.bookAuthor,
        album: segment.bookTitle,
      });
      navigator.mediaSession.setActionHandler('play', () => void audio.play());
      navigator.mediaSession.setActionHandler('pause', () => audio.pause());
      navigator.mediaSession.setActionHandler('seekbackward', () => { audio.currentTime = Math.max(0, audio.currentTime - 15); });
      navigator.mediaSession.setActionHandler('seekforward', () => { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 30); });
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          audio.currentTime = Math.max(0, Math.min(audio.duration || 0, details.seekTime));
        }
      });
    }

    if (autoPlay) {
      void audio.play().catch(() => undefined);
    }

    return () => {
      onSaveRef.current?.(segment.id, audio.currentTime);
      audio.pause();
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('loadedmetadata', onMeta);
      audio.removeEventListener('ended', onEnd);
      audio.removeEventListener('error', handleAudioErr);
      URL.revokeObjectURL(url);
      audioRef.current = null;
    };
  }, [segment?.id]);

  useEffect(() => {
    if (!('mediaSession' in navigator) || !segment) return;
    navigator.mediaSession.setActionHandler('previoustrack', hasPrev ? () => onPrevRef.current?.() : null);
    navigator.mediaSession.setActionHandler('nexttrack', hasNext ? () => onNextRef.current?.() : null);
  }, [segment, hasPrev, hasNext]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    if (sleepMinutes <= 0) return;
    const timer = window.setTimeout(() => {
      audioRef.current?.pause();
      setSleepMinutes(0);
    }, sleepMinutes * 60_000);
    return () => window.clearTimeout(timer);
  }, [sleepMinutes]);

  if (!segment) return null;

  const total = Math.max(1, duration || segment.durationSeconds);
  const progressPct = Math.min(100, Math.round((currentTime / total) * 100));
  const unitNumber = segment.unitNumber ?? (Number(segment.locator.match(/:(\d+)$/)?.[1] ?? 0) || undefined);
  const miniLocation = unitNumber
    ? `${segment.chapterTitle ?? segment.sectionLabel} · ${book?.format === 'PDF' ? `PDF page ${unitNumber}` : `Section ${unitNumber}`}`
    : (segment.chapterTitle ?? segment.sectionLabel);

  const togglePlay = () => {
    const a = audioRef.current;
    if (a) void (a.paused ? a.play() : a.pause());
  };

  return (
    <>
      <div
        className="audio-mini-player"
        role="region"
        aria-label="Mini audiobook player"
        onClick={() => setExpanded(true)}
      >
        <div className="audio-mini-player__cover">
          {book?.coverImageUrl ? (
            <img src={book.coverImageUrl} alt="" />
          ) : (
            <Headphones size={16} />
          )}
        </div>
        <div className="audio-mini-player__info">
          <strong>{segment.bookTitle}</strong>
          <span>{miniLocation}</span>
          <div className="audio-mini-player__bar"><span style={{ width: `${progressPct}%` }} /></div>
        </div>
        <div className="audio-mini-player__controls" onClick={(e) => e.stopPropagation()}>
          <button
            className="audio-mini-player__btn audio-mini-player__btn--play"
            onClick={togglePlay}
            aria-label={playing ? 'Pause' : 'Play'}
          >
            {playing ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <button
            className="audio-mini-player__btn"
            onClick={() => { setExpanded(false); onClose(); }}
            aria-label="Close player"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      <NowPlayingModal
        open={expanded}
        onClose={() => setExpanded(false)}
        segment={segment}
        book={book}
        chapters={chapters}
        playing={playing}
        currentTime={currentTime}
        duration={duration}
        speed={speed}
        sleepMinutes={sleepMinutes}
        hasPrev={hasPrev}
        hasNext={hasNext}
        onTogglePlay={togglePlay}
        onSeek={(sec) => {
          setCurrentTime(sec);
          if (audioRef.current) audioRef.current.currentTime = sec;
        }}
        onRewind15={() => { if (audioRef.current) audioRef.current.currentTime = Math.max(0, audioRef.current.currentTime - 15); }}
        onForward30={() => { if (audioRef.current) audioRef.current.currentTime = Math.min(total, audioRef.current.currentTime + 30); }}
        onPrev={() => onPrevRef.current?.()}
        onNext={() => onNextRef.current?.()}
        onCycleSpeed={() => setSpeed((s) => SPEEDS[(SPEEDS.indexOf(s) + 1) % SPEEDS.length] ?? 1)}
        onCycleSleep={() => setSleepMinutes((m) => SLEEP_OPTIONS[(SLEEP_OPTIONS.indexOf(m) + 1) % SLEEP_OPTIONS.length] ?? 0)}
        onOpenSettings={onOpenSettings}
        onSelectChapter={onSelectChapter}
        onOpenInReader={
          book && unitNumber && onOpenInReader
            ? () => {
                setExpanded(false);
                onOpenInReader(book, unitNumber);
              }
            : undefined
        }
        onClosePlayer={() => { setExpanded(false); onClose(); }}
      />
    </>
  );
}
