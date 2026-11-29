import { AudioLines, Compass, Headphones, UserRound } from 'lucide-react';
import type { View } from '../../components/layout/Sidebar';

const content: Record<Exclude<View, 'library'>, { icon: typeof Headphones; eyebrow: string; title: string; body: string; note: string }> = {
  listen: { icon: Headphones, eyebrow: 'YOUR LISTENING SPACE', title: 'Let the words\nfind their voice.', body: 'Your generated audiobook sections will live here, ready whenever you are.', note: 'Audio generation is part of a later milestone.' },
  discover: { icon: Compass, eyebrow: 'A WORLD OF STORIES', title: 'Find your\nnext favourite.', body: 'A thoughtfully curated place to discover books and legally available reading material.', note: 'Book discovery will be added after the core library is ready.' },
  profile: { icon: UserRound, eyebrow: 'YOUR FOLIO', title: 'Your reading,\nyour rhythm.', body: 'Reading preferences, appearance, storage and privacy controls will live here.', note: 'Preferences are being prepared.' },
};

export function PlaceholderPage({ view }: { view: Exclude<View, 'library'> }) {
  const item = content[view];
  const Icon = item.icon;
  return (
    <div className="placeholder-page">
      <div className="placeholder-art"><div className="placeholder-art__ring"/><span><Icon size={36} strokeWidth={1.2}/></span><AudioLines className="placeholder-art__spark" size={22}/></div>
      <p className="eyebrow">{item.eyebrow}</p>
      <h1>{item.title.split('\n').map((line) => <span key={line}>{line}</span>)}</h1>
      <p className="placeholder-copy">{item.body}</p>
      <div className="coming-note">{item.note}</div>
    </div>
  );
}
