import { usePanelClockSnapshots } from '../hooks/useLearningQueries';
import { shichenForLocalTime } from '../presentation/shichen';

export function PanelDaylight({ watchReferenceClock, preferReferenceClock = watchReferenceClock }: {
  readonly watchReferenceClock: boolean;
  readonly preferReferenceClock?: boolean;
}) {
  const { reference, learning } = usePanelClockSnapshots(watchReferenceClock);
  const referenceTime = reference.data?.input.localTime;
  const learningTime = learning.data?.facts.input.localTime;
  const referenceTint = referenceTime ? shichenForLocalTime(referenceTime)?.tint : undefined;
  const learningTint = learningTime ? shichenForLocalTime(learningTime)?.tint : undefined;
  // The active route owns its clock; cache arrival order is not clock authority.
  // Birth classics keeps the reference snapshot without enabling a query.
  const tint = preferReferenceClock ? referenceTint ?? learningTint : learningTint ?? referenceTint;
  return tint ? <span hidden data-panel-tint={tint} /> : null;
}
