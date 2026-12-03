import { useEffect, useRef } from 'react';
import { useAtmosphereAwake } from './useAtmosphereAwake';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { BirthComparisonRequest } from '@yunqi/contracts';
import { useYunQiClient } from '../../../providers/YunQiClientProvider';
import { liveClockQueryOptions } from '../../../lib/live-clock-query';
import { useSessionVisible } from '../../../components/layout/SessionVisibility';

export function useLearningCurrentQuery(enabled = true) {
  const client = useYunQiClient();
  const visible = useSessionVisible();
  const awake = useAtmosphereAwake();
  const previous = useRef({ awake, enabled: visible && enabled });
  const query = useQuery({
    queryKey: ['yunqi', 'learning', 'current'],
    queryFn: () => client.getLearningCurrent(),
    // The service owns the clock. Refresh a visible current view so a long
    // consultation does not leave yesterday's stage on screen.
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

export function useBirthComparisonMutation() {
  const client = useYunQiClient();
  return useMutation({
    mutationFn: (request: BirthComparisonRequest) => client.compareBirth(request),
    gcTime: 0,
  });
}
