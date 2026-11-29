import { AudioLines, BookOpen, Compass, Headphones, Library, Settings2, UserRound } from 'lucide-react';

export type View = 'library' | 'listen' | 'discover' | 'profile';

const navItems: { id: View; label: string; icon: typeof Library }[] = [
  { id: 'library', label: 'Library', icon: Library },
  { id: 'listen', label: 'Listen', icon: Headphones },
  { id: 'discover', label: 'Discover', icon: Compass },
  { id: 'profile', label: 'Profile', icon: UserRound },
];

type Props = { active: View; onNavigate: (view: View) => void };

export function Sidebar({ active, onNavigate }: Props) {
  return (
    <aside className="sidebar">
      <button className="brand-lockup" onClick={() => onNavigate('library')} aria-label="Folio home">
        <span className="brand-mark"><BookOpen size={20} strokeWidth={1.7} /></span>
        <span className="brand-word">folio<span className="brand-period">.</span><small>READ · LISTEN · KEEP</small></span>
      </button>
      <div className="sidebar-section-label">YOUR SPACE</div>
      <nav className="sidebar-nav" aria-label="Main navigation">
        {navItems.map(({ id, label, icon: Icon }) => (
          <button key={id} className={`nav-item ${active === id ? 'is-active' : ''}`} onClick={() => onNavigate(id)}>
            <Icon size={19} strokeWidth={1.7} />
            <span>{label}</span>
            {id === 'listen' && <span className="nav-count">03</span>}
          </button>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-note">
          <span className="sidebar-note__icon"><AudioLines size={17} /></span>
          <div><strong>A little time for you.</strong><span>Your library, at your pace.</span></div>
        </div>
        <button className="nav-item nav-item--quiet" onClick={() => onNavigate('profile')}><Settings2 size={18} /><span>Preferences</span></button>
        <div className="sidebar-footer">A quieter kind of screen time.</div>
      </div>
    </aside>
  );
}
