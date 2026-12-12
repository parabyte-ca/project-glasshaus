import { useEffect, useState } from 'react';

import type { components } from '../../api/schema';

export type Upgrade = components['schemas']['UpgradeState'];

/** The phases update.sh reports, in order. */
export const STEPS = [
  ['download', 'Download and verify', 'Fetches the release and checks its signature.'],
  ['backup', 'Back up', 'Saves an encrypted copy of the database.'],
  ['test', 'Try on a copy', 'Starts the new release on a copy of your data first.'],
  ['upgrade', 'Upgrade', 'Applies migrations and restarts the services.'],
  ['health', 'Health check', 'Waits for every service to report healthy.'],
] as const;

export type StepId = (typeof STEPS)[number][0];
export const ORDER: string[] = STEPS.map(([id]) => id);

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

/** Seconds since the upgrade began, ticking once a second while it is under way. */
export function useElapsed(upgrade: Upgrade | null | undefined, active: boolean): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [active]);
  const from = upgrade?.started_at ?? upgrade?.requested_at;
  if (!from) return null;
  const end = active ? now : upgrade?.finished_at ? Date.parse(upgrade.finished_at) : now;
  return Math.max(0, (end - Date.parse(from)) / 1000);
}

/** How far along, 0 to 1: by phase when the helper reports one, else by time against the estimate. */
export function fractionDone(
  upgrade: Upgrade,
  elapsed: number | null,
  estimate: number | null,
): number | null {
  if (upgrade.state === 'requested') return 0;
  const at = upgrade.step ? ORDER.indexOf(upgrade.step) : -1;
  if (at >= 0) return (at + 0.5) / ORDER.length;
  if (estimate && elapsed !== null) return Math.min(elapsed / estimate, 0.95);
  return null;
}

/** One line for the phase in progress: what it is and what it does. */
export function stepName(step: string | null | undefined): string | null {
  if (step === 'rollback') return 'Going back to the previous version';
  return STEPS.find(([id]) => id === step)?.[1] ?? null;
}
