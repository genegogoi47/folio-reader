import { describe, expect, it } from 'vitest';
import { Mp3Encoder } from '@breezystack/lamejs';
import { cleanBookAuthor, cleanBookTitle } from '../documents/metadata';
import {
  groupTextItemsIntoLines,
  mergePdfNavigationEntries,
  normaliseNavigationTitle,
  textItemsInsideAnnotation,
} from '../pdf/pdfImport';
import { detectChaptersFromStructure, extractStructuredLines, type StructuredPdfPage } from '../pdf/chapterDetection';
import { buildReflowBlocks } from '../pdf/reflow';
import { splitTextForTts } from '../audio/phononAdapter';
import { buildBookAudioQueue } from '../audio/audioQueue';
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
});
