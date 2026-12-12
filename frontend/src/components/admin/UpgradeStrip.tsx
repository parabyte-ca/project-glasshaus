import { Link } from 'react-router';

import { ProgressBar } from './UpgradeProgress';
import { formatDuration, fractionDone, stepName, useElapsed } from './upgradeSteps';
import { isUpgrading, useUpdates } from './useUpdates';

/**
 * A slim strip under the header, on every page, while an upgrade runs (and once it has finished, until the
 * page is reloaded onto the new version). Shown to owners and admins, who can open Admin > Updates from it.
 */
export function UpgradeStrip({ enabled }: { enabled: boolean }) {
  const status = useUpdates(enabled);
  const s = status.data;
  const upgrade = s?.upgrade;
  const running = isUpgrading(s);
  const elapsed = useElapsed(upgrade, running);
  if (!enabled || !upgrade) return null;

  const ready =
    upgrade.state === 'succeeded' && !!upgrade.to_version && upgrade.to_version !== __APP_VERSION__;
  if (!running && !ready) return null;

  const restarting = running && status.isError;
  const text = ready
    ? `LANTIX Projex ${upgrade.to_version} is ready.`
    : upgrade.state === 'requested'
      ? `Upgrade to ${upgrade.to_version} requested.`
      : restarting
        ? `Restarting on ${upgrade.to_version}…`
        : `Upgrading to ${upgrade.to_version}: ${stepName(upgrade.step)?.toLowerCase() ?? 'starting'}`;

  return (
    <div
      role="status"
      className="border-b border-sky-200 bg-sky-50 px-4 py-1.5 text-xs text-sky-950 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-100"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">{text}</span>
        {running && elapsed !== null && upgrade.state === 'running' && (
          <span className="tabular-nums">{formatDuration(elapsed)}</span>
        )}
        {ready ? (
          <button type="button" className="underline" onClick={() => window.location.reload()}>
            Reload to use it
          </button>
        ) : (
          <Link to="/admin?tab=updates" className="underline">
            Details
          </Link>
        )}
      </div>
      {running && (
        <div className="mt-1">
          <ProgressBar
            slim
            label="Upgrade progress"
            fraction={fractionDone(upgrade, elapsed, s?.estimate_seconds ?? null)}
          />
        </div>
      )}
    </div>
  );
}
