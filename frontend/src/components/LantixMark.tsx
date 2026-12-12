/** The LANTIX mark: five bars (violet, gold, violet, grey, gold). Decorative: the name next to it is the label. */
const BARS = [
  { x: 0, top: 18, fill: '#6c459d' },
  { x: 24, top: 0, fill: '#a48b40' },
  { x: 48, top: 30, fill: '#5f3890' },
  { x: 72, top: 42, fill: '#666571' },
  { x: 96, top: 12, fill: '#a58c41' },
] as const;

export function LantixMark({ className = 'h-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 108 101" aria-hidden="true" className={className} fill="none">
      {BARS.map((b) => (
        <rect key={b.x} x={b.x} y={b.top} width="12" height={101 - b.top} rx="3" fill={b.fill} />
      ))}
    </svg>
  );
}

/** Mark plus the name, in the wide-set light capitals of the LANTIX wordmark. */
export function LantixLogo({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <LantixMark className="h-6 shrink-0" />
      <span className="truncate">
        {/* Phones: the mark and "Projex" only, so the header keeps room for its buttons. */}
        <span className="hidden font-light uppercase tracking-[0.3em] text-slate-700 sm:inline dark:text-slate-200">
          Lantix
        </span>{' '}
        <span className="font-semibold tracking-tight text-sky-700 dark:text-sky-400">Projex</span>
      </span>
    </span>
  );
}
