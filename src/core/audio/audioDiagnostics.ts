export type AudioTraceEventType =
  | 'generation_started'
  | 'generation_completed'
  | 'mp3_encode_started'
  | 'mp3_saved'
  | 'playback_started'
  | 'playback_ended'
  | 'prebuffer_started'
  | 'prebuffer_completed'
  | 'queue_advanced'
  | 'generation_cancelled';

export type AudioTraceEvent = {
  ts: string;
  elapsedMs: number;
  event: AudioTraceEventType;
  bookId: string;
  chapterTitle?: string;
  unitNumber: number;
  mode?: 'foreground' | 'prebuffer';
  durationMs?: number;
  audioSeconds?: number;
};

const originTime = typeof performance !== 'undefined' ? performance.now() : 0;

export function recordAudioTrace(
  entry: Omit<AudioTraceEvent, 'ts' | 'elapsedMs'>,
): void {
  if (!import.meta.env.DEV) return;
  const full: AudioTraceEvent = {
    ts: new Date().toISOString(),
    elapsedMs: Math.round((typeof performance !== 'undefined' ? performance.now() : 0) - originTime),
    ...entry,
  };
  const win = window as unknown as { __FOLIO_AUDIO_TRACE__?: AudioTraceEvent[] };
  if (!win.__FOLIO_AUDIO_TRACE__) win.__FOLIO_AUDIO_TRACE__ = [];
  win.__FOLIO_AUDIO_TRACE__.push(full);
  if (win.__FOLIO_AUDIO_TRACE__.length > 200) {
    win.__FOLIO_AUDIO_TRACE__.shift();
  }
  console.debug(
    `[FolioAudio ${full.elapsedMs}ms] ${full.event} | unit=${full.unitNumber} | mode=${full.mode ?? '-'} | chapter="${full.chapterTitle ?? '-'}"` +
      (full.durationMs !== undefined ? ` | took=${full.durationMs}ms` : '') +
      (full.audioSeconds !== undefined ? ` | audio=${full.audioSeconds.toFixed(1)}s` : ''),
  );
}
