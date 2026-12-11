import type { CSSProperties } from 'react';
import type { ConstitutionProgressViewModel } from '../presentation/map-constitution';

export function ConstitutionDimension({ dimension }: { readonly dimension: ConstitutionProgressViewModel['dimensions'][number] }) {
  return <div role="listitem" data-current={dimension.current} data-answered={dimension.answered}>
    <span className="constitution-dimension-name">{dimension.shortName}</span>
    <span className="constitution-dimension-track" role="img" aria-label={dimension.label} style={{ '--constitution-progress': dimension.fillWidth } as CSSProperties}><span /></span>
    <span className="constitution-dimension-count num">{dimension.count}</span>
  </div>;
}
