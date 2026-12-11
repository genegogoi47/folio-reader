import type { Book } from '../../types/book';
import { normaliseNavigationTitle, resolveVerifiedPdfNavigation } from '../pdf/pdfImport';
import { getStoredPdf } from '../storage/pdfLibrary';
import { getStoredTextBook } from '../storage/textLibrary';

export type ListenSubsection = {
  id: string;
  title: string;
  startUnit: number;
  endUnit: number;
};

export type ListenChapter = {
  id: string;
  index: number;
  title: string;
  startUnit: number; // 1-based page (PDF) or 1-based section (EPUB/TXT)
  endUnit: number;
  level: number;
  subsections: ListenSubsection[];
};

const NON_NARRATIVE_FRONT_MATTER = /^(?:cover|title\s*page|half\s*title|copyright|copyright\s*page|dedication|epigraph|table\s*of\s*contents|contents|also\s*by|about\s*the\s*author|acknowledg?ments?|index|notes|bibliography|credits)$/i;

export function isNonNarrativeFrontMatter(title: string): boolean {
  const cleaned = title.replace(/[:.\-–—]+$/g, '').trim();
  return NON_NARRATIVE_FRONT_MATTER.test(cleaned);
}

export type RawNavEntry = {
  title: string;
  unitNumber: number;
  level: number;
};

/**
 * Transform raw PDF/EPUB navigation entries into a clean audiobook chapter catalogue:
 * - Excludes non-narrative front/back matter (Title Page, Copyright, Epigraph, Contents, etc.)
 *   while preserving Forewords, Introductions, Prologues, Epilogues, and Conclusions.
 * - Deduplicates repeated headings on the same starting unit.
 * - Groups level > 0 subsections under their parent top-level chapter.
 * - Computes non-overlapping [startUnit, endUnit] ranges.
 */
export function buildAudiobookCatalogue(
  rawEntries: RawNavEntry[],
  totalUnits: number,
  unitLabel: 'Page' | 'Section',
): ListenChapter[] {
  const valid = rawEntries
    .filter((e) => Number.isFinite(e.unitNumber) && e.unitNumber >= 1 && (totalUnits <= 0 || e.unitNumber <= totalUnits))
    .filter((e) => !isNonNarrativeFrontMatter(e.title));

  // Deduplicate entries that share the same normalized title or exact same start unit + similar title
  const deduped: RawNavEntry[] = [];
  const seenTitles = new Set<string>();
  for (const entry of valid) {
    const norm = normaliseNavigationTitle(entry.title);
    if (!norm) continue;
    const key = `${norm}|${entry.unitNumber}`;
    if (seenTitles.has(key)) continue;
    const sameUnitDup = deduped.find(
      (prev) =>
        prev.unitNumber === entry.unitNumber &&
        (normaliseNavigationTitle(prev.title).includes(norm) || norm.includes(normaliseNavigationTitle(prev.title))),
    );
    if (sameUnitDup) continue;
    seenTitles.add(key);
    deduped.push(entry);
  }

  if (deduped.length === 0) {
    if (totalUnits <= 0) return [];
    return Array.from({ length: totalUnits }, (_, i) => ({
      id: `unit-${i + 1}`,
      index: i + 1,
      title: `${unitLabel} ${i + 1}`,
      startUnit: i + 1,
      endUnit: i + 1,
      level: 0,
      subsections: [],
    }));
  }

  // Determine base level (minimum level present in filtered entries)
  const minLevel = Math.min(...deduped.map((e) => e.level));
  const chapters: ListenChapter[] = [];

  for (let i = 0; i < deduped.length; i += 1) {
    const entry = deduped[i];
    const isTopLevel = entry.level <= minLevel || chapters.length === 0;
    if (isTopLevel) {
      chapters.push({
        id: `ch-${chapters.length + 1}-${entry.unitNumber}`,
        index: chapters.length + 1,
        title: entry.title,
        startUnit: entry.unitNumber,
        endUnit: entry.unitNumber,
        level: 0,
        subsections: [],
      });
    } else {
      const parent = chapters[chapters.length - 1];
      parent.subsections.push({
        id: `sub-${parent.index}-${parent.subsections.length + 1}-${entry.unitNumber}`,
        title: entry.title,
        startUnit: entry.unitNumber,
        endUnit: entry.unitNumber,
      });
    }
  }

  // Assign non-overlapping [startUnit, endUnit] ranges to top-level chapters & subsections
  const effectiveTotal = Math.max(totalUnits, chapters[chapters.length - 1]?.startUnit ?? 1);
  for (let i = 0; i < chapters.length; i += 1) {
    const ch = chapters[i];
    const nextStart = chapters[i + 1]?.startUnit;
    ch.endUnit = nextStart && nextStart > ch.startUnit
      ? nextStart - 1
      : i === chapters.length - 1
        ? effectiveTotal
        : ch.startUnit;

    for (let j = 0; j < ch.subsections.length; j += 1) {
      const sub = ch.subsections[j];
      const nextSubStart = ch.subsections[j + 1]?.startUnit;
      sub.endUnit = nextSubStart && nextSubStart > sub.startUnit
        ? Math.min(ch.endUnit, nextSubStart - 1)
        : j === ch.subsections.length - 1
          ? ch.endUnit
          : sub.startUnit;
    }
  }

  return chapters;
}

export async function loadBookListenCatalogue(book: Book): Promise<{
  chapters: ListenChapter[];
  totalUnits: number;
}> {
  if (book.format === 'PDF') {
    const stored = await getStoredPdf(book.id);
    if (!stored) return { chapters: [], totalUnits: book.pageCount ?? 0 };
    const totalUnits = stored.pageTexts.length || book.pageCount || 0;
    const nav = resolveVerifiedPdfNavigation(stored.outline ?? [], stored.contentsLinks ?? [], stored.pageTexts ?? [])
      .filter((entry): entry is typeof entry & { pageNumber: number } => typeof entry.pageNumber === 'number')
      .map((entry) => ({
        title: entry.title,
        unitNumber: entry.pageNumber,
        level: entry.level,
      }));

    return {
      chapters: buildAudiobookCatalogue(nav, totalUnits, 'Page'),
      totalUnits,
    };
  }

  const stored = await getStoredTextBook(book.id);
  if (!stored) return { chapters: [], totalUnits: book.pageCount ?? 0 };
  const totalUnits = stored.sections.length;
  const raw: RawNavEntry[] = (stored.toc.length > 0
    ? stored.toc
    : stored.sections.map((s, idx) => ({ title: s.title, sectionIndex: idx, level: 0 }))
  ).map((entry) => ({
    title: entry.title,
    unitNumber: entry.sectionIndex + 1,
    level: entry.level,
  }));

  return {
    chapters: buildAudiobookCatalogue(raw, totalUnits, 'Section'),
    totalUnits,
  };
}

export async function getBookUnitText(book: Book, unitNumber: number): Promise<string> {
  if (unitNumber < 1) return '';
  if (book.format === 'PDF') {
    const stored = await getStoredPdf(book.id);
    return stored?.pageTexts[unitNumber - 1] ?? '';
  }
  const stored = await getStoredTextBook(book.id);
  return stored?.sections[unitNumber - 1]?.plainText ?? '';
}

/**
 * Find the first unit within [startUnit..endUnit] that contains speakable text,
 * safely skipping occasional blank, image-only, or illustration pages inside a chapter.
 */
export async function findNextSpeakableUnit(
  book: Book,
  startUnit: number,
  endUnit: number,
): Promise<{ unitNumber: number; text: string } | null> {
  const safeEnd = Math.max(startUnit, endUnit);
  for (let u = Math.max(1, startUnit); u <= safeEnd; u += 1) {
    const text = (await getBookUnitText(book, u)).trim();
    if (text.replace(/\s+/g, '').length >= 4) {
      return { unitNumber: u, text };
    }
  }
  return null;
}
