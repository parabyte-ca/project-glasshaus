const MODE_KEY = 'glasshaus.theme';
const PALETTE_KEY = 'glasshaus.palette';
export const THEME_EVENT = 'glasshaus:theme';

export type ThemeMode = 'light' | 'dark' | 'system';

/** Colour palettes. "default" is the house style; the others are defined in index.css. Keep in step with public/theme-init.js. */
export const PALETTES = [
  { id: 'default', label: 'LANTIX', swatch: '#5f3a94' },
  { id: 'ocean', label: 'Ocean', swatch: '#1a6cae' },
  { id: 'forest', label: 'Forest', swatch: '#047857' },
  { id: 'rose', label: 'Rose', swatch: '#be123c' },
  { id: 'gold', label: 'Gold', swatch: '#a8883a' },
  { id: 'slate', label: 'Slate', swatch: '#666571' },
  { id: 'graphite', label: 'Graphite', swatch: '#404040' },
] as const;
export type PaletteId = (typeof PALETTES)[number]['id'];

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: the choice still applies for this session */
  }
}

export function getMode(): ThemeMode {
  const saved = read(MODE_KEY);
  return saved === 'light' || saved === 'dark' ? saved : 'system';
}

export function getPalette(): PaletteId {
  const saved = read(PALETTE_KEY);
  return PALETTES.some((p) => p.id === saved) ? (saved as PaletteId) : 'default';
}

/** Put the saved mode and palette on <html>. "System" follows the operating system. */
export function applyTheme() {
  const mode = getMode();
  const dark =
    mode === 'dark' || (mode === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  const root = document.documentElement;
  root.classList.toggle('dark', dark);
  const palette = getPalette();
  if (palette === 'default') delete root.dataset.palette;
  else root.dataset.palette = palette;
  window.dispatchEvent(new Event(THEME_EVENT));
}

export function setMode(mode: ThemeMode) {
  write(MODE_KEY, mode === 'system' ? null : mode);
  applyTheme();
}

export function setPalette(palette: PaletteId) {
  write(PALETTE_KEY, palette === 'default' ? null : palette);
  applyTheme();
}

/** Switch light/dark everywhere (the header button and the command palette share this). */
export function toggleTheme() {
  setMode(document.documentElement.classList.contains('dark') ? 'light' : 'dark');
}

/** While the mode is "System", follow the operating system when it changes. Returns the cleanup. */
export function watchSystemTheme() {
  const query = window.matchMedia?.('(prefers-color-scheme: dark)');
  if (!query) return () => undefined;
  const onChange = () => {
    if (getMode() === 'system') applyTheme();
  };
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
