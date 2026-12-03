import { useCallback, useEffect, useMemo } from 'react';
import { AsyncState } from '../../../components/feedback/AsyncState';
import { useLearningCurrentQuery } from '../hooks/useLearningQueries';
import { mapLearning } from '../presentation/map-learning';
import { CurrentYunQiPage } from './CurrentYunQiPage';
import { CurrentLoadingState } from './CurrentLoadingState';

export function CurrentYunQiView() {
  const query = useLearningCurrentQuery();
  const refreshCurrent = useCallback(() => {
    void query.refetch({ cancelRefetch: false });
  }, [query.refetch]);
  // Visibility and refresh status can change without a new service snapshot.
  // Keep its facts stable while context consumers still pause or resume locally.
  const page = useMemo(() => {
    if (!query.data) return null;
    const learning = mapLearning(query.data);
    return <CurrentYunQiPage viewModel={learning.facts} learning={learning} onRefreshCurrent={refreshCurrent} />;
  }, [query.data, refreshCurrent]);
  useEffect(() => {
    // The loading wheel contains no text. Start its local title font with the
    // request so the first Ganzhi and stage labels use their final metrics.
    void document.fonts?.load('600 1em "Noto Serif SC"', '甲').catch(() => {});
  }, []);

  return (
    <AsyncState
      data={query.data}
      error={query.error}
      isPending={query.isPending}
      renderLoading={(message) => <CurrentLoadingState message={message} />}
      onRetry={() => {
        void query.refetch();
      }}
      renderData={() => page}
    />
  );
}
