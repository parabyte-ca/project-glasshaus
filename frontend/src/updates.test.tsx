import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import App from './App';
import { baseRoutes, mockApi, user, type Route } from './test/mockApi';

function renderAt(path: string) {
  window.history.pushState({}, '', path);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
}

const status = (over: Record<string, unknown> = {}) => ({
  current: '0.26.0',
  latest: {
    version: '0.27.0',
    name: 'v0.27.0',
    notes: '### Added\n- **Health** page',
    url: 'https://github.com/o/r/releases/tag/v0.27.0',
    published_at: '2026-10-11T10:00:00Z',
  },
  update_available: true,
  checked_at: '2026-10-11T11:00:00Z',
  check_error: null,
  helper: { configured: true, connected: true, last_seen: '2026-10-11T11:59:00Z', every_minutes: 15 },
  upgrade: null,
  can_upgrade: true,
  log: null,
  history: [],
  estimate_seconds: null,
  ...over,
});

beforeEach(() => {
  document.cookie = 'gh_csrf=csrf-123; path=/';
});
afterEach(() => vi.restoreAllMocks());

describe('Admin › Updates', () => {
  it('shows the release notes and lets an owner upgrade', async () => {
    const { calls } = mockApi([
      ...baseRoutes,
      { method: 'GET', path: '/api/v1/users/me', body: user } as Route,
      { method: 'GET', path: '/api/v1/admin/updates', body: status() },
      {
        method: 'POST',
        path: '/api/v1/admin/updates/upgrade',
        body: status({ can_upgrade: false, upgrade: { id: 'x', state: 'requested', to_version: '0.27.0' } }),
      },
    ]);
    renderAt('/admin?tab=updates');
    const notes = await screen.findByRole('region', { name: "What's new in 0.27.0" });
    expect(within(notes).getByText('Health')).toBeInTheDocument();
    await userEvent.click(within(notes).getByRole('button', { name: 'Upgrade to 0.27.0' }));
    const ask = await screen.findByRole('dialog', { name: 'Upgrade to 0.27.0?' });
    await userEvent.click(within(ask).getByRole('button', { name: 'Upgrade' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/admin/updates/upgrade'))).toBe(true));
    const post = calls.find((c) => c.url.endsWith('/admin/updates/upgrade'))!;
    expect(await post.json()).toEqual({ version: '0.27.0' });
    expect(await screen.findByText(/Requested\. The server starts it at its next check/)).toBeInTheDocument();
  });

  it('warns when a requested upgrade is waiting on a helper that has stopped', async () => {
    mockApi([
      ...baseRoutes,
      { method: 'GET', path: '/api/v1/users/me', body: user } as Route,
      {
        method: 'GET',
        path: '/api/v1/admin/updates',
        body: status({
          helper: {
            configured: true,
            connected: false,
            last_seen: '2026-10-11T11:00:00Z',
            every_minutes: 15,
          },
          upgrade: { id: 'u1', state: 'requested', to_version: '0.27.0' },
          can_upgrade: false,
        }),
      },
    ]);
    renderAt('/admin?tab=updates');
    expect(await screen.findByText(/helper hasn’t checked in lately/)).toBeInTheDocument();
  });

  it('explains how to set up the helper, and only owners get the button', async () => {
    mockApi([
      ...baseRoutes,
      { method: 'GET', path: '/api/v1/users/me', body: user } as Route,
      {
        method: 'GET',
        path: '/api/v1/admin/updates',
        body: status({
          helper: { configured: false, connected: false, last_seen: null, every_minutes: 1 },
          can_upgrade: false,
        }),
      },
    ]);
    renderAt('/admin?tab=updates');
    expect(await screen.findByText('sudo ./scripts/upgrade-agent.sh --install')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Upgrade to/ })).not.toBeInTheDocument();

    vi.restoreAllMocks();
    mockApi([
      ...baseRoutes,
      { method: 'GET', path: '/api/v1/users/me', body: { ...user, org_role: 'admin' } } as Route,
      { method: 'GET', path: '/api/v1/admin/updates', body: status({ can_upgrade: false }) },
    ]);
    renderAt('/admin?tab=updates');
    expect((await screen.findAllByText('An owner can upgrade from this page.')).length).toBeGreaterThan(0);
  });

  it('shows the phase an upgrade is in, with a timer and an estimate', async () => {
    mockApi([
      ...baseRoutes,
      { method: 'GET', path: '/api/v1/users/me', body: user } as Route,
      {
        method: 'GET',
        path: '/api/v1/admin/updates',
        body: status({
          can_upgrade: false,
          estimate_seconds: 180,
          upgrade: {
            id: 'x',
            state: 'running',
            from_version: '0.26.0',
            to_version: '0.27.0',
            started_at: new Date(Date.now() - 75_000).toISOString(),
            step: 'backup',
          },
        }),
      },
    ]);
    renderAt('/admin?tab=updates');
    const panel = await screen.findByRole('region', { name: /Upgrading 0\.26\.0 → 0\.27\.0/ });
    expect(within(panel).getByText(/Back up\. You can leave this page/)).toBeInTheDocument();
    expect(within(panel).getByText(/elapsed, usually about 3:00/)).toBeInTheDocument();
    const steps = within(panel).getByRole('list', { name: 'Upgrade steps' });
    expect(within(steps).getByText('Download and verify').parentElement).toHaveTextContent('done');
    expect(within(steps).getByText('Back up').parentElement).toHaveTextContent('in progress');
    expect(within(steps).getByText('Upgrade').parentElement).toHaveTextContent('waiting');
    expect(within(panel).getByRole('progressbar', { name: 'Upgrade progress' })).toHaveAttribute(
      'aria-valuenow',
      '30',
    );
    // The slim strip is on every page, not only this one.
    expect(screen.getAllByRole('progressbar', { name: 'Upgrade progress' }).length).toBeGreaterThan(1);
  });

  it('says where a failed upgrade stopped and lists past upgrades', async () => {
    mockApi([
      ...baseRoutes,
      { method: 'GET', path: '/api/v1/users/me', body: user } as Route,
      {
        method: 'GET',
        path: '/api/v1/admin/updates',
        body: status({
          upgrade: {
            id: 'x',
            state: 'failed',
            from_version: '0.26.0',
            to_version: '0.27.0',
            step: 'test',
            message: 'The upgrade stopped; 0.26.0 is running. See the log.',
          },
          history: [
            {
              state: 'failed',
              from_version: '0.26.0',
              to_version: '0.27.0',
              at: '2026-10-11T11:00:00Z',
              seconds: 95,
            },
            {
              state: 'succeeded',
              from_version: '0.25.0',
              to_version: '0.26.0',
              at: '2026-09-01T11:00:00Z',
              seconds: 130,
            },
          ],
        }),
      },
    ]);
    renderAt('/admin?tab=updates');
    const last = await screen.findByRole('region', { name: 'Last upgrade' });
    expect(within(last).getByRole('alert')).toHaveTextContent('0.26.0 is running');
    expect(last).toHaveTextContent('It stopped during “Try on a copy”. Nothing was changed.');
    expect(within(last).getByText('Try on a copy').parentElement).toHaveTextContent('stopped here');
    await userEvent.click(screen.getByText('Upgrade history (2)'));
    expect(screen.getByText('Succeeded')).toBeInTheDocument();
    expect(screen.getByText(/2:10/)).toBeInTheDocument();
    expect(screen.queryByText('Built on this server')).toBeNull();
  });

  it('marks an upgrade that was built on the server', async () => {
    mockApi([
      ...baseRoutes,
      { method: 'GET', path: '/api/v1/users/me', body: user } as Route,
      {
        method: 'GET',
        path: '/api/v1/admin/updates',
        body: status({
          update_available: false,
          upgrade: {
            id: 'x',
            state: 'succeeded',
            from_version: '0.26.0',
            to_version: '0.27.0',
            mode: 'build',
            message: 'Upgraded to 0.27.0.',
          },
          history: [
            {
              state: 'succeeded',
              from_version: '0.26.0',
              to_version: '0.27.0',
              at: '2026-10-11T11:00:00Z',
              mode: 'build',
            },
          ],
        }),
      },
    ]);
    renderAt('/admin?tab=updates');
    const last = await screen.findByRole('region', { name: 'Last upgrade' });
    expect(within(last).getByText('Built on this server')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Upgrade history (1)'));
    expect(screen.getAllByText('Built on this server')).toHaveLength(2);
  });
});
