import JSZip from 'jszip';
import type { Book } from '../../types/book';
import { cleanBookAuthor, cleanBookTitle } from '../documents/metadata';
import {
  saveImportedTextBook,
  type TextBookBlock,
  type TextBookSection,
  type TextBookTocEntry,
} from '../storage/textLibrary';

export type DocumentImportProgress = {
  phase: 'opening' | 'cover' | 'extracting' | 'saving';
  completed: number;
  total: number;
  message: string;
};

function findFirstByLocalName(root: Document | Element, localName: string): Element | undefined {
  const target = localName.toLowerCase();
  return Array.from(root.getElementsByTagName('*')).find((el) => el.localName.toLowerCase() === target);
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function resolveZipPath(baseDir: string, relativePath: string): string {
  const clean = relativePath.split('#')[0].split('?')[0];
  if (!baseDir) return clean.replace(/^\/+/, '');
  const parts = `${baseDir}/${clean}`.split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') resolved.pop();
    else resolved.push(part);
  }
  return resolved.join('/');
}

async function extractBlocksFromHtml(
  html: string,
  sectionDir: string,
  zip: JSZip,
): Promise<{
  title?: string;
  blocks: TextBookBlock[];
  plainText: string;
}> {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // Remove scripts/styles before reading text to ensure untrusted EPUB markup cannot execute.
  doc.querySelectorAll('script, style, noscript').forEach((el) => el.remove());

  const titleEl = doc.querySelector('h1, h2, title');
  const title = titleEl?.textContent?.replace(/\s+/g, ' ').trim() || undefined;

  const blocks: TextBookBlock[] = [];
  const elements = doc.body?.querySelectorAll('h1, h2, h3, h4, p, li, blockquote, img') ?? [];

  for (const el of Array.from(elements)) {
    if (el.tagName === 'IMG') {
      const rawSrc = el.getAttribute('src');
      if (!rawSrc || /^https?:|^data:|^javascript:/i.test(rawSrc)) continue;
      const imgPath = resolveZipPath(sectionDir, decodeURIComponent(rawSrc));
      const imgFile = zip.file(imgPath);
      if (!imgFile) continue;
      const ext = imgPath.split('.').pop()?.toLowerCase() ?? 'jpeg';
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : ext === 'svg' ? '' : 'image/jpeg';
      if (!mime) continue; // Skip SVG to avoid scriptable vector markup
      const bytes = await imgFile.async('uint8array');
      if (bytes.length > 0 && bytes.length <= 4 * 1024 * 1024) {
        const alt = el.getAttribute('alt')?.trim() || undefined;
        blocks.push({
          kind: 'image',
          text: alt ?? '',
          src: `data:${mime};base64,${uint8ToBase64(bytes)}`,
          alt,
        });
      }
      continue;
    }

    const text = el.textContent?.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (/^H[1-4]$/.test(el.tagName)) {
      blocks.push({ kind: 'heading', text });
    } else if (el.tagName === 'BLOCKQUOTE') {
      blocks.push({ kind: 'quote', text });
    } else if (el.tagName === 'LI') {
      blocks.push({ kind: 'paragraph', text: `• ${text}` });
    } else {
      blocks.push({ kind: 'paragraph', text });
    }
  }

  if (blocks.length === 0) {
    const fallbackText = doc.body?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    if (fallbackText) {
      blocks.push({ kind: 'paragraph', text: fallbackText });
    }
  }

  const plainText = blocks.map((b) => b.text).filter(Boolean).join('\n\n');
  return { title, blocks, plainText };
}

export async function importEpubFile(
  file: File,
  onProgress: (progress: DocumentImportProgress) => void,
): Promise<Book> {
  onProgress({ phase: 'opening', completed: 0, total: 1, message: 'Opening your EPUB…' });
  const zip = await JSZip.loadAsync(await file.arrayBuffer());

  const containerXml = await zip.file('META-INF/container.xml')?.async('string');
  if (!containerXml) {
    throw new Error('This EPUB is missing META-INF/container.xml and cannot be opened.');
  }
  const containerDoc = new DOMParser().parseFromString(containerXml, 'application/xml');
  const opfPath = containerDoc.querySelector('rootfile')?.getAttribute('full-path');
  if (!opfPath) throw new Error('Could not locate the EPUB package manifest.');

  const opfXml = await zip.file(opfPath)?.async('string');
  if (!opfXml) throw new Error('Could not read the EPUB package manifest.');

  const opfDoc = new DOMParser().parseFromString(opfXml, 'application/xml');
  const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';

  const rawTitle = findFirstByLocalName(opfDoc, 'title')?.textContent;
  const rawAuthor = findFirstByLocalName(opfDoc, 'creator')?.textContent;
  const rawDescription = findFirstByLocalName(opfDoc, 'description')?.textContent?.trim();

  const title = cleanBookTitle(rawTitle) ?? cleanBookTitle(file.name) ?? 'Untitled EPUB';
  const author = cleanBookAuthor(rawAuthor) ?? 'Unknown author';

  const manifest = new Map<string, { href: string; mediaType: string; properties: string }>();
  opfDoc.querySelectorAll('manifest > item').forEach((item) => {
    const id = item.getAttribute('id');
    const href = item.getAttribute('href');
    if (id && href) {
      manifest.set(id, {
        href: decodeURIComponent(href),
        mediaType: item.getAttribute('media-type') ?? '',
        properties: item.getAttribute('properties') ?? '',
      });
    }
  });

  // Extract cover artwork if present.
  onProgress({ phase: 'cover', completed: 0, total: 1, message: 'Checking embedded cover artwork…' });
  let coverBlob: Blob | undefined;
  const coverMetaId = opfDoc.querySelector('meta[name="cover"]')?.getAttribute('content');
  const coverItem =
    (coverMetaId ? manifest.get(coverMetaId) : undefined) ??
    Array.from(manifest.values()).find((m) => m.properties.includes('cover-image')) ??
    Array.from(manifest.values()).find((m) => m.mediaType.startsWith('image/') && /cover/i.test(m.href));

  if (coverItem) {
    const coverPath = resolveZipPath(opfDir, coverItem.href);
    const coverFile = zip.file(coverPath);
    if (coverFile) {
      const bytes = await coverFile.async('uint8array');
      coverBlob = new Blob([bytes as BlobPart], { type: coverItem.mediaType || 'image/jpeg' });
    }
  }

  // Spine reading order
  const spineRefs: string[] = [];
  opfDoc.querySelectorAll('spine > itemref').forEach((ref) => {
    const idref = ref.getAttribute('idref');
    if (idref && manifest.has(idref)) spineRefs.push(idref);
  });

  const sections: TextBookSection[] = [];
  const hrefToSection = new Map<string, number>();

  for (let i = 0; i < spineRefs.length; i += 1) {
    const item = manifest.get(spineRefs[i])!;
    const fullPath = resolveZipPath(opfDir, item.href);
    const sectionDir = fullPath.includes('/') ? fullPath.slice(0, fullPath.lastIndexOf('/')) : '';
    const html = await zip.file(fullPath)?.async('string');
    if (html) {
      const parsed = await extractBlocksFromHtml(html, sectionDir, zip);
      if (parsed.blocks.length > 0) {
        const sectionIndex = sections.length;
        hrefToSection.set(fullPath, sectionIndex);
        sections.push({
          id: `sec-${sectionIndex + 1}`,
          href: fullPath,
          title: parsed.title ?? `Section ${sectionIndex + 1}`,
          blocks: parsed.blocks,
          plainText: parsed.plainText,
        });
      }
    }
    onProgress({
      phase: 'extracting',
      completed: i + 1,
      total: Math.max(1, spineRefs.length),
      message: `Preparing section ${i + 1} of ${spineRefs.length}`,
    });
  }

  // Parse EPUB 3 Nav or EPUB 2 NCX
  const toc: TextBookTocEntry[] = [];
  const navItem = Array.from(manifest.values()).find((m) => m.properties.includes('nav'));
  if (navItem) {
    const navPath = resolveZipPath(opfDir, navItem.href);
    const navDir = navPath.includes('/') ? navPath.slice(0, navPath.lastIndexOf('/')) : '';
    const navHtml = await zip.file(navPath)?.async('string');
    if (navHtml) {
      const navDoc = new DOMParser().parseFromString(navHtml, 'text/html');
      const tocNav = Array.from(navDoc.querySelectorAll('nav')).find(
        (n) => n.getAttribute('epub:type') === 'toc' || n.getAttribute('role') === 'doc-toc',
      ) ?? navDoc.querySelector('nav');
      const links = tocNav?.querySelectorAll('a') ?? [];
      links.forEach((a) => {
        const label = a.textContent?.replace(/\s+/g, ' ').trim();
        const href = a.getAttribute('href');
        if (!label || !href) return;
        const target = resolveZipPath(navDir, href);
        const sectionIndex = hrefToSection.get(target);
        if (typeof sectionIndex === 'number') {
          toc.push({ title: label, sectionIndex, level: 0 });
        }
      });
    }
  } else {
    const ncxItem = Array.from(manifest.values()).find((m) => m.mediaType.includes('ncx'));
    if (ncxItem) {
      const ncxPath = resolveZipPath(opfDir, ncxItem.href);
      const ncxDir = ncxPath.includes('/') ? ncxPath.slice(0, ncxPath.lastIndexOf('/')) : '';
      const ncxXml = await zip.file(ncxPath)?.async('string');
      if (ncxXml) {
        const ncxDoc = new DOMParser().parseFromString(ncxXml, 'application/xml');
        ncxDoc.querySelectorAll('navPoint').forEach((np) => {
          const label = np.querySelector('navLabel > text')?.textContent?.trim();
          const src = np.querySelector('content')?.getAttribute('src');
          if (!label || !src) return;
          const target = resolveZipPath(ncxDir, src);
          const sectionIndex = hrefToSection.get(target);
          if (typeof sectionIndex === 'number') {
            toc.push({ title: label, sectionIndex, level: 0 });
          }
        });
      }
    }
  }

  const finalToc = toc.length > 0
    ? toc
    : sections.map((sec, idx) => ({ title: sec.title, sectionIndex: idx, level: 0 }));

  const id = crypto.randomUUID();
  const book: Book = {
    id,
    title,
    author,
    format: 'EPUB',
    category: 'Unsorted',
    progress: 0,
    addedAt: new Date().toISOString().slice(0, 10),
    cover: 'olive',
    coverEyebrow: author === 'Unknown author' ? 'YOUR LIBRARY' : author.toUpperCase(),
    coverTitle: (title.length > 34 ? `${title.slice(0, 31).trim()}…` : title).toUpperCase(),
    description: rawDescription || undefined,
    chapterCount: finalToc.length || undefined,
    pageCount: sections.length,
    sourceId: id,
    sourceName: file.name,
    isImported: true,
    hasSelectableText: true,
    likelyScanned: false,
  };

  onProgress({ phase: 'saving', completed: 1, total: 1, message: 'Saving your EPUB locally…' });
  await saveImportedTextBook({
    id,
    book,
    file,
    coverBlob,
    sections,
    toc: finalToc,
    importedAt: new Date().toISOString(),
  });

  return {
    ...book,
    coverImageUrl: coverBlob ? URL.createObjectURL(coverBlob) : undefined,
  };
}
