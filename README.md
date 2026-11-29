# Folio — Reader PWA foundation

A premium, local-first reading and audiobook PWA foundation. The current milestone contains the responsive library interface, sample book data, a preview-only import picker, a book-details dialog, PWA manifest/service-worker starter, and product documentation.

> **Important:** This is the foundation milestone, not the complete reading product. PDF/EPUB parsing, OCR, durable book import, Phonon inference, MP3 encoding, persistent library storage, and real audio playback are planned but not implemented yet. The UI labels those features honestly.

## Requirements

- Node.js 22.12+ recommended
- npm

## Run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite.

## Verify

```bash
npm run typecheck
npm run build
npm run preview
```

## Current interactions

- Search sample titles, authors, and categories.
- Filter books by clicking a shelf.
- Open a sample book's details.
- Switch between Library, Listen, Discover, and Profile views.
- Switch light/dark appearance.
- Open the import picker and select a PDF, EPUB, or TXT file. The selected file is not uploaded or saved: the notice explains that document processing is a later milestone.

## Deployment

This is a static Vite application and can be deployed to Vercel with:

- Build command: `npm run build`
- Output directory: `dist`

The PWA service worker is registered only in production builds. Test the installed PWA over HTTPS after deployment.

## Working name

“Folio” is a temporary interface name. Product branding has not been finalised.
