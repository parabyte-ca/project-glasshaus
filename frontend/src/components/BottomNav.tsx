import type { ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router';

/** The sections in the phone tab bar; every other section is under "More". */
const TAB_BAR = [
  ['/', 'Home'],
  ['/my', 'My tasks'],
  ['/time', 'Time'],
  ['/dashboards', 'Dashboards'],
] as const;

const svg = (children: ReactNode) => (
  <svg
    viewBox="0 0 24 24"
    className="h-5 w-5"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

const ICONS: Record<string, ReactNode> = {
  '/': svg(<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" />),
  '/my': svg(
    <>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="m8.5 12 2.5 2.5 4.5-5" />
    </>,
  ),
  '/time': svg(
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4l2.5 2" />
    </>,
  ),
  '/dashboards': svg(
    <>
      <rect x="4" y="4" width="7" height="9" rx="1.5" />
      <rect x="13" y="4" width="7" height="5" rx="1.5" />
      <rect x="13" y="11" width="7" height="9" rx="1.5" />
      <rect x="4" y="15" width="7" height="5" rx="1.5" />
    </>,
  ),
  more: svg(
    <>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </>,
  ),
};

/** Phone tab bar: the four most-used sections, plus "More", which opens the full menu. */
export function BottomNav({ menuOpen, onMore }: { menuOpen: boolean; onMore: () => void }) {
  const { pathname } = useLocation();
  const onTab = TAB_BAR.some(([to]) => (to === '/' ? pathname === '/' : pathname.startsWith(to)));
  const item =
    'flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sky-600';
  const pill = (active: boolean) =>
    `rounded-full px-4 py-1 transition-colors motion-reduce:transition-none ${active ? 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300' : ''}`;
  const colour = (active: boolean) =>
    active ? 'text-sky-800 dark:text-sky-300' : 'text-slate-600 dark:text-slate-400';

  return (
    <nav
      aria-label="Quick links"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur md:hidden dark:border-slate-800 dark:bg-slate-950/95"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <ul className="grid h-[3.75rem] grid-cols-5">
        {TAB_BAR.map(([to, label]) => (
          <li key={to}>
            <NavLink to={to} end={to === '/'} className={({ isActive }) => `${item} ${colour(isActive)}`}>
              {({ isActive }) => (
                <>
                  <span className={pill(isActive)}>{ICONS[to]}</span>
                  {label}
                </>
              )}
            </NavLink>
          </li>
        ))}
        <li>
          <button
            type="button"
            className={`${item} w-full ${colour(!onTab || menuOpen)}`}
            aria-expanded={menuOpen}
            aria-controls="main-nav"
            onClick={onMore}
          >
            <span className={pill(!onTab || menuOpen)}>{ICONS.more}</span>
            More
          </button>
        </li>
      </ul>
    </nav>
  );
}
