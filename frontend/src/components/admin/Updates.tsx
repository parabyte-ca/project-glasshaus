import { useMutation, useQueryClient } from '@tanstack/react-query';

import { api, unwrap } from '../../api/client';
import { useAuth } from '../../auth/useAuth';
import { useConfirm } from '../../lib/confirm';
import { toast } from '../../lib/toast';
import { Markdown } from '../Markdown';
import { Button, ErrorText, GhostButton } from '../ui';
import { Copyable, Section } from './common';
import { dateTime } from './format';
import { ProgressBar, UpgradeSteps } from './UpgradeProgress';
import { fractionDone, formatDuration, stepName, useElapsed } from './upgradeSteps';
import { isUpgrading, UPDATES_KEY, useUpdates } from './useUpdates';

const AGENT = 'sudo ./scripts/upgrade-agent.sh --install';

/** This version, the latest release, and upgrades run by the helper on the server. */
export function Updates() {
  const { user } = useAuth();
  const owner = user.org_role === 'owner';
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const status = useUpdates();
  const check = useMutation({
    mutationFn: () => unwrap(api.POST('/api/v1/admin/updates/check')),
    onSuccess: (data) => {
      queryClient.setQueryData(UPDATES_KEY, data);
      toast(
        data.update_available
          ? `LANTIX Projex ${data.latest?.version} is available.`
          : 'LANTIX Projex is up to date.',
      );
    },
  });
  const upgrade = useMutation({
    mutationFn: (version: string) => unwrap(api.POST('/api/v1/admin/updates/upgrade', { body: { version } })),
    onSuccess: (data) => {
      queryClient.setQueryData(UPDATES_KEY, data);
      toast('Upgrade requested. The server starts it at its next check.');
    },
  });
  const s = status.data;
  const running = isUpgrading(s);
  const restarting = running && status.isError;
  const elapsed = useElapsed(s?.upgrade, running);
  const estimate = s?.estimate_seconds ?? null;

  return (
    <Section
      title="Updates"
      intro={
        <>
          LANTIX Projex checks once a day for a new release and tells owners and admins. Owners can upgrade
          from here: a helper on the server backs up the database, tries the new release on a copy first, then
          upgrades, and goes back to this version if anything fails.
        </>
      }
    >
      {!restarting && <ErrorText error={status.error ?? check.error ?? upgrade.error} />}
      {s && (
        <>
          <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
            <VersionCard
              title="This server"
              version={s.current}
              badge={
                s.update_available ? (
                  <Badge tone="amber">Update available</Badge>
                ) : s.latest ? (
                  <Badge tone="green">Up to date</Badge>
                ) : null
              }
              detail={`Running version ${s.current}`}
            />
            <VersionCard
              title="Latest release"
              version={s.latest?.version ?? '–'}
              badge={s.latest ? null : <Badge tone="slate">Not checked yet</Badge>}
              detail={
                s.latest?.published_at
                  ? `Published ${dateTime(s.latest.published_at)}`
                  : 'Press Check now to look for one.'
              }
            />
          </div>
          <div className="flex max-w-3xl flex-wrap items-center gap-3 text-sm">
            <GhostButton
              onClick={() => check.mutate()}
              disabled={check.isPending}
              aria-busy={check.isPending}
            >
              {check.isPending ? 'Checking…' : 'Check now'}
            </GhostButton>
            <p className="text-slate-600 dark:text-slate-400">
              Last checked: {s.checked_at ? dateTime(s.checked_at) : 'never'}
              {s.check_error && (
                <span className="text-amber-800 dark:text-amber-300"> (failed: {s.check_error})</span>
              )}
            </p>
          </div>

          {running && s.upgrade && (
            <section
              aria-labelledby="upgrade-progress"
              className="flex max-w-3xl flex-col gap-3 rounded-lg border border-sky-300 p-4 dark:border-sky-800"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 id="upgrade-progress" className="font-semibold">
                  Upgrading {s.upgrade.from_version ?? s.current} → {s.upgrade.to_version}
                </h3>
                {elapsed !== null && s.upgrade.state === 'running' && (
                  <p className="text-sm tabular-nums text-slate-600 dark:text-slate-400">
                    {formatDuration(elapsed)} elapsed
                    {estimate ? `, usually about ${formatDuration(estimate)}` : ''}
                  </p>
                )}
              </div>
              <ProgressBar
                fraction={fractionDone(s.upgrade, elapsed, estimate)}
                label="Upgrade progress"
                tone={s.upgrade.step === 'rollback' ? 'red' : 'sky'}
              />
              <div role="status">
                <p className="text-sm font-medium">
                  {s.upgrade.state === 'requested'
                    ? 'Requested. The server starts it at its next check.'
                    : restarting
                      ? 'LANTIX Projex is restarting with the new version…'
                      : s.upgrade.step === 'rollback'
                        ? 'The upgrade failed, so LANTIX Projex is going back to the previous version.'
                        : `${stepName(s.upgrade.step) ?? 'Starting'}. You can leave this page.`}
                </p>
              </div>
              <UpgradeSteps upgrade={s.upgrade} />
              {s.upgrade.state === 'requested' && !s.helper.connected && (
                <p className="text-sm">
                  The upgrade helper hasn’t checked in lately, so nothing will start until it runs again. On
                  the server, check that its schedule is installed (
                  <code>sudo ./scripts/upgrade-agent.sh --print</code>
                  shows the command), or run <code>sudo ./scripts/upgrade-agent.sh</code> once by hand.
                </p>
              )}
            </section>
          )}
          {s.upgrade?.state === 'succeeded' && (
            <section
              aria-label="Last upgrade"
              className="flex max-w-3xl flex-col gap-3 rounded-lg border border-green-600/50 bg-green-50 p-4 dark:bg-green-950/30"
            >
              <p role="status" className="font-semibold text-green-800 dark:text-green-400">
                <span aria-hidden="true">✓</span> {s.upgrade.message ?? 'Upgraded.'}
              </p>
              <p className="text-sm text-slate-700 dark:text-slate-300">
                {s.upgrade.from_version} → {s.upgrade.to_version}
                {elapsed !== null && `, took ${formatDuration(elapsed)}`}
                {s.upgrade.mode === 'build' && (
                  <>
                    {' '}
                    <Badge tone="amber">Built on this server</Badge>
                  </>
                )}
              </p>
              <UpgradeSteps upgrade={s.upgrade} />
              {s.upgrade.to_version && s.upgrade.to_version !== __APP_VERSION__ && (
                <div>
                  <Button onClick={() => window.location.reload()}>Reload to use it</Button>
                </div>
              )}
            </section>
          )}
          {s.upgrade?.state === 'failed' && (
            <section
              aria-label="Last upgrade"
              className="flex max-w-3xl flex-col gap-3 rounded-lg border border-red-600/50 bg-red-50 p-4 dark:bg-red-950/30"
            >
              <p role="alert" className="font-semibold text-red-800 dark:text-red-300">
                <span aria-hidden="true">✕</span> {s.upgrade.message ?? 'The upgrade stopped.'}
              </p>
              <p className="text-sm text-slate-700 dark:text-slate-300">
                {s.upgrade.step && s.upgrade.step !== 'rollback'
                  ? `It stopped during “${stepName(s.upgrade.step)}”. `
                  : ''}
                {s.upgrade.step === 'upgrade' || s.upgrade.step === 'health' || s.upgrade.step === 'rollback'
                  ? 'LANTIX Projex went back to the previous version and your data was restored from the backup. '
                  : 'Nothing was changed. '}
                The log below says why.
              </p>
              <UpgradeSteps upgrade={s.upgrade} />
            </section>
          )}

          {s.update_available && s.latest && (
            <section
              aria-labelledby="release-notes"
              className="flex max-w-3xl flex-col gap-2 rounded-lg border border-slate-200 p-4 dark:border-slate-800"
            >
              <h3 id="release-notes" className="font-semibold">
                What's new in {s.latest.version}
              </h3>
              <Markdown text={s.latest.notes || 'No release notes.'} />
              <a
                href={s.latest.url}
                target="_blank"
                rel="noreferrer"
                className="text-sm text-sky-700 underline dark:text-sky-400"
              >
                Release page
              </a>
              {owner ? (
                s.helper.connected ? (
                  <div>
                    <Button
                      disabled={!s.can_upgrade || upgrade.isPending}
                      onClick={async () =>
                        (await confirm({
                          title: `Upgrade to ${s.latest!.version}?`,
                          body: 'LANTIX Projex backs up the database, checks the new release on a copy, then upgrades. People may see “unavailable” for a minute while it restarts. If anything fails, it goes back to this version.',
                          confirmLabel: 'Upgrade',
                        })) && upgrade.mutate(s.latest!.version)
                      }
                    >
                      Upgrade to {s.latest.version}
                    </Button>
                  </div>
                ) : (
                  <div className="text-sm">
                    <p>
                      To upgrade from here, set up the upgrade helper on the server once (it runs every 15
                      minutes and only acts when you press Upgrade). In the LANTIX Projex folder on the
                      server, run:
                    </p>
                    <p className="mt-1">
                      <Copyable value={AGENT} />
                    </p>
                    <p className="mt-1 text-slate-600 dark:text-slate-400">
                      {s.helper.configured
                        ? s.helper.last_seen
                          ? `The helper last checked in ${dateTime(s.helper.last_seen)}; it should run every ${s.helper.every_minutes} minute(s).`
                          : 'The helper hasn’t checked in yet.'
                        : 'This server has no upgrade folder yet; the command creates it.'}{' '}
                      Or upgrade from a terminal with <code>sudo ./update.sh</code>.
                    </p>
                  </div>
                )
              ) : (
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  An owner can upgrade from this page.
                </p>
              )}
            </section>
          )}

          {s.history.length > 0 && (
            <details className="max-w-3xl text-sm">
              <summary className="cursor-pointer font-medium">Upgrade history ({s.history.length})</summary>
              <ul className="mt-2 divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {s.history.map((h, i) => (
                  <li key={`${h.at}-${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                    <Badge tone={h.state === 'succeeded' ? 'green' : 'red'}>
                      {h.state === 'succeeded' ? 'Succeeded' : 'Failed'}
                    </Badge>
                    {h.mode === 'build' && <Badge tone="amber">Built on this server</Badge>}
                    <span className="font-medium">
                      {h.from_version} → {h.to_version}
                    </span>
                    <span className="text-slate-600 dark:text-slate-400">
                      {h.at ? dateTime(h.at) : ''}
                      {h.seconds ? `, ${formatDuration(h.seconds)}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {owner && s.log && (
            <details className="max-w-3xl text-sm" open={running}>
              <summary className="cursor-pointer font-medium">Upgrade log</summary>
              <pre className="mt-2 max-h-80 overflow-auto rounded bg-slate-100 p-2 text-xs whitespace-pre-wrap dark:bg-slate-900">
                {s.log}
              </pre>
            </details>
          )}
        </>
      )}
    </Section>
  );
}

const TONES = {
  green: 'bg-green-100 text-green-900 dark:bg-green-950 dark:text-green-300',
  amber: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300',
  red: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-300',
  slate: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

function Badge({ tone, children }: { tone: keyof typeof TONES; children: React.ReactNode }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>{children}</span>;
}

function VersionCard({
  title,
  version,
  badge,
  detail,
}: {
  title: string;
  version: string;
  badge: React.ReactNode;
  detail: string;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-slate-200 p-4 dark:border-slate-800">
      <p className="text-xs font-semibold tracking-wide text-slate-600 uppercase dark:text-slate-400">
        {title}
      </p>
      <p className="flex flex-wrap items-center gap-2">
        <span className="text-2xl font-semibold tabular-nums">{version}</span>
        {badge}
      </p>
      <p className="text-sm text-slate-600 dark:text-slate-400">{detail}</p>
    </div>
  );
}
