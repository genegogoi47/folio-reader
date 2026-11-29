# Architecture — Reader PWA

## Current stack

- React 18 + TypeScript
- Vite
- Lucide React icons
- CSS design tokens and responsive component styles
- PWA manifest and a starter service worker

The initial foundation intentionally does not include document/OCR/TTS libraries. Integrate them in separate milestones with isolated adapters and tests.

## Target architecture

```text
PWA UI
  ├── Library / Search / Shelves
  ├── Book details
  ├── Hybrid reader
  ├── Audiobook player
  └── Settings

Application services
  ├── Book catalog service
  ├── Import coordinator
  ├── Reading-position service
  ├── Audio library / playback service
  └── Storage/quota/backup service

Document adapters
  ├── PDF adapter (PDF.js)
  ├── EPUB adapter (EPUB.js or validated EPUB parser)
  ├── TXT adapter
  ├── OCR adapter (Tesseract.js)
  └── Common book normalizer

Audio adapters
  ├── Phonon worker/runtime adapter
  ├── Backend capability benchmark (CPU single/multi, WebGPU)
  ├── PCM buffer handoff
  ├── MP3 encoding worker (LAME WASM candidate)
  └── HTML audio + Media Session playback

Storage
  ├── IndexedDB for structured records
  ├── OPFS for binary files where supported
  └── Cache Storage for app/model/runtime assets
```

## Suggested internal data model

### BookRecord
- `id: string`
- `title: string`
- `authors: string[]`
- `format: 'pdf' | 'epub' | 'txt'`
- `description?: string`
- `coverAssetId?: string`
- `sourceAssetId: string`
- `createdAt: number`
- `updatedAt: number`
- `processingStatus: 'queued' | 'metadata' | 'extracting' | 'ocr' | 'normalizing' | 'ready' | 'partial' | 'failed'`
- `processingWarnings: string[]`

### ContentNode
- `id: string`
- `bookId: string`
- `parentId?: string`
- `kind: 'frontMatter' | 'chapter' | 'section' | 'paragraph' | 'image' | 'table' | 'originalPage' | 'pageBreak'`
- `order: number`
- `text?: string`
- `assetId?: string`
- `sourceLocator?: { pdfPage?: number; epubCfi?: string; href?: string }`
- `confidence?: number`
- `preserveOriginal: boolean`

### ReadingPosition
- `bookId: string`
- `contentNodeId: string`
- `textOffset?: number`
- `epubCfi?: string`
- `updatedAt: number`
- `displayMode: 'page' | 'scroll'`

### AudioSegment
- `id: string`
- `bookId: string`
- `contentNodeId: string`
- `textRangeStart: number`
- `textRangeEnd: number`
- `audioAssetId: string`
- `format: 'mp3'`
- `bitrateKbps: number`
- `voiceId: string`
- `speed: number`
- `durationMs: number`
- `createdAt: number`

### UserAnnotation
- `id: string`
- `bookId: string`
- `contentNodeId: string`
- `startOffset: number`
- `endOffset: number`
- `kind: 'bookmark' | 'highlight' | 'note'`
- `text?: string`
- `createdAt: number`

## Worker responsibilities

- PDF/EPUB parsing should be asynchronous and must not block the UI.
- OCR should render one page at a time and release page canvases/bitmaps after processing.
- Phonon inference runs in a dedicated worker. Do not start MP3 encoding until the TTS job has completed for that segment.
- MP3 encoding runs in a separate worker so the user can receive progress and cancellation messages.
- Worker messages should be versioned, typed and cancellable.

## Cross-origin isolation

CPU multithreaded WebAssembly may need SharedArrayBuffer and cross-origin isolation headers. Add COOP/COEP only after testing the exact PDF worker, EPUB assets, fonts, model, and deployment resources. COEP can block resources that do not opt in. Keep a single-thread fallback.

## PWA and deployment

- Static Vite build to `dist/`.
- Vercel static hosting is sufficient for the local-first core.
- The service worker is registered only in production.
- Cache the app shell and versioned runtime/model assets deliberately. Do not blindly cache arbitrary book files or audio in the service worker.
- Background audio must use an active HTML audio element and Media Session where supported. Do not rely on a service worker staying alive or on background TTS continuing.

## Security

- Treat user-supplied EPUB HTML, SVG, images, PDF text and filenames as untrusted.
- Never execute imported scripts or trust EPUB markup.
- Sanitize allowed markup and restrict resource protocols.
- Avoid injecting imported HTML directly into the main app origin without a careful isolation/sanitization strategy.
- No server API key is required for the core experience.

## PDF import implementation milestone

The first active document-import vertical slice uses `pdfjs-dist` 6.5.438. Vite bundles the matching PDF.js module worker from the installed package; do not load a worker from an unrelated CDN version.

The import flow currently:
- accepts PDF files only;
- reads PDF title and author metadata when present, falling back to the filename and an unknown-author label;
- renders page 1 as a local cover thumbnail while preserving the original PDF blob;
- reads embedded text page by page and reports progress;
- extracts the PDF's existing outline/bookmarks, including their page destinations when resolvable;
- estimates whether a document may be scanned by counting pages with meaningful embedded text;
- stores the original PDF, cover thumbnail, per-page extracted text and outline in IndexedDB.

This milestone does not yet run OCR, infer headings from the printed table of contents, rebuild paragraphs into the final reflowable reading format, or provide the PDF reader. Those are separate milestones. The original PDF remains the source of truth, especially for front matter and complex pages.
