import { useEffect, useState } from 'react';

import {
  PALETTES,
  THEME_EVENT,
  getMode,
  getPalette,
  setMode,
  setPalette,
  type PaletteId,
  type ThemeMode,
} from '../lib/theme';

const MODES: { id: ThemeMode; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'System' },
];

const choice =
  'flex cursor-pointer items-center gap-2 rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 has-[:checked]:border-sky-700 has-[:checked]:ring-1 has-[:checked]:ring-sky-700 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-sky-600 dark:border-slate-600 dark:hover:bg-slate-800 dark:has-[:checked]:border-sky-400 dark:has-[:checked]:ring-sky-400';

/** Colour mode (light, dark or follow the system) and colour palette. Saved in this browser. */
export function AppearanceSettings() {
  const [mode, setModeState] = useState<ThemeMode>(getMode);
  const [palette, setPaletteState] = useState<PaletteId>(getPalette);
  useEffect(() => {
    const sync = () => {
      setModeState(getMode());
      setPaletteState(getPalette());
    };
    window.addEventListener(THEME_EVENT, sync);
    return () => window.removeEventListener(THEME_EVENT, sync);
  }, []);

  return (
    <section aria-labelledby="appearance-h" className="flex flex-col gap-3">
      <h2 id="appearance-h" className="text-lg font-semibold">
        Appearance
      </h2>
      <p className="text-sm text-slate-600 dark:text-slate-400">
        Saved in this browser. System follows your device&apos;s light or dark setting.
      </p>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Mode</legend>
        <div className="flex flex-wrap gap-2">
          {MODES.map((m) => (
            <label key={m.id} className={choice}>
              <input
                type="radio"
                name="theme-mode"
                className="sr-only"
                checked={mode === m.id}
                onChange={() => setMode(m.id)}
              />
              {m.label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Colours</legend>
        <div className="flex flex-wrap gap-2">
          {PALETTES.map((p) => (
            <label key={p.id} className={choice}>
              <input
                type="radio"
                name="theme-palette"
                className="sr-only"
                checked={palette === p.id}
                onChange={() => setPalette(p.id)}
              />
              <span
                aria-hidden="true"
                className="size-3.5 rounded-full"
                style={{ backgroundColor: p.swatch }}
              />
              {p.label}
            </label>
          ))}
        </div>
      </fieldset>
    </section>
  );
}
