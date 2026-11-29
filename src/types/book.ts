export type BookFormat = 'PDF' | 'EPUB' | 'TXT';
export type BookCategory = 'Business' | 'Personal growth' | 'Fiction' | 'Science' | 'Unsorted';

export interface Book {
  id: string;
  title: string;
  author: string;
  format: BookFormat;
  category: BookCategory;
  progress: number;
  lastOpened?: string;
  addedAt: string;
  cover: 'sand' | 'olive' | 'ink' | 'rose' | 'blue';
  coverEyebrow: string;
  coverTitle: string;
  coverSubtitle?: string;
  description?: string;
  chapterCount?: number;
  audioSections?: number;
  readingTime?: string;
  pageCount?: number;
  /** Last original PDF page opened by the reader (1-based). */
  lastPage?: number;
  sourceId?: string;
  sourceName?: string;
  coverImageUrl?: string;
  isImported?: boolean;
  hasSelectableText?: boolean;
  likelyScanned?: boolean;
  textPagesWithContent?: number;
}
