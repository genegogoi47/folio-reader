export type BookFormat = 'PDF' | 'EPUB' | 'TXT';
export type BookCategory = 'Business' | 'Personal growth' | 'Fiction' | 'Science';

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
}
