import { useEffect, useRef, useState } from 'react';
import { Moon, Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward, X } from 'lucide-react';
import type { StoredAudioSegment } from '../../core/storage/audioLibrary';

type Props = {
  segment: StoredAudioSegment | null;
  autoPlay?: boolean;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onSavePosition?: (id: string, seconds: number) => void;
  onClose: () => void;
  onEnded?: () => void;
  onError?: (message: string) => void;
};

export function AudioMiniPlayer({
  segment,
  autoPlay = true,
  hasPrev = false,
  hasNext = false,
  onPrev,
  onNext,
  onSavePosition,
  onClose,
  onEnded,
  onError,
}: Props) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const onPrevRef = useRef(onPrev);
  const onNextRef = useRef(onNext);
  const onEndedRef = useRef(onEnded);
  const onSaveRef = useRef(onSavePosition);
  const onErrorRef = useRef(onError);
  onPrevRef.current = onPrev;
  onNextRef.current = onNext;
  onEndedRef.current = onEnded;
  onSaveRef.current = onSavePosition;
  onErrorRef.current = onError;

  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [sleepMinutes, setSleepMinutes] = useState<number>(0);

  useEffect(() => {
    if (!segment) return;
    if (!(segment.mp3Blob instanceof Blob) || segment.mp3Blob.size === 0) {
      onErrorRef.current?.('This audio file is missing or damaged.');
      return;
    }

    const url = URL.createObjectURL(segment.mp3Blob);
    const audio = new Audio(url);
    audio.playbackRate = speed;
    audioRef.current = audio;
    let lastSaved = 0;

    const onPlay = () => setPlaying(true);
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
      onErrorRef.current?.('Could not play this audio segment.');
    };

    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('loadedmetadata', onMeta);
    audio.addEventListener('ended', onEnd);
    audio.addEventListener('error', handleAudioErr);

    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: segment.sectionLabel,
        artist: segment.bookAuthor,
        album: segment.bookTitle,
      });
      navigator.mediaSession.setActionHandler('play', () => void audio.play());
      navigator.mediaSession.setActionHandler('pause', () => audio.pause());
      navigator.mediaSession.setActionHandler('seekbackward', () => { audio.currentTime = Math.max(0, audio.currentTime - 15); });
      navigator.mediaSession.setActionHandler('seekforward', () => { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 15); });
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

  const formatTime = (sec: number) => {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r.toString().padStart(2, '0')}`;
  };

  return (
    <div className="audio-mini-player" role="region" aria-label="Audiobook player">
      <div className="audio-mini-player__info">
        <strong title={`${segment.bookTitle} · ${segment.sectionLabel}`}>{segment.bookTitle} · {segment.sectionLabel}</strong>
        <span>{formatTime(currentTime)} / {formatTime(duration || segment.durationSeconds)} · {segment.bitrateKbps} kbps MP3</span>
      </div>
      <div className="audio-mini-player__controls">
        {hasPrev && onPrev && (
          <button className="audio-mini-player__btn" onClick={onPrev} aria-label="Previous track" title="Previous">
            <SkipBack size={14} />
          </button>
        )}
        <button className="audio-mini-player__btn" onClick={() => { if (audioRef.current) audioRef.current.currentTime = Math.max(0, audioRef.current.currentTime - 15); }} aria-label="Rewind 15 seconds" title="Rewind 15s">
          <RotateCcw size={15} />
        </button>
        <button className="audio-mini-player__btn audio-mini-player__btn--play" onClick={() => { const a = audioRef.current; if (a) void (a.paused ? a.play() : a.pause()); }} aria-label={playing ? 'Pause' : 'Play'}>
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <button className="audio-mini-player__btn" onClick={() => { const a = audioRef.current; if (a) a.currentTime = Math.min(a.duration || 0, a.currentTime + 15); }} aria-label="Forward 15 seconds" title="Forward 15s">
          <RotateCw size={15} />
        </button>
        {hasNext && onNext && (
          <button className="audio-mini-player__btn" onClick={onNext} aria-label="Next track" title="Next">
            <SkipForward size={14} />
          </button>
        )}
        <button className="audio-mini-player__btn" onClick={() => setSpeed((s) => (s >= 2 ? 1 : Number((s + 0.25).toFixed(2))))} aria-label={`Playback speed ${speed}x`} title="Playback speed">
          {speed}x
        </button>
        <button className="audio-mini-player__btn" onClick={() => setSleepMinutes((m) => (m === 0 ? 15 : m === 15 ? 30 : 0))} aria-label={sleepMinutes > 0 ? `Sleep timer ${sleepMinutes} minutes` : 'Set sleep timer'} title="Sleep timer">
          <Moon size={13} /> {sleepMinutes > 0 ? `${sleepMinutes}m` : ''}
        </button>
        <button className="audio-mini-player__btn" onClick={onClose} aria-label="Close player">
          <X size={15} />
        </button>
      </div>
      <input
        className="audio-mini-player__seek"
        type="range"
        aria-label="Seek audio position"
        min={0}
        max={Math.max(1, duration || segment.durationSeconds)}
        step={0.1}
        value={currentTime}
        onChange={(e) => {
          const next = Number(e.target.value);
          setCurrentTime(next);
          if (audioRef.current) audioRef.current.currentTime = next;
        }}
      />
    </div>
  );
}
