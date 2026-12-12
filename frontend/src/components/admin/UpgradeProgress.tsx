import { ORDER, STEPS, type StepId, type Upgrade } from './upgradeSteps';

export function ProgressBar({
  fraction,
  label,
  tone = 'sky',
  slim = false,
}: {
  fraction: number | null;
  label: string;
  tone?: 'sky' | 'red' | 'green';
  slim?: boolean;
}) {
  const colour = { sky: 'bg-sky-600', red: 'bg-red-600', green: 'bg-green-600' }[tone];
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={fraction === null ? undefined : Math.round(fraction * 100)}
      className={`w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800 ${slim ? 'h-1' : 'h-2'}`}
    >
      <div
        className={`h-full rounded-full ${colour} transition-[width] duration-700 motion-reduce:transition-none ${fraction === null ? 'w-1/3 motion-safe:animate-pulse' : ''}`}
        style={fraction === null ? undefined : { width: `${Math.max(fraction, 0.03) * 100}%` }}
      />
    </div>
  );
}

type Mark = 'done' | 'active' | 'todo' | 'failed' | 'skipped';

function marks(upgrade: Upgrade): Record<StepId, Mark> {
  const at = upgrade.step ? ORDER.indexOf(upgrade.step) : -1;
  const out = {} as Record<StepId, Mark>;
  ORDER.forEach((id, i) => {
    let m: Mark = 'todo';
    if (upgrade.state === 'succeeded') m = 'done';
    else if (upgrade.state === 'failed') {
      // A failure in "rollback" means the phase before it went wrong; we don't know which, so mark none failed.
      if (upgrade.step === 'rollback') m = 'done';
      else if (at >= 0) m = i < at ? 'done' : i === at ? 'failed' : 'todo';
    } else if (at >= 0) m = i < at ? 'done' : i === at ? 'active' : 'todo';
    out[id as StepId] = m;
  });
  return out;
}

const ICON: Record<Mark, string> = { done: '✓', active: '●', todo: '○', failed: '✕', skipped: '–' };
const CLASS: Record<Mark, string> = {
  done: 'border-green-600 bg-green-600 text-white',
  active: 'border-sky-600 bg-sky-50 text-sky-800 motion-safe:animate-pulse dark:bg-sky-950 dark:text-sky-300',
  todo: 'border-slate-300 text-slate-500 dark:border-slate-700',
  failed: 'border-red-600 bg-red-600 text-white',
  skipped: 'border-slate-300 text-slate-400',
};
const WORD: Record<Mark, string> = {
  done: 'done',
  active: 'in progress',
  todo: 'waiting',
  failed: 'stopped here',
  skipped: 'skipped',
};

/** The upgrade as a list of phases, each marked done, in progress, waiting or stopped. */
export function UpgradeSteps({ upgrade }: { upgrade: Upgrade }) {
  const state = marks(upgrade);
  const hasSteps = upgrade.step != null || upgrade.state === 'succeeded';
  return (
    <ol aria-label="Upgrade steps" className="flex flex-col gap-2 sm:grid sm:grid-cols-5 sm:gap-3">
      {STEPS.map(([id, label, hint], i) => (
        <li key={id} className="flex items-start gap-2 sm:flex-col sm:gap-1">
          <span
            aria-hidden="true"
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${CLASS[state[id]]}`}
          >
            {state[id] === 'todo' ? i + 1 : ICON[state[id]]}
          </span>
          <span className="text-sm">
            <span className="font-medium">{label}</span>
            {hasSteps && <span className="sr-only">: {WORD[state[id]]}</span>}
            <span className="block text-xs text-slate-600 dark:text-slate-400">{hint}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
