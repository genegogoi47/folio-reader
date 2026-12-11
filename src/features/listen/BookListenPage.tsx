import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, ChevronDown, ChevronRight, Play, SlidersHorizontal } from 'lucide-react';
import { BookCover } from '../../components/layout/BookCover';
import { loadBookListenCatalogue, type ListenChapter, type ListenSubsection } from '../../core/audio/bookChapters';
import type { StoredAudioSegment } from '../../core/storage/audioLibrary';
import type { Book } from '../../types/book';
import '../../styles/listen.css';

type Props = {
  book: Book;
  bookSegments: StoredAudioSegment[];
  activeSegment: StoredAudioSegment | null;
  onBack: () => void;
  onOpenSettings: () => void;
  onPlayChapter: (book: Book, chapter: ListenChapter | ListenSubsection, chapters: ListenChapter[]) => void;
};

export function BookListenPage({
  book,
  bookSegments,
  activeSegment,
  onBack,
  onOpenSettings,
  onPlayChapter,
}: Props) {
  const [chapters, setChapters] = useState<ListenChapter[]>([]);
  const [totalUnits, setTotalUnits] = useState<number>(book.pageCount ?? 0);
  const [loading, setLoading] = useState(true);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    setLoading(true);
    void loadBookListenCatalogue(book)
      .then((res) => {
        if (!active) return;
        setChapters(res.chapters);
        setTotalUnits(res.totalUnits);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [book]);

  const savedUnits = new Set(
    bookSegments.map((s) => {
      const m = s.locator.match(/:(\d+)$/);
      return m ? Number(m[1]) : 0;
    }),
  );

  const resumeSegment = bookSegments.find((s) => (s.lastPositionSeconds ?? 0) > 1) ?? bookSegments[0];
  const resumeUnit = resumeSegment ? Number(resumeSegment.locator.match(/:(\d+)$/)?.[1] ?? 1) : 1;
  const resumeChapter =
    chapters.find((c) => resumeUnit >= c.startUnit && resumeUnit <= c.endUnit) ?? chapters[0];

  const listenedPct = totalUnits > 0 ? Math.min(100, Math.round((savedUnits.size / totalUnits) * 100)) : 0;
  const activeUnit = activeSegment?.bookId === book.id
    ? Number(activeSegment.locator.match(/:(\d+)$/)?.[1] ?? 0)
    : 0;

  const getStatusForRange = (start: number, end: number): { label: string; readyCount: number; total: number } => {
    const total = Math.max(1, end - start + 1);
    let readyCount = 0;
    for (let u = start; u <= end; u += 1) {
      if (savedUnits.has(u)) readyCount += 1;
    }
    if (activeUnit >= start && activeUnit <= end) {
      return { label: 'Listening', readyCount, total };
    }
    if (readyCount >= total) {
      return { label: 'Completed', readyCount, total };
    }
    if (readyCount > 0) {
      return { label: 'In progress', readyCount, total };
    }
    return { label: 'Not started', readyCount: 0, total };
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="listen-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 18 }}>
        <button className="text-button" onClick={onBack} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <ArrowLeft size={16} /> Your listening space
        </button>
        <button className="icon-button bordered" onClick={onOpenSettings} aria-label="Listening preferences" title="Voice & performance">
          <SlidersHorizontal size={17} />
        </button>
      </div>

      <section className="book-listen-hero">
        <BookCover book={book} size="large" />
        <div className="book-listen-hero__info">
          <span className="eyebrow">{book.format} AUDIOBOOK</span>
          <h1>{book.title}</h1>
          <p style={{ margin: 0, color: 'var(--muted-dark)', fontSize: 13 }}>{book.author}</p>
          <div className="continue-progress" style={{ marginTop: 6 }}>
            <div className="progress-track"><span style={{ width: `${listenedPct}%` }} /></div>
            <div className="progress-caption">
              <span>{bookSegments.length > 0 ? `${listenedPct}% prepared · ${chapters.length} chapters` : `${chapters.length} chapters · Ready to listen`}</span>
            </div>
          </div>
          {resumeChapter && (
            <div className="listen-controls-row" style={{ marginTop: 6 }}>
              <button className="button button--primary" onClick={() => onPlayChapter(book, resumeChapter, chapters)}>
                <Play size={15} /> {bookSegments.length > 0 ? 'Continue listening' : 'Start listening'}
              </button>
            </div>
          )}
        </div>
      </section>

      <section style={{ marginTop: 28 }}>
        <div className="section-heading">
          <div>
            <p className="eyebrow">AUDIOBOOK CONTENTS</p>
            <h2>Chapters ({chapters.length})</h2>
          </div>
        </div>

        {loading ? (
          <div className="empty-search"><strong>Loading chapters…</strong></div>
        ) : (
          <div className="chapter-list">
            {chapters.map((ch) => {
              const status = getStatusForRange(ch.startUnit, ch.endUnit);
              const hasSubs = ch.subsections.length > 0;
              const isExpanded = Boolean(expandedIds[ch.id]);
              return (
                <div key={ch.id} className="chapter-group">
                  <div className="chapter-row" style={{ cursor: 'default' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      {hasSubs && (
                        <button
                          className="icon-button"
                          style={{ width: 28, height: 28, flexShrink: 0 }}
                          onClick={() => toggleExpand(ch.id)}
                          aria-label={isExpanded ? `Collapse ${ch.title}` : `Expand ${ch.title}`}
                        >
                          {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        </button>
                      )}
                      <button
                        style={{ border: 0, background: 'none', textAlign: 'left', padding: 0, cursor: 'pointer', minWidth: 0, flex: 1 }}
                        onClick={() => onPlayChapter(book, ch, chapters)}
                      >
                        <div className="chapter-row__title">
                          <strong>{ch.title}</strong>
                          <span>
                            {book.format === 'PDF' ? `Pages ${ch.startUnit}` : `Sections ${ch.startUnit}`}
                            {ch.endUnit > ch.startUnit ? `–${ch.endUnit}` : ''}
                            {hasSubs ? ` · ${ch.subsections.length} subsections` : ''}
                          </span>
                        </div>
                      </button>
                    </div>
                    <button
                      className="chapter-row__status"
                      style={{ border: 0, background: 'none', cursor: 'pointer', padding: '4px 6px' }}
                      onClick={() => onPlayChapter(book, ch, chapters)}
                    >
                      {status.label === 'Completed' ? (
                        <><CheckCircle2 size={14} /> <span>Completed</span></>
                      ) : status.label === 'Listening' ? (
                        <span>Listening</span>
                      ) : status.label === 'In progress' ? (
                        <><Play size={13} /> <span>Continue ({status.readyCount}/{status.total})</span></>
                      ) : (
                        <><Play size={13} /> <span>Listen</span></>
                      )}
                    </button>
                  </div>

                  {hasSubs && isExpanded && (
                    <div className="chapter-subsection-list">
                      {ch.subsections.map((sub) => {
                        const subStatus = getStatusForRange(sub.startUnit, sub.endUnit);
                        return (
                          <button
                            key={sub.id}
                            className="chapter-row chapter-row--sub"
                            onClick={() => onPlayChapter(book, sub, chapters)}
                          >
                            <div className="chapter-row__title">
                              <strong>{sub.title}</strong>
                              <span>
                                {book.format === 'PDF' ? `Page ${sub.startUnit}` : `Section ${sub.startUnit}`}
                                {sub.endUnit > sub.startUnit ? `–${sub.endUnit}` : ''}
                              </span>
                            </div>
                            <div className="chapter-row__status">
                              <Play size={12} />
                              <span>{subStatus.label === 'Not started' ? 'Listen' : subStatus.label}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
