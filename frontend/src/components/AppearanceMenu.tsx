import { useEffect, useId, useRef, useState } from 'react';

import { AppearanceControls } from './AppearanceControls';

/**
 * The header's Appearance button: opens a small panel with the mode and colour choices. In the phone
 * drawer (`inline`) the panel opens in the flow instead of floating over the page.
 */
export function AppearanceMenu({ inline = false }: { inline?: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open || inline) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    const onPointer = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open, inline]);

  return (
    <div ref={root} className={inline ? 'flex flex-col gap-3' : 'relative'}>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        className="rounded-md border border-slate-300 px-2 py-1.5 text-left text-sm hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 sm:px-3 dark:border-slate-600 dark:hover:bg-slate-800"
      >
        {/* Phones: a symbol, so the header keeps room for the name. */}
        <span aria-hidden="true" className={inline ? 'hidden' : 'sm:hidden'}>
          ◐
        </span>
        <span className={inline ? '' : 'sr-only sm:not-sr-only'}>Appearance</span>
      </button>
      {open && (
        <div
          id={panelId}
          role="group"
          aria-label="Appearance"
          className={
            inline
              ? 'flex flex-col gap-3'
              : 'absolute right-0 top-full z-50 mt-2 flex w-72 flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-lg dark:border-slate-700 dark:bg-slate-900'
          }
        >
          <AppearanceControls />
        </div>
      )}
    </div>
  );
}
