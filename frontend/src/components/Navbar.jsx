import { NavLink, Link } from 'react-router-dom';

const LINKS = [
  { to: '/chat', label: 'Tutor' },
  { to: '/quiz', label: 'Quiz' },
  { to: '/study-plan', label: 'Study plan' },
  { to: '/dashboard', label: 'Progress' },
];

const Navbar = () => (
  <header className="sticky top-0 z-40 h-[52px] border-b border-line bg-bg/95 backdrop-blur-sm">
    <div className="flex h-full items-center gap-8 px-5">
      <Link to="/chat" className="flex items-center gap-2.5 text-ink no-underline" aria-label="Study Twin home">
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent font-serif text-[15px] font-semibold text-accent-ink">S</span>
        <span className="font-serif text-[17px] font-semibold tracking-[-0.01em]">Study Twin</span>
      </Link>
      <nav className="flex h-full items-stretch gap-1" aria-label="Main">
        {LINKS.map((l) => (
          <NavLink key={l.to} to={l.to}
            className={({ isActive }) => `relative flex items-center px-3 text-sm no-underline transition-colors ${isActive ? 'text-ink font-medium after:absolute after:inset-x-3 after:bottom-0 after:h-[2px] after:rounded-full after:bg-accent' : 'text-muted hover:text-ink'}`}>
            {l.label}
          </NavLink>
        ))}
      </nav>
      <p className="ml-auto hidden text-[13px] text-faint sm:block">Runs on this computer · works offline</p>
    </div>
  </header>
);

export default Navbar;
