import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { BirthDatePreviewDto, BirthDatePreviewRequest, BirthYearRequest, YunQiCalculationDto } from '@yunqi/contracts';
import { useYunQiClient } from '../../../../providers/YunQiClientProvider';
import { currentYunQiQueryOptions } from '../../api/query-options';
import { beijingDate, birthReferenceDate } from '../presentation/birth-entry';

// Consume the backend's canonical Beijing date, without local clock conversion.
const referenceDate = (data: YunQiCalculationDto | undefined) => data && beijingDate(data.input.localTime);

export function useBirthReferenceDate() {
  const client = useYunQiClient();
  // Load a missing initial date, then consume the shared panel clock passively.
  // Only that awake observer owns automatic refresh; form actions refetch below.
  const query = useQuery({
    ...currentYunQiQueryOptions(client),
    staleTime: Infinity,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: false,
  });
  const localDate = referenceDate(query.data);
  const today = localDate ? birthReferenceDate(localDate) : undefined;
  async function readFreshDate() {
    const result = await query.refetch({ throwOnError: true, cancelRefetch: true });
    return referenceDate(result.data);
  }
  return { today, localDate, failed: query.isError, retry: query.refetch, readFreshDate };
}

export function useBirthYearComparison() {
  const client = useYunQiClient();
  return useMutation({ mutationFn: (request: BirthYearRequest) => client.compareBirthYear(request), gcTime: 0 });
}

export function useBirthPreview(requests: readonly BirthDatePreviewRequest[] | undefined, completeDigits: boolean) {
  const client = useYunQiClient();
  const scheduled = useRef<(() => void) | undefined>(undefined);
  const [result, setResult] = useState<{ client: typeof client; requests: readonly BirthDatePreviewRequest[]; attempt: number; matches?: BirthDatePreviewDto['matches']; failed?: boolean }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setResult(undefined);
    if (!requests) return;
    let active = true;
    const preview = () => {
      if (!active || scheduled.current !== preview) return;
      scheduled.current = undefined;
      clearTimeout(timer);
      Promise.all(requests.map(request => client.previewBirthDate(request))).then(
        results => { if (active) setResult({ client, requests, attempt, matches: results.flatMap(({ matches }) => matches) }); },
        () => { if (active) setResult({ client, requests, attempt, failed: true }); },
      );
    };
    // A one-digit month or day may still be a prefix. A complete date (including
    // a paste) only needs to coalesce edits in this turn. Enter can flush either.
    scheduled.current = preview;
    const timer = setTimeout(preview, completeDigits ? 0 : 180);
    return () => { active = false; clearTimeout(timer); scheduled.current = undefined; };
  }, [client, requests, attempt, completeDigits]);
  const active = result?.client === client && result.requests === requests && result.attempt === attempt ? result : undefined;
  return { matches: active?.matches, failed: active?.failed, retry: () => setAttempt(value => value + 1),
    flush: () => scheduled.current?.() };
}
