# Test plan — Reader PWA

## Foundation milestone (current)

- [ ] Install dependencies with npm.
- [ ] `npm run typecheck` passes.
- [ ] `npm run build` passes.
- [ ] Library page fits 320px, 390px, tablet and desktop widths.
- [ ] Search filters by title, author and category.
- [ ] Shelf cards filter and clear correctly.
- [ ] Book details dialog opens/closes and optional description is omitted if absent.
- [ ] Import dialog accepts PDF, EPUB and TXT file selection and clearly states that the file is not yet saved/processed.
- [ ] Theme toggle changes the app appearance.
- [ ] Navigation changes view.
- [ ] PWA manifest parses and icon resolves.
- [ ] Production service worker registers and provides the app shell offline after first visit.
- [ ] Keyboard focus and reduced-motion preference are respected.

## Document import tests (future)

Prepare representative, legally obtained test files:

- [ ] Simple text-based PDF.
- [ ] PDF with bookmarks/outlines.
- [ ] PDF with printed table of contents.
- [ ] Scanned PDF.
- [ ] Mixed text/image PDF.
- [ ] PDF with two-column text.
- [ ] PDF with tables/equations/footnotes.
- [ ] PDF with illustrated front matter.
- [ ] EPUB 3 with navigation document.
- [ ] EPUB 2 with NCX.
- [ ] EPUB with embedded cover and author images.
- [ ] Malformed or unsupported file.
- [ ] Large document and low-storage scenario.

Expected outcomes:
- No manual text-copying or user-initiated scanning.
- Preserve original cover and front matter.
- Extract real metadata only; omit missing descriptions.
- Chapter detection reports uncertain structure rather than fabricating headings.
- Complex pages remain available in original form.
- Processing can be cancelled/retried and reports actionable errors.

## Reader tests (future)

- [ ] Page swipe, edge taps and previous/next controls.
- [ ] White, Sepia and Dark themes.
- [ ] Font, size, margins and line spacing.
- [ ] Position restores after restart and reflow.
- [ ] PDF source page and EPUB CFI links remain correct.
- [ ] Bookmarks, highlights and notes persist.
- [ ] Original-page fallback opens correctly.
- [ ] Reduced motion disables/softens page transitions.

## TTS/audio tests (future)

- [ ] First model download and cached subsequent startup.
- [ ] Offline inference after model assets are cached.
- [ ] CPU single-thread and multithread performance.
- [ ] WebGPU performance and UI responsiveness.
- [ ] Cancel and recover an inference job.
- [ ] Split unusually long page text at paragraph/sentence boundaries with a five-minute output safety cap.
- [ ] No simultaneous TTS and MP3 encoding on constrained mode.
- [ ] MP3 output decodes and plays correctly on iOS/Android/desktop.
- [ ] Saved audio is correctly linked to stable text range and voice settings.
- [ ] Queue only plays generated segments and does not start hidden generation.
- [ ] Background playback and lock-screen controls tested on real devices.
- [ ] Storage quota error and user deletion/backup work.

## Target devices

- MacBook Pro M1 Pro: Safari and Chrome.
- iPhone 11 Pro: installed PWA and Safari.
- Motorola Android handset: Chrome and installed PWA.

Record browser/OS versions, document size, device heat, battery, generation time, real-time factor, memory use and scrolling responsiveness for performance tests.
