import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';

import { api, getVersion, unwrap } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { useOnline } from '../lib/offline';
import { useLiveUpdates } from '../lib/realtime';
import { SHORTCUTS, useShortcuts } from '../lib/shortcuts';
import { BottomNav } from './BottomNav';
import { UpgradeStrip } from './admin/UpgradeStrip';
import { NotificationsBell } from './NotificationsBell';
import { OnboardingChecklist } from './onboarding/OnboardingChecklist';
import { useStartTour } from './onboarding/useStartTour';
import { LantixLogo } from './LantixMark';
import { ThemeToggle } from './ThemeToggle';
import { TimerIndicator } from './TimeTracking';
import { GhostButton } from './ui';

const CommandPalette = lazy(() => import('./CommandPalette').then((m) => ({ default: m.CommandPalette })));
const ShortcutHelp = lazy(() => import('./CommandPalette').then((m) => ({ default: m.ShortcutHelp })));

const SECTIONS = [
  ['/', 'Home'],
  ['/my', 'My tasks'],
  ['/dashboards', 'Dashboards'],
  ['/reports', 'Reports'],
  ['/time', 'Time'],
  ['/workload', 'Workload'],
  ['/portfolios', 'Portfolios'],
  ['/goals', 'Goals'],
] as const;

export function Layout() {
  const { user, logout, offline: serverUnreachable } = useAuth();
  const offline = !useOnline() || !!serverUnreachable;
  useLiveUpdates();
  const version = useQuery({ queryKey: ['version'], queryFn: getVersion, staleTime: Infinity });
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => unwrap(api.GET('/api/v1/projects')) });
  const [overlay, setOverlay] = useState<'palette' | 'help' | null>(null);
  const openPalette = useCallback(() => setOverlay('palette'), []);
  const openHelp = useCallback(() => setOverlay('help'), []);
  const closeOverlay = useCallback(() => setOverlay(null), []);
  useShortcuts({ palette: openPalette, help: openHelp });
  const startTour = useStartTour();
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  // Phones: the navigation is a menu behind a button instead of a list above every page.
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const [menuPath, setMenuPath] = useState(pathname);
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setMenuOpen(false);
  }
  useFocusOnNavigation(pathname);
  const closeMenu = useRef<HTMLButtonElement>(null);
  // Phones: Escape closes the drawer, and focus moves into it when it opens.
  useEffect(() => {
    if (!menuOpen) return;
    closeMenu.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  return (
    <div className="flex min-h-screen flex-col max-md:pb-[calc(3.75rem+env(safe-area-inset-bottom))]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:rounded focus:bg-sky-700 focus:px-3 focus:py-2 focus:text-white"
      >
        Skip to content
      </a>
      <header className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 sm:gap-4 sm:px-4 sm:py-3 dark:border-slate-800">
        <div className="flex min-w-0 items-center gap-2">
          <Link to="/" aria-label="LANTIX Projex home" className="min-w-0 text-lg">
            <LantixLogo />
          </Link>
        </div>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <GhostButton
            onClick={openPalette}
            aria-keyshortcuts={mac ? 'Meta+K' : 'Control+K'}
            className="px-2 sm:px-3"
          >
            Search <kbd className="ml-1 hidden font-mono text-xs sm:inline">{mac ? '⌘K' : 'Ctrl K'}</kbd>
          </GhostButton>
          <Link
            to="/account"
            className="hidden text-sm text-slate-600 hover:underline sm:inline dark:text-slate-400"
            aria-label={`Account settings for ${user.name}`}
          >
            {user.name}
          </Link>
          <TimerIndicator />
          <NotificationsBell />
          <span className="hidden sm:inline">
            <ThemeToggle />
          </span>
          <GhostButton onClick={logout} className="hidden sm:inline-block">
            Sign out
          </GhostButton>
        </div>
      </header>
      <UpgradeStrip enabled={user.org_role === 'owner' || user.org_role === 'admin'} />
      <div className="flex flex-1 flex-col md:flex-row">
        {menuOpen && (
          <div
            className="fixed inset-0 z-40 bg-slate-900/40 md:hidden"
            aria-hidden="true"
            onClick={() => setMenuOpen(false)}
          />
        )}
        <nav
          id="main-nav"
          aria-label="Main"
          // Phones: a drawer from the left, opened by "More" in the tab bar. Wider screens: a fixed column.
          className={`fixed top-0 left-0 z-50 h-dvh w-72 max-w-[85vw] overflow-y-auto border-r border-slate-200 bg-white p-4 transition-[transform,visibility] duration-200 motion-reduce:transition-none md:static md:z-auto md:block md:h-auto md:w-60 md:max-w-none md:overflow-visible md:bg-transparent dark:border-slate-800 dark:bg-slate-950 md:dark:bg-transparent ${menuOpen ? '' : 'max-md:invisible max-md:-translate-x-full'}`}
          style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}
        >
          <div className="mb-3 flex items-center justify-between md:hidden">
            <span className="text-sm font-semibold">Menu</span>
            <GhostButton ref={closeMenu} onClick={() => setMenuOpen(false)} aria-label="Close menu">
              Close
            </GhostButton>
          </div>
          <ul className="mb-4 flex flex-col gap-1">
            {[
              ...SECTIONS.slice(0, 2),
              // Managers (people with reports in the directory) get My team.
              ...((user.direct_reports ?? 0) > 0 ? ([['/team', 'My team']] as const) : []),
              ...SECTIONS.slice(2),
              ...(user.org_role === 'owner' || user.org_role === 'admin'
                ? ([['/admin', 'Admin']] as const)
                : []),
            ].map(([to, label]) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={to === '/'}
                  className={({ isActive }) =>
                    `flex min-h-11 items-center rounded border-l-2 px-2 py-1 text-sm hover:bg-slate-100 md:block md:min-h-0 dark:hover:bg-slate-800 ${isActive ? 'border-accent-500 bg-slate-100 font-semibold dark:bg-slate-800' : 'border-transparent'}`
                  }
                >
                  {label}
                </NavLink>
              </li>
            ))}
          </ul>
          <h2 className="mb-2 text-xs font-bold tracking-wide text-accent-700 uppercase dark:text-accent-400">
            Projects
          </h2>
          <ul className="flex flex-col gap-1">
            {projects.data?.map((p) => (
              <li key={p.id}>
                <NavLink
                  to={`/projects/${p.key}`}
                  className={({ isActive }) =>
                    `flex min-h-11 items-center rounded border-l-2 px-2 py-1 text-sm hover:bg-slate-100 md:block md:min-h-0 dark:hover:bg-slate-800 ${isActive ? 'border-accent-500 bg-slate-100 font-semibold dark:bg-slate-800' : 'border-transparent'}`
                  }
                >
                  <span className="mr-2 font-mono text-xs text-slate-600 dark:text-slate-400">{p.key}</span>
                  {p.name}
                </NavLink>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-col gap-2 border-t border-slate-200 pt-4 sm:hidden dark:border-slate-800">
            <Link
              to="/account"
              className="rounded px-2 py-1 text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Account ({user.name})
            </Link>
            <div className="flex items-center justify-between gap-2">
              <ThemeToggle labelled />
              <GhostButton onClick={logout}>Sign out</GhostButton>
            </div>
          </div>
        </nav>
        <main id="main" className="min-w-0 flex-1 p-4 md:p-6">
          {offline && pathname !== '/my' && (
            <p role="status" className="mb-4 rounded-lg border border-amber-400 p-3 text-sm">
              <strong>You’re offline.</strong> This page needs a connection;{' '}
              <Link to="/my" className="underline">
                My tasks
              </Link>{' '}
              works offline.
            </p>
          )}
          <Outlet />
        </main>
      </div>
      <BottomNav menuOpen={menuOpen} onMore={() => setMenuOpen((o) => !o)} />
      <Suspense fallback={null}>
        {overlay === 'palette' && <CommandPalette onClose={closeOverlay} onHelp={openHelp} />}
        {overlay === 'help' && <ShortcutHelp onClose={closeOverlay} shortcuts={SHORTCUTS} />}
      </Suspense>
      <OnboardingChecklist />
      <footer className="flex flex-wrap gap-3 px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
        <button type="button" onClick={openHelp} className="min-h-6 rounded underline">
          Keyboard shortcuts (?)
        </button>
        {startTour && (
          <button type="button" onClick={startTour} className="min-h-6 rounded underline">
            Product tour
          </button>
        )}
        <Link to="/about" className="min-h-6 rounded underline">
          About, privacy and source code
        </Link>
        {version.isSuccess && (
          <span data-testid="version">
            v{version.data.version} ({version.data.build})
          </span>
        )}
        <span aria-live="polite">{version.isError && 'LANTIX Projex is unavailable right now.'}</span>
      </footer>
    </div>
  );
}

/**
 * After moving to another page, put focus on its heading (as a full page load would put it at the
 * top), so keyboard and screen reader users start from the new page instead of the old link.
 * Pages that load lazily get their heading a moment later; give up if the person has moved on.
 */
function useFocusOnNavigation(pathname: string) {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const main = document.getElementById('main');
    if (!main) return;
    const startedOn = document.activeElement;
    const tryFocus = () => {
      const moved = document.activeElement !== startedOn && document.activeElement !== document.body;
      if (moved && !main.contains(document.activeElement)) return true; // the person went elsewhere
      if (main.querySelector('[role="dialog"]')) return true; // a dialog (task drawer) owns focus
      const heading = main.querySelector<HTMLElement>('h1');
      if (!heading) return false;
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      return true;
    };
    if (tryFocus()) return;
    const observer = new MutationObserver(() => tryFocus() && observer.disconnect());
    observer.observe(main, { childList: true, subtree: true });
    const stop = setTimeout(() => observer.disconnect(), 3000);
    return () => {
      observer.disconnect();
      clearTimeout(stop);
    };
  }, [pathname]);
}
