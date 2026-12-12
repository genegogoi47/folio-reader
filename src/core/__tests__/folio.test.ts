import { describe, expect, it } from 'vitest';
import { Mp3Encoder } from '@breezystack/lamejs';
import { cleanBookAuthor, cleanBookTitle } from '../documents/metadata';
import {
  groupTextItemsIntoLines,
  mergePdfNavigationEntries,
  normaliseNavigationTitle,
  resolveVerifiedPdfNavigation,
  textItemsInsideAnnotation,
} from '../pdf/pdfImport';
import { detectChaptersFromStructure, extractStructuredLines, type StructuredPdfPage } from '../pdf/chapterDetection';
import { buildReflowBlocks } from '../pdf/reflow';
import {
  buildRuntimeStatus,
  CURATED_ENGLISH_VOICES,
  getModeAvailability,
  resolveGenerationConfig,
  splitTextForTts,
} from '../audio/phononAdapter';
import { buildBookAudioQueue } from '../audio/audioQueue';
import { buildAudiobookCatalogue } from '../audio/bookChapters';
import {
  findActiveCueIndex,
  formatSourceLocation,
  splitSentencesForReadAlong,
} from '../audio/readAlong';
import type { StoredAudioSegment } from '../storage/audioLibrary';

describe('Metadata cleanup', () => {
  it('cleans distribution-site suffixes and preserves legitimate words', () => {
    expect(cleanBookTitle('Atomic habits (PDFDrive.com).pdf')).toBe('Atomic habits');
    expect(cleanBookTitle('Deep Work - Anna\'s Archive.epub')).toBe('Deep Work');
    expect(cleanBookAuthor('Unknown')).toBeUndefined();
    expect(cleanBookAuthor('James Clear')).toBe('James Clear');
  });
});

describe('Printed Contents Link Matching', () => {
  it('does not merge neighbouring rows even when annotation rect has generous padding', () => {
    const items = [
      { str: 'Title Page', transform: [11, 0, 0, 11, 72, 600], width: 55, height: 11 },
      { str: 'Copyright', transform: [11, 0, 0, 11, 72, 588], width: 52, height: 11 },
      { str: 'Epigraph', transform: [11, 0, 0, 11, 72, 576], width: 46, height: 11 },
    ];
    const lines = groupTextItemsIntoLines(items);
    expect(lines).toHaveLength(3);

    // Padded rect around "Title Page" (height = 19pt, ~1.73x line height, bottom touches Copyright top)
    const matched = textItemsInsideAnnotation(lines, [70, 591, 220, 610]);
    expect(matched.text).toBe('Title Page');
  });

  it('isolates columns when two links share the same baseline', () => {
    const items = [
      { str: '1 The Surprising Power', transform: [11, 0, 0, 11, 60, 500], width: 130, height: 11 },
      { str: '2 How Your Habits Shape', transform: [11, 0, 0, 11, 320, 500], width: 135, height: 11 },
    ];
    const lines = groupTextItemsIntoLines(items);
    expect(textItemsInsideAnnotation(lines, [58, 496, 195, 511]).text).toBe('1 The Surprising Power');
    expect(textItemsInsideAnnotation(lines, [318, 496, 460, 511]).text).toBe('2 How Your Habits Shape');
  });

  it('merges outline and printed contents without duplicating prefixed chapter titles', () => {
    const outline = [
      { title: 'Title Page', pageNumber: 2, level: 0 },
      { title: 'Chapter 1: The Surprising Power of Atomic Habits', pageNumber: 15, level: 1 },
      { title: 'Conclusion', pageNumber: 250, level: 0 },
    ];
    const contentsLinks = [
      { title: 'Title Page', pageNumber: 2, level: 0, sourcePage: 6 },
      { title: '1 The Surprising Power of Atomic Habits', pageNumber: 16, level: 1, sourcePage: 6 },
      { title: 'Appendix', pageNumber: 255, level: 0, sourcePage: 7 },
    ];

    const merged = mergePdfNavigationEntries(outline, contentsLinks);
    expect(merged.map((e) => e.title)).toEqual([
      'Title Page',
      'Chapter 1: The Surprising Power of Atomic Habits',
      'Conclusion',
      'Appendix',
    ]);
    // Verified internal link destination updates the chapter's physical page
    expect(merged[1].pageNumber).toBe(16);
  });

  it('normalises accents and punctuation consistently', () => {
    expect(normaliseNavigationTitle('Café — Chapter 1!')).toBe('cafe chapter 1');
  });
});

describe('Structured Text, Chapter Offset & Reflow', () => {
  it('estimates printed-to-physical page offset from printed TOC', () => {
    const pages: StructuredPdfPage[] = Array.from({ length: 30 }, (_, idx) => {
      const pageNumber = idx + 1;
      if (pageNumber === 4) {
        return {
          pageNumber,
          width: 600,
          height: 800,
          hasComplexLayout: true,
          isFrontMatter: true,
          lines: [
            { text: 'Table of Contents', x: 72, y: 700, width: 140, fontSize: 16, isBold: true, isItalic: false },
            { text: 'Introduction ........ 1', x: 72, y: 660, width: 300, fontSize: 11, isBold: false, isItalic: false },
            { text: 'Chapter One ........ 5', x: 72, y: 640, width: 300, fontSize: 11, isBold: false, isItalic: false },
            { text: 'Chapter Two ........ 12', x: 72, y: 620, width: 300, fontSize: 11, isBold: false, isItalic: false },
          ],
        };
      }
      if (pageNumber === 11) {
        return {
          pageNumber,
          width: 600,
          height: 800,
          hasComplexLayout: false,
          isFrontMatter: false,
          lines: [{ text: 'Introduction', x: 72, y: 700, width: 120, fontSize: 18, isBold: true, isItalic: false }],
        };
      }
      if (pageNumber === 15) {
        return {
          pageNumber,
          width: 600,
          height: 800,
          hasComplexLayout: false,
          isFrontMatter: false,
          lines: [{ text: 'Chapter One', x: 72, y: 700, width: 120, fontSize: 18, isBold: true, isItalic: false }],
        };
      }
      return {
        pageNumber,
        width: 600,
        height: 800,
        hasComplexLayout: false,
        isFrontMatter: pageNumber <= 2,
        lines: [{ text: 'Body paragraph text.', x: 72, y: 650, width: 400, fontSize: 11, isBold: false, isItalic: false }],
      };
    });

    const detected = detectChaptersFromStructure(pages, []);
    expect(detected).toHaveLength(3);
    // Offset is +10 (printed 1 -> physical 11, printed 5 -> physical 15)
    expect(detected[0]).toMatchObject({ title: 'Introduction', pageNumber: 11 });
    expect(detected[1]).toMatchObject({ title: 'Chapter One', pageNumber: 15 });
    expect(detected[2]).toMatchObject({ title: 'Chapter Two', pageNumber: 22 });
  });

  it('reconstructs reflow blocks with hyphenation repair and headings', () => {
    const lines = extractStructuredLines([
      { str: '1. Overview', transform: [16, 0, 0, 16, 72, 700], width: 90, height: 16, fontName: 'F1' },
      { str: 'This is a hyphen-', transform: [11, 0, 0, 11, 72, 660], width: 100, height: 11, fontName: 'F2' },
      { str: 'ated word.', transform: [11, 0, 0, 11, 72, 645], width: 60, height: 11, fontName: 'F2' },
    ], { F1: { fontFamily: 'Serif-Bold' }, F2: { fontFamily: 'Serif' } });

    const blocks = buildReflowBlocks(
      { pageNumber: 3, width: 600, height: 800, lines, hasComplexLayout: false, isFrontMatter: false },
      undefined,
    );
    expect(blocks).toEqual([
      { kind: 'heading', text: '1. Overview' },
      { kind: 'paragraph', text: 'This is a hyphenated word.' },
    ]);
  });
});

describe('Audio TTS Chunking & MP3 Encoding', () => {
  it('splits text on sentence boundaries within safety cap', () => {
    const chunks = splitTextForTts('First sentence. Second sentence! Third sentence?', 25);
    expect(chunks).toEqual(['First sentence.', 'Second sentence!', 'Third sentence?']);
  });

  it('encodes mono Float32 PCM into valid MP3 frames via LAME', () => {
    const sampleRate = 24000;
    const samples = new Float32Array(sampleRate); // 1 second 440Hz tone
    for (let i = 0; i < samples.length; i += 1) {
      samples[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.25;
    }
    const encoder = new Mp3Encoder(1, sampleRate, 64);
    const int16 = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i += 1) {
      int16[i] = samples[i] * 0x7fff;
    }
    const frame = encoder.encodeBuffer(int16.subarray(0, 1152));
    const rest = encoder.encodeBuffer(int16.subarray(1152));
    const tail = encoder.flush();
    const totalLength = frame.length + rest.length + tail.length;
    expect(totalLength).toBeGreaterThan(1000);
    // Check MPEG-1/2 Layer III sync word (0xFF 0xE0 mask)
    const bytes = new Uint8Array(frame.length > 0 ? frame : rest);
    expect(bytes[0]).toBe(0xff);
    expect((bytes[1] & 0xe0) === 0xe0).toBe(true);
  });

  it('orders audio queue ascending by page/section and isolates books', () => {
    const mk = (id: string, bookId: string, locator: string, createdAt: string): StoredAudioSegment => ({
      id,
      bookId,
      bookTitle: bookId,
      bookAuthor: 'Author',
      locator,
      sectionLabel: locator,
      textExcerpt: 'text',
      voiceId: 'default',
      bitrateKbps: 64,
      durationSeconds: 10,
      mp3Blob: new Blob([], { type: 'audio/mpeg' }),
      createdAt,
    });
    const segments = [
      mk('a-10', 'book-a', 'page:10', '2026-12-11T10:02:00Z'),
      mk('b-1', 'book-b', 'page:1', '2026-12-11T10:03:00Z'),
      mk('a-3', 'book-a', 'page:3', '2026-12-11T10:01:00Z'),
      mk('a-4', 'book-a', 'page:4', '2026-12-11T10:04:00Z'),
    ];
    const queueA = buildBookAudioQueue(segments, 'book-a');
    expect(queueA.map((s) => s.id)).toEqual(['a-3', 'a-4', 'a-10']);
    expect(buildBookAudioQueue(segments, 'book-b').map((s) => s.id)).toEqual(['b-1']);
  });

  it('exposes curated official English voices with real descriptions and URLs', () => {
    expect(CURATED_ENGLISH_VOICES.length).toBeGreaterThanOrEqual(5);
    expect(CURATED_ENGLISH_VOICES[0].id).toBe('default');
    for (const v of CURATED_ENGLISH_VOICES.slice(1)) {
      expect(v.url).toMatch(/^https:\/\/huggingface\.co\/gradium\/phonon-voices\/resolve\/main\/voices\/.+\.safetensors$/);
      expect(v.description.length).toBeGreaterThan(10);
    }
  });

  it('builds clean audiobook chapters: filters front matter, deduplicates, groups subsections, and sets boundaries', () => {
    const raw = [
      { title: 'Title Page', unitNumber: 2, level: 0 },
      { title: 'Copyright', unitNumber: 3, level: 0 },
      { title: 'Epigraph', unitNumber: 4, level: 0 },
      { title: 'Contents', unitNumber: 6, level: 0 },
      { title: 'Introduction: My Story', unitNumber: 8, level: 0 },
      { title: 'The Fundamentals', unitNumber: 13, level: 0 },
      { title: '1 The Surprising Power of Atomic Habits', unitNumber: 15, level: 1 },
      { title: '1. The Surprising Power of Atomic Habits', unitNumber: 15, level: 1 },
      { title: '2 How Your Habits Shape Your Identity', unitNumber: 29, level: 1 },
      { title: 'Conclusion', unitNumber: 240, level: 0 },
    ];

    const catalogue = buildAudiobookCatalogue(raw, 250, 'Page');
    expect(catalogue.map((c) => c.title)).toEqual([
      'Introduction: My Story',
      'The Fundamentals',
      'Conclusion',
    ]);
    expect(catalogue[0]).toMatchObject({ startUnit: 8, endUnit: 12 });
    expect(catalogue[1]).toMatchObject({ startUnit: 13, endUnit: 239 });
    expect(catalogue[1].subsections).toHaveLength(2);
    expect(catalogue[1].subsections[0]).toMatchObject({
      title: '1 The Surprising Power of Atomic Habits',
      startUnit: 15,
      endUnit: 28,
    });
    expect(catalogue[1].subsections[1]).toMatchObject({
      title: '2 How Your Habits Shape Your Identity',
      startUnit: 29,
      endUnit: 239,
    });
    expect(catalogue[2]).toMatchObject({ startUnit: 240, endUnit: 250 });
  });

  it('relocates outline entry from empty/title page 2 to actual heading on physical page 8', () => {
    const pageTexts = [
      '', // page 1: cover
      '', // page 2: image-only title page (incorrect outline target)
      'Copyright 2018 by James Clear. All rights reserved.', // page 3
      'Epigraph quote here.', // page 4
      '', // page 5
      'Contents\nTitle Page\nCopyright\nEpigraph\nIntroduction: My Story\nThe Fundamentals\nWhy Tiny Changes Make a Big Difference', // page 6 (must be skipped!)
      '1 The Surprising Power of Atomic Habits\n2 How Your Habits Shape Your Identity\n3 How to Build Better Habits\nThe 1st Law\nMake It Obvious\nChapters 4-7', // page 7 (contents continuation, must be skipped!)
      'Introduction\nMy Story\nOn the final day of my sophomore year of high school, I was hit in the face with a baseball bat.', // page 8
      'Body text of introduction page 9 with plenty of narrative words.',
      'Body text of introduction page 10.',
      'Body text of introduction page 11.',
      'Body text of introduction page 12.',
      'The Fundamentals\nWhy Tiny Changes Make a Big Difference\nIt is so easy to overestimate the importance of one defining moment.', // page 13
    ];

    const badOutline = [
      { title: 'Title Page', pageNumber: 2, level: 0 },
      { title: 'Copyright', pageNumber: 3, level: 0 },
      { title: 'Introduction: My Story', pageNumber: 2, level: 0 },
      { title: 'The Fundamentals', pageNumber: 13, level: 0 },
    ];

    // Case 1: No contentsLinks yet -> verifyNavigationDestinations relocates from page 2 to page 8
    const verifiedNoLinks = resolveVerifiedPdfNavigation(badOutline, [], pageTexts);
    expect(verifiedNoLinks.find((e) => e.title === 'Introduction: My Story')?.pageNumber).toBe(8);
    expect(verifiedNoLinks.find((e) => e.title === 'The Fundamentals')?.pageNumber).toBe(13);

    // Case 2: Printed contents link "My Story" -> page 8 overrides outline "Introduction: My Story" -> page 2
    const verifiedWithLink = resolveVerifiedPdfNavigation(
      badOutline,
      [{ title: 'My Story', pageNumber: 8, level: 0, sourcePage: 6 }],
      pageTexts,
    );
    expect(verifiedWithLink.find((e) => e.title === 'Introduction: My Story')?.pageNumber).toBe(8);

    // Audiobook catalogue uses corrected canonical navigation: starts at page 8, ends at page 12
    const catalogue = buildAudiobookCatalogue(
      verifiedWithLink.map((e) => ({ title: e.title, unitNumber: e.pageNumber!, level: e.level })),
      pageTexts.length,
      'Page',
    );
    expect(catalogue[0]).toMatchObject({ title: 'Introduction: My Story', startUnit: 8, endUnit: 12 });
    expect(catalogue[1]).toMatchObject({ title: 'The Fundamentals', startUnit: 13, endUnit: 13 });
  });

  it('maps Read Along sentence cues accurately by audio currentTime and formats PDF/EPUB locations', () => {
    const sentences = splitSentencesForReadAlong('First sentence. Second sentence! Third sentence?');
    expect(sentences).toEqual(['First sentence.', 'Second sentence!', 'Third sentence?']);

    const cues = [
      { text: 'First sentence.', startSeconds: 0, endSeconds: 1.4 },
      { text: 'Second sentence!', startSeconds: 1.4, endSeconds: 3.1 },
      { text: 'Third sentence?', startSeconds: 3.1, endSeconds: 4.5 },
    ];
    expect(findActiveCueIndex(cues, 0.5)).toBe(0);
    expect(findActiveCueIndex(cues, 2.0)).toBe(1);
    expect(findActiveCueIndex(cues, 4.2)).toBe(2);
    expect(findActiveCueIndex(undefined, 2.0)).toBe(-1); // legacy segment without cues

    expect(formatSourceLocation('PDF', 19, 256, 'Chapter 1')).toBe('PDF page 19 of 256');
    expect(formatSourceLocation('EPUB', 3, 12, 'Chapter 1')).toBe('Chapter 1 · Section 3 of 12');
  });

  it('maps all 4 generation modes to exact Phonon configurations and reports fallbacks accurately', () => {
    expect(resolveGenerationConfig('cpu-single')).toEqual({ device: 'cpu', threads: 1 });
    expect(resolveGenerationConfig('cpu-multi')).toEqual({ device: 'cpu', threads: 'auto' });
    expect(resolveGenerationConfig('webgpu')).toEqual({ device: 'webgpu', threads: 1 });
    expect(resolveGenerationConfig('auto')).toEqual({ device: 'auto', threads: 'auto' });

    expect(getModeAvailability('cpu-multi', { crossOriginIsolated: false, hardwareConcurrency: 8, hasWebGpu: true }).available).toBe(false);
    expect(getModeAvailability('cpu-multi', { crossOriginIsolated: true, hardwareConcurrency: 8, hasWebGpu: true }).available).toBe(true);
    expect(getModeAvailability('webgpu', { crossOriginIsolated: false, hardwareConcurrency: 8, hasWebGpu: false }).available).toBe(false);
    expect(getModeAvailability('webgpu', { crossOriginIsolated: false, hardwareConcurrency: 8, hasWebGpu: true }).available).toBe(true);

    const fallbackMulti = buildRuntimeStatus('cpu-multi', {
      device: 'cpu',
      threads: 1,
      deviceReason: 'requested',
      threadsReason: 'the page is not cross-origin isolated',
    });
    expect(fallbackMulti.actualThreads).toBe(1);
    expect(fallbackMulti.fallbackNotice).toMatch(/single-thread mode/i);

    const webgpuOk = buildRuntimeStatus('webgpu', {
      device: 'webgpu',
      threads: 1,
      deviceReason: 'requested',
      threadsReason: 'default',
    });
    expect(webgpuOk.actualDevice).toBe('webgpu');
    expect(webgpuOk.fallbackNotice).toBeUndefined();
  });
});
