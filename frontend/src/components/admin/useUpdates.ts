import { useQuery, useQueryClient } from '@tanstack/react-query';

import { api, unwrap } from '../../api/client';

export const UPDATES_KEY = ['admin-updates'] as const;

type Status = Awaited<ReturnType<typeof fetchStatus>>;
const fetchStatus = () => unwrap(api.GET('/api/v1/admin/updates'));

export const isUpgrading = (s: Status | undefined) =>
  s?.upgrade?.state === 'requested' || s?.upgrade?.state === 'running';

/**
 * The update status, shared by Admin > Updates and the strip shown on every page while an upgrade runs.
 * It polls only while an upgrade is under way, and keeps retrying then: the server restarts near the end,
 * so a failed poll just means "still restarting".
 */
export function useUpdates(enabled = true) {
  const client = useQueryClient();
  return useQuery({
    queryKey: UPDATES_KEY,
    queryFn: fetchStatus,
    enabled,
    staleTime: 30_000,
    refetchInterval: (q) => (isUpgrading(q.state.data) ? 4000 : false),
    retry: (count) => isUpgrading(client.getQueryData<Status>(UPDATES_KEY)) && count < 30,
    retryDelay: 4000,
  });
}
