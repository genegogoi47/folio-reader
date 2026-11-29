# Product specification — Reader PWA

## Product vision

A premium, mobile-first, local-first Progressive Web App that combines a Kindle-like reading experience with an Audible-like listening experience. Users import compatible documents, the app automatically turns them into organised digital books, and users can read or generate local AI narration.

The experience should feel like a carefully designed paid reading app. The library should feel like a private bookstore, the reader should be calm and immersive, and the audiobook player should feel like a dedicated audio product.

## Platforms

- Installable PWA for iOS Safari and Android Chrome.
- Responsive desktop web experience for Safari and Chrome.
- No native iOS or Android application in V1.

## V1 principles

1. Local-first: the core library, reading, and generated audio are stored on the device.
2. No mandatory account, cloud database, or paid cloud TTS API.
3. Import should be automatic after the user selects a compatible file. Users must not manually copy text or initiate scans.
4. The original source document is retained locally where storage permits.
5. The app uses a hybrid reading engine: preserve designed pages and complex layouts, while making ordinary text comfortable and reflowable.
6. Never fabricate book metadata, descriptions, chapter titles, or progress.
7. Reading should remain responsive on weaker phones. OCR and TTS must not monopolise the main thread.
8. Background playback uses already-generated audio files. Do not rely on live speech synthesis or background TTS generation.

## Supported formats

### V1
- PDF: ordinary text PDFs, scanned PDFs via automatic local OCR, image-heavy and complex-layout PDFs with original-page fallback.
- EPUB: EPUB 3 and older EPUB 2 where supported by the chosen parser.
- TXT: basic text import as a simple additional format.

DRM-protected content must not be bypassed. Unsupported or corrupt files should produce clear errors.

## Automatic book conversion

After user-initiated file selection:

1. Validate file type and size.
2. Read available metadata.
3. Identify cover art (EPUB metadata/cover first; PDF first page or embedded artwork fallback).
4. Preserve cover, title/copyright pages, author photographs, illustrations, and other designed front matter. The agreed default is to preserve the first two original pages visually when those pages contain front matter/design; avoid blindly deleting or replacing source artwork.
5. Extract ordinary text automatically.
6. Detect scanned pages and run local OCR automatically where needed.
7. Extract EPUB navigation from its package navigation structures.
8. For PDF, use existing document outlines/bookmarks first, then printed contents-page analysis, then heading heuristics. Do not promise perfect chapter detection.
9. Organise reliable content into a shared internal book representation.
10. Keep a source-page/original-content fallback whenever reconstruction is uncertain.
11. Make the first readable content available as early as practical, then continue remaining processing while the app is active.

### Description behaviour

Show a description only when the source actually provides one in metadata or a clearly identified description section. If no description exists, omit the description area entirely and allow the introduction and chapter list to move naturally into its place. Do not generate or invent a description in V1.

### Chapter detection fallback

- EPUB: use built-in navigation/TOC first, then internal heading structure.
- PDF: outline/bookmarks first; printed table of contents next; typography/numbering/spacing heading detection after that; OCR text analysis for scanned pages.
- If confidence is poor, show a simple reading entry point and available original contents page rather than fabricated chapters.
- Preserve nested sections when reliable.

## Hybrid reader

- Default navigation: horizontal page-turning/swiping.
- Optional reading mode: continuous scrolling.
- Preserve original cover and designed front matter, including first pages with visual design.
- Reflow ordinary body text.
- Preserve illustrations in reading flow where reliable.
- Show the original page for tables, formulas, columns, or other layouts that cannot be reconstructed safely.
- Themes: White, Sepia, Dark. Sepia is the default reading theme.
- Adjustable font family, font size, line spacing, and margins.
- Immersive controls hidden by default; tap to reveal them.
- Table of contents, bookmarks, highlights, notes, and automatic reading progress.
- Stable text anchors (or EPUB CFI references) rather than ephemeral display-page numbers.

## Audiobook experience

- English-only local AI narration in V1.
- Local Phonon 31M model based on the user's prior successful prototype.
- Generate narration for the currently displayed PDF page / current EPUB reading section. One page/section per generation job is the product default.
- A five-minute maximum audio duration is a safety cap for unusually long page jobs; split text at paragraph/sentence boundaries when necessary.
- Show real inference progress, not simulated percentages.
- Audio is generated as PCM, then MP3 encoded after TTS completes. Avoid simultaneous encoding and inference on weaker devices.
- Target MP3 output: 64–80 kbps mono, subject to quality and performance tests.
- Save audio locally and link it to a stable text range, book, voice, and generation settings.
- Existing saved audio is not silently regenerated when voice settings change.
- Playback supports speed, rewind/forward, queue, sleep timer, and saved position.
- Background playback uses HTML audio and Media Session where supported. Test separately on iOS and Android.
- Queue plays only already-generated audio. It must not secretly start new TTS jobs.

## Performance strategy

- Treat CPU single-thread, CPU multithread, and WebGPU as candidates to benchmark, not fixed assumptions.
- Use device/runtime benchmarks that consider generation speed and UI responsiveness.
- CPU multithreading is a first-class mode, not merely a fallback.
- Do not choose WebGPU only because it exists.
- On the user's prior Motorola prototype, CPU 8-thread mode was approximately 1.56x real time without noticeable scrolling lag; WebGPU was approximately 0.64x and caused scrolling lag. Re-test in the production application before encoding a device-specific rule.
- Ensure OCR/TTS runs in workers where the libraries permit it.
- Avoid simultaneous OCR, TTS, and MP3 encoding on low-end hardware.

## Local storage and privacy

- IndexedDB: metadata, chapters, positions, notes, bookmarks, settings and audio indexes.
- OPFS where available: original files, audio binaries and large assets; provide a tested fallback.
- Cache Storage: application shell, required runtime assets, and model assets where appropriate.
- Request persistent storage when available; check quota and handle quota failures.
- Provide user-controlled export/backup and deletion controls.
- Imported content is untrusted input. Sanitize rendered EPUB/HTML and do not execute scripts from imported files.
- Browser storage is not guaranteed permanent; communicate backup limitations accurately.

## V1 navigation

- Library
- Listen
- Discover (initially a planned/empty state; future lawful book discovery)
- Profile / Preferences

## Current foundation milestone

Implemented:
- React + TypeScript + Vite project shell.
- Responsive premium library UI and sample book covers.
- Search/filter sample data.
- Book details preview.
- Light/dark application appearance toggle.
- Import file picker preview with honest notice that processing is not yet implemented.
- PWA manifest and starter production service worker.
- Initial product, architecture, and test documentation.

Not implemented yet:
- Actual durable document import.
- PDF.js or EPUB.js processing.
- OCR and chapter extraction.
- Hybrid reading engine and page turning.
- Phonon inference, adaptive backend selection, MP3 encoding.
- IndexedDB/OPFS library persistence.
- Real audio playback and background lock-screen integration.
