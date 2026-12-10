import { useEffect, useState, type ReactNode } from 'react';
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from './FeedbackStates';

export interface AsyncStateProps<T> {
  readonly data: T | null | undefined;
  readonly error: unknown;
  readonly isPending: boolean;
  readonly loadingMessage?: string;
  readonly errorMessage?: string;
  readonly emptyMessage?: string;
  readonly onRetry?: () => void;
  readonly renderData: (data: T) => ReactNode;
  readonly renderLoading?: (message: string | undefined) => ReactNode;
  readonly wrapFeedback?: (feedback: ReactNode) => ReactNode;
}

function isEmptyData<T>(data: T): boolean {
  return Array.isArray(data) && data.length === 0;
}

export function useDelayedLoading(isPending: boolean) {
  const [loading, setLoading] = useState<'hidden' | 'minimum' | 'ready'>('hidden');

  useEffect(() => {
    if (!isPending || loading !== 'hidden') return;
    const timer = setTimeout(() => setLoading('minimum'), 200);
    return () => clearTimeout(timer);
  }, [isPending, loading]);

  useEffect(() => {
    if (loading !== 'minimum') return;
    const timer = setTimeout(() => setLoading('ready'), 400);
    return () => clearTimeout(timer);
  }, [loading]);

  useEffect(() => {
    if (!isPending && loading === 'ready') setLoading('hidden');
  }, [isPending, loading]);

  return loading === 'minimum' || (isPending && loading === 'ready');
}

export function AsyncState<T>({
  data,
  error,
  isPending,
  loadingMessage = '正在加载',
  errorMessage = '加载失败',
  emptyMessage = '暂无数据',
  onRetry,
  renderData,
  renderLoading,
  wrapFeedback = feedback => feedback,
}: AsyncStateProps<T>) {
  if (useDelayedLoading(isPending)) {
    return wrapFeedback(renderLoading ? renderLoading(loadingMessage) : <LoadingState message={loadingMessage} />);
  }

  if (isPending) return wrapFeedback(renderLoading?.(undefined) ?? null);

  if (error !== null && error !== undefined) {
    return wrapFeedback(
      <ErrorState
        message={errorMessage}
        onRetry={onRetry}
        retryLabel="重试"
      />,
    );
  }

  if (data === null || data === undefined || isEmptyData(data)) {
    return wrapFeedback(<EmptyState message={emptyMessage} />);
  }

  return <>{renderData(data)}</>;
}
