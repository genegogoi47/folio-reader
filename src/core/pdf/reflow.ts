import type { StructuredPdfPage } from './chapterDetection';

export type ReflowBlock = {
  kind: 'heading' | 'paragraph';
  text: string;
};

/**
 * Reconstruct clean, readable paragraphs and headings for a single PDF page
 * from its structured visual lines or plain extracted text fallback.
 */
export function buildReflowBlocks(
  structuredPage: StructuredPdfPage | undefined,
  plainText: string | undefined,
): ReflowBlock[] {
  if (structuredPage && structuredPage.lines.length > 0) {
    const lines = structuredPage.lines;
    const sizes = lines.map((l) => l.fontSize).sort((a, b) => a - b);
    const medianSize = sizes[Math.floor(sizes.length / 2)] || 11;

    const blocks: ReflowBlock[] = [];
    let currentPara = '';

    const flushPara = () => {
      const trimmed = currentPara.trim();
      if (trimmed) blocks.push({ kind: 'paragraph', text: trimmed });
      currentPara = '';
    };

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const isHeading =
        line.text.length <= 100 &&
        (line.fontSize >= medianSize * 1.2 || (line.isBold && line.text.length <= 65 && !/[.,;]$/.test(line.text)));

      if (isHeading) {
        flushPara();
        blocks.push({ kind: 'heading', text: line.text });
        continue;
      }

      const prev = i > 0 ? lines[i - 1] : undefined;
      const verticalGap = prev ? prev.y - line.y : 0;
      const startsNewParagraph = prev && verticalGap > Math.max(line.fontSize * 1.65, 18);

      if (startsNewParagraph) {
        flushPara();
      }

      if (currentPara.endsWith('-') && /^[a-z]/.test(line.text)) {
        currentPara = `${currentPara.slice(0, -1)}${line.text}`;
      } else {
        currentPara = currentPara ? `${currentPara} ${line.text}` : line.text;
      }
    }
    flushPara();
    return blocks;
  }

  const raw = (plainText ?? '').trim();
  if (!raw) return [];
  return raw
    .split(/\n{2,}/)
    .map((chunk) => chunk.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((text) => ({ kind: 'paragraph' as const, text }));
}
