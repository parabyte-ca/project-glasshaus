// Apply the saved colour mode and palette before first paint to avoid a flash (an external file keeps the CSP free of inline scripts).
// Keep the keys and palette ids in step with src/lib/theme.ts.
try {
  const mode = localStorage.getItem('glasshaus.theme');
  const dark =
    mode === 'dark' || (mode !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  const palette = localStorage.getItem('glasshaus.palette');
  if (palette && ['ocean', 'forest', 'rose', 'gold', 'slate', 'graphite'].includes(palette)) {
    document.documentElement.dataset.palette = palette;
  }
} catch {
  /* storage unavailable */
}
