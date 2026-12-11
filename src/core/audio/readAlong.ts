export type ReadAlongCue = {
  text: string;
  startSeconds: number;
  endSeconds: number;
};

/**
 * Split text into sentence-level chunks for sequential TTS generation
 * while enforcing the ~5-minute safety cap (4,500 chars).
 */
export function splitSentencesForReadAlong(text: string, maxChars = 240): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const capped = cleaned.slice(0, 4500);
  const rawSentences = capped.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [capped];
  const result: string[] = [];

  for (const raw of rawSentences) {
    const s = raw.trim();
    if (!s) continue;
    if (s.length <= maxChars) {
      result.push(s);
    } else {
      // Split unusually long run-on sentences at clause boundaries or word boundaries
      const words = s.split(' ');
      let buf = '';
      for (const w of words) {
        if (buf.length + w.length + 1 <= maxChars) {
          buf = buf ? `${buf} ${w}` : w;
        } else {
          if (buf) result.push(buf);
          buf = w;
        }
      }
      if (buf) result.push(buf);
    }
  }
  return result;
}

/**
 * Find the active Read Along cue for the current HTMLAudioElement.currentTime.
 * Because currentTime is always measured in media-source seconds regardless of
 * playbackRate (1x, 1.25x, 1.5x, 2x), this mapping is speed-independent.
 */
export function findActiveCueIndex(cues: ReadAlongCue[] | undefined, currentTimeSeconds: number): number {
  if (!cues || cues.length === 0) return -1;
  const t = Math.max(0, currentTimeSeconds);
  for (let i = 0; i < cues.length; i += 1) {
    if (t >= cues[i].startSeconds && t < cues[i].endSeconds) {
      return i;
    }
  }
  // If playback is at or very near the end of the last cue, highlight the last cue.
  if (t >= cues[cues.length - 1].startSeconds) {
    return cues.length - 1;
  }
  return 0;
}

export function formatSourceLocation(
  format: 'PDF' | 'EPUB' | 'TXT' | undefined,
  unitNumber: number | undefined,
  totalUnits: number | undefined,
  chapterTitle?: string,
): string {
  if (!unitNumber || unitNumber < 1) {
    return chapterTitle ?? '';
  }
  if (format === 'PDF') {
    return totalUnits && totalUnits > 0
      ? `PDF page ${unitNumber} of ${totalUnits}`
      : `PDF page ${unitNumber}`;
  }
  const secPart = totalUnits && totalUnits > 0
    ? `Section ${unitNumber} of ${totalUnits}`
    : `Section ${unitNumber}`;
  return chapterTitle ? `${chapterTitle} · ${secPart}` : secPart;
}
