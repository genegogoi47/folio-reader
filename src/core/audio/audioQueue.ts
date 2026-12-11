import type { StoredAudioSegment } from '../storage/audioLibrary';

function parseLocatorOrder(locator: string): number {
  const match = locator.match(/:(\d+)$/);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

/**
 * Build a book-isolated, ascending page/section playback queue
 * so chapters/pages auto-advance in reading order without mixing books.
 */
export function buildBookAudioQueue(
  allSegments: StoredAudioSegment[],
  bookId: string,
): StoredAudioSegment[] {
  return allSegments
    .filter((s) => s.bookId === bookId)
    .sort((a, b) => {
      const orderDiff = parseLocatorOrder(a.locator) - parseLocatorOrder(b.locator);
      if (orderDiff !== 0) return orderDiff;
      return a.createdAt.localeCompare(b.createdAt);
    });
}
