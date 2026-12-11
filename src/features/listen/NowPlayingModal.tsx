import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  ListMusic,
  Moon,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { BookCover } from '../../components/layout/BookCover';
import { getBookUnitText, type ListenChapter } from '../../core/audio/bookChapters';
import { findActiveCueIndex, formatSourceLocation } from '../../core/audio/readAlong';
import type { StoredAudioSegment } from '../../core/storage/audioLibrary';
import type { Book } from '../../types/book';

type Props = {
  open: boolean;
  onClose: () => void;
  segment: StoredAudioSegment;
  book?: Book;
  chapters: ListenChapter[];
  playing: boolean;
  currentTime: number;
  duration: number;
  speed: number;
  sleepMinutes: number;
  hasPrev: boolean;
  hasNext: boolean;
  onTogglePlay: () => void;
  onSeek: (seconds: number) => void;
  onRewind15: () => void;
  onForward30: () => void;
  onPrev: () => void;
  onNext: () => void;
  onCycleSpeed: () => void;
  onCycleSleep: () => void;
  onOpenSettings: () => void;
  onSelectChapter?: (chapter: ListenChapter) => void;
  onOpenInReader?: () => void;
  onClosePlayer: () => void;
};

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

export function NowPlayingModal({
  open,
  onClose,
  segment,
  book,
  chapters,
  playing,
  currentTime,
  duration,
  speed,
  sleepMinutes,
  hasPrev,
  hasNext,
  onTogglePlay,
  onSeek,
  onRewind15,
  onForward30,
  onPrev,
  onNext,
  onCycleSpeed,
  onCycleSleep,
  onOpenSettings,
  onSelectChapter,
  onOpenInReader,
  onClosePlayer,
}: Props) {
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [readAlongExpanded, setReadAlongExpanded] = useState(false);
  const [fallbackPassage, setFallbackPassage] = useState('');
  const activeCueRef = useRef<HTMLSpanElement | null>(null);

  const unitNumber = segment.unitNumber ?? (Number(segment.locator.match(/:(\d+)$/)?.[1] ?? 0) || undefined);
  const totalUnits = segment.totalUnits ?? book?.pageCount;
  const locationLabel = formatSourceLocation(book?.format, unitNumber, totalUnits, segment.chapterTitle);

  useEffect(() => {
    if (!open || segment.sourceText || !book || !unitNumber) {
      setFallbackPassage('');
      return;
    }
    let active = true;
    void getBookUnitText(book, unitNumber).then((txt) => {
      if (active) setFallbackPassage(txt);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [open, segment.id, segment.sourceText, book, unitNumber]);

  const cues = segment.cues;
  const activeCueIndex = cues?.length ? findActiveCueIndex(cues, currentTime) : -1;

  useEffect(() => {
    if (!open || activeCueIndex < 0 || !activeCueRef.current) return;
    activeCueRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [open, activeCueIndex]);

  if (!open) return null;

  const total = Math.max(1, duration || segment.durationSeconds);
  const passageText = segment.sourceText || fallbackPassage || segment.textExcerpt || '';

  return (
    <div className="now-playing-backdrop" role="dialog" aria-modal="true" aria-label="Now playing">
      <div className="now-playing-topbar">
        <button className="audio-mini-player__btn" onClick={onClose} aria-label="Minimize player">
          <ChevronDown size={18} />
        </button>
        <span className="eyebrow" style={{ color: '#c39a6b' }}>NOW PLAYING</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="audio-mini-player__btn" onClick={onOpenSettings} aria-label="Voice and listening preferences" title="Voice & speed">
            <SlidersHorizontal size={16} />
          </button>
          <button className="audio-mini-player__btn" onClick={onClosePlayer} aria-label="Stop and close player" title="Stop listening">
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="now-playing-body">
        <div className="now-playing-cover">
          {book ? (
            <BookCover book={book} size="large" />
          ) : (
            <div style={{ aspectRatio: '2 / 3', background: '#353830', borderRadius: 12, display: 'grid', placeItems: 'center' }}>
              <span style={{ fontFamily: 'DM Serif Display, Georgia, serif', fontSize: 18 }}>{segment.bookTitle}</span>
            </div>
          )}
        </div>

        <div className="now-playing-titles">
          <h2>{segment.chapterTitle ?? segment.sectionLabel}</h2>
          <p>{segment.bookTitle} · {segment.bookAuthor}</p>
          {locationLabel && (
            <div className="now-playing-location" aria-label="Source reading location">
              {locationLabel}
            </div>
          )}
        </div>

        {(cues?.length || passageText) && (
          <section className="read-along-card" aria-label="Read Along">
            <div className="read-along-header">
              <span className="eyebrow" style={{ color: '#87623f' }}>READ ALONG</span>
              <div className="read-along-actions">
                {onOpenInReader && (
                  <button className="read-along-btn" onClick={onOpenInReader}>
                    <BookOpen size={12} /> Open in reader
                  </button>
                )}
                <button
                  className="read-along-btn"
                  onClick={() => setReadAlongExpanded((v) => !v)}
                  aria-expanded={readAlongExpanded}
                >
                  {readAlongExpanded ? <><ChevronUp size={12} /> Collapse</> : <><ChevronDown size={12} /> Full passage</>}
                </button>
              </div>
            </div>

            <div className={`read-along-body ${readAlongExpanded ? 'is-expanded' : ''}`}>
              {cues && cues.length > 0 ? (
                <p style={{ margin: 0 }}>
                  {cues.map((cue, idx) => {
                    const isActive = idx === activeCueIndex;
                    return (
                      <span
                        key={`${idx}-${cue.startSeconds}`}
                        ref={isActive ? activeCueRef : undefined}
                        className={`read-along-cue ${isActive ? 'is-active' : ''}`}
                      >
                        {cue.text}{' '}
                      </span>
                    );
                  })}
                </p>
              ) : (
                <>
                  <p style={{ margin: 0 }}>{passageText}</p>
                  <p className="read-along-note" style={{ marginTop: 8 }}>
                    Sentence highlighting is available for newly prepared chapters.
                  </p>
                </>
              )}
            </div>
          </section>
        )}

        <div className="now-playing-seek">
          <input
            type="range"
            aria-label="Seek position"
            min={0}
            max={total}
            step={0.1}
            value={Math.min(currentTime, total)}
            onChange={(e) => onSeek(Number(e.target.value))}
          />
          <div className="now-playing-times">
            <span>{formatTime(currentTime)}</span>
            <span>-{formatTime(Math.max(0, total - currentTime))}</span>
          </div>
        </div>

        <div className="now-playing-transport">
          <button className="audio-mini-player__btn" onClick={onPrev} disabled={!hasPrev} aria-label="Previous chapter" title="Previous">
            <SkipBack size={18} />
          </button>
          <button className="audio-mini-player__btn" onClick={onRewind15} aria-label="Rewind 15 seconds" title="Rewind 15s">
            <RotateCcw size={18} /> <span style={{ fontSize: 9 }}>15</span>
          </button>
          <button className="now-playing-play" onClick={onTogglePlay} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <Pause size={26} /> : <Play size={26} style={{ marginLeft: 2 }} />}
          </button>
          <button className="audio-mini-player__btn" onClick={onForward30} aria-label="Forward 30 seconds" title="Forward 30s">
            <RotateCw size={18} /> <span style={{ fontSize: 9 }}>30</span>
          </button>
          <button className="audio-mini-player__btn" onClick={onNext} disabled={!hasNext} aria-label="Next chapter" title="Next">
            <SkipForward size={18} />
          </button>
        </div>

        <div className="now-playing-secondary">
          <button className="audio-mini-player__btn" onClick={onCycleSpeed} aria-label={`Playback speed ${speed}x`}>
            Speed {speed}x
          </button>
          <button className="audio-mini-player__btn" onClick={onOpenSettings}>
            Voice: {segment.voiceLabel ?? (segment.voiceId === 'default' ? 'Clara' : segment.voiceId)}
          </button>
          <button className="audio-mini-player__btn" onClick={onCycleSleep}>
            <Moon size={13} style={{ marginRight: 5 }} /> {sleepMinutes > 0 ? `${sleepMinutes}m` : 'Sleep'}
          </button>
          {chapters.length > 0 && onSelectChapter && (
            <button className="audio-mini-player__btn" onClick={() => setChaptersOpen((v) => !v)}>
              <ListMusic size={14} style={{ marginRight: 5 }} /> Chapters
            </button>
          )}
        </div>

        {chaptersOpen && chapters.length > 0 && onSelectChapter && (
          <div style={{ textAlign: 'left', maxHeight: 220, overflowY: 'auto', display: 'grid', gap: 6, padding: 12, background: 'rgba(255,255,255,0.05)', borderRadius: 12 }}>
            {chapters.map((ch) => (
              <button
                key={ch.id}
                style={{ border: 0, background: 'none', color: '#f5f1e8', textAlign: 'left', padding: '8px 6px', cursor: 'pointer', fontSize: 12, borderBottom: '1px solid rgba(255,255,255,0.08)' }}
                onClick={() => {
                  onSelectChapter(ch);
                  setChaptersOpen(false);
                }}
              >
                {ch.title}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
