import { AppearanceControls } from './AppearanceControls';

/** Colour mode (light, dark or follow the system) and colour palette. Saved in this browser. */
export function AppearanceSettings() {
  return (
    <section aria-labelledby="appearance-h" className="flex flex-col gap-3">
      <h2 id="appearance-h" className="text-lg font-semibold">
        Appearance
      </h2>
      <p className="text-sm text-slate-600 dark:text-slate-400">
        Saved in this browser. System follows your device&apos;s light or dark setting.
      </p>
      <AppearanceControls />
    </section>
  );
}
