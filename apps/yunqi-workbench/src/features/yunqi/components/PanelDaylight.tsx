import { usePanelClockSnapshots } from '../hooks/useLearningQueries';
import { shichenForLocalTime } from '../presentation/current-atmosphere';

export function PanelDaylight({ watchReferenceClock }: { readonly watchReferenceClock: boolean }) {
  const { reference, learning } = usePanelClockSnapshots(watchReferenceClock);
  const referenceTime = reference.data?.input.localTime;
  const learningTime = learning.data?.facts.input.localTime;
  // Other views already read the learning endpoint. Reuse its canonical time
  // until the active workflow has a newer service snapshot.
  const time = reference.dataUpdatedAt > learning.dataUpdatedAt ? referenceTime ?? learningTime : learningTime ?? referenceTime;
  const tint = time && shichenForLocalTime(time)?.tint;
  return tint ? <span hidden data-panel-tint={tint} /> : null;
}
