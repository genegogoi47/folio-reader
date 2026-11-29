import { Compass, Headphones, Library, UserRound } from 'lucide-react';
import type { View } from './Sidebar';

const items = [
  { id: 'library' as const, label: 'Library', icon: Library },
  { id: 'listen' as const, label: 'Listen', icon: Headphones },
  { id: 'discover' as const, label: 'Discover', icon: Compass },
  { id: 'profile' as const, label: 'Profile', icon: UserRound },
];

export function MobileNav({ active, onNavigate }: { active: View; onNavigate: (view: View) => void }) {
  return (
    <nav className="mobile-nav" aria-label="Main navigation">
      {items.map(({ id, label, icon: Icon }) => (
        <button key={id} onClick={() => onNavigate(id)} className={`mobile-nav__item ${active === id ? 'is-active' : ''}`}>
          <Icon size={20} strokeWidth={1.8} />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
