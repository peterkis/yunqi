import { useEffect, useRef } from 'react';
import { useAtmosphereAwake } from './useAtmosphereAwake';
import { useMutation, useQuery, type QueryKey, type UseQueryOptions } from '@tanstack/react-query';
import type { BirthComparisonRequest } from '@yunqi/contracts';
import { useYunQiClient } from '../../../providers/YunQiClientProvider';
import { liveClockQueryOptions } from '../../../lib/live-clock-query';
import { useSessionVisible } from '../../../components/layout/SessionVisibility';
import { currentYunQiQueryOptions } from '../api/query-options';

function useLivePanelClock<T, TKey extends QueryKey>(options: UseQueryOptions<T, Error, T, TKey>, enabled: boolean) {
  const visible = useSessionVisible();
  const awake = useAtmosphereAwake();
  const previous = useRef({ awake, enabled: visible && enabled });
  const query = useQuery({
    ...options,
    // Refresh from the service while the workbench is awake.
    ...liveClockQueryOptions,
    enabled: visible && enabled,
    // A native strip can regain Query focus while the panel is still folded.
    // This observer's awake edge owns catch-up after the full view is visible.
    refetchOnWindowFocus: false,
    refetchOnReconnect: awake,
    refetchInterval: awake ? liveClockQueryOptions.refetchInterval : false,
  });
  useEffect(() => {
    // Refresh the authoritative service snapshot immediately after waking.
    const queryEnabled = visible && enabled;
    // Re-enabling a retained query already fetches through TanStack; an
    // existing request can finish without a second request cancelling it.
    if (awake && !previous.current.awake && queryEnabled && previous.current.enabled) {
      void query.refetch({ cancelRefetch: false });
    }
    previous.current = { awake, enabled: queryEnabled };
  }, [awake, visible, enabled, query.refetch]);
  return query;
}

function learningCurrentOptions(client: ReturnType<typeof useYunQiClient>) {
  return {
    queryKey: ['yunqi', 'learning', 'current'],
    queryFn: () => client.getLearningCurrent(),
  };
}

export function useLearningCurrentQuery(enabled = true) {
  const client = useYunQiClient();
  return useLivePanelClock(learningCurrentOptions(client), enabled);
}

export function usePanelClockSnapshots(watchReferenceClock: boolean) {
  const client = useYunQiClient();
  const reference = useLivePanelClock(currentYunQiQueryOptions(client), watchReferenceClock);
  const learning = useQuery({ ...learningCurrentOptions(client), enabled: false });
  return { reference, learning };
}

export function useBirthComparisonMutation() {
  const client = useYunQiClient();
  return useMutation({
    mutationFn: (request: BirthComparisonRequest) => client.compareBirth(request),
    gcTime: 0,
  });
}
