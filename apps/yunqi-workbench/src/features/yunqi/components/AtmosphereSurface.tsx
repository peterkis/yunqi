import type { HTMLAttributes, ReactNode } from 'react';
import type { AtmosphereBinding } from '../presentation/current-atmosphere';
import { useCurrentAtmosphere } from './CurrentAtmosphere';

interface AtmosphereSurfaceProps extends HTMLAttributes<HTMLDivElement> {
  readonly binding: AtmosphereBinding;
  readonly children: ReactNode;
  readonly readOnlyFocus?: boolean;
}

/** Keep the reading surface stable while its inner highlight changes. */
export function AtmosphereSurface({ binding, className = '', children, readOnlyFocus = false, ...props }: AtmosphereSurfaceProps) {
  const atmosphere = useCurrentAtmosphere();
  const active = atmosphere?.active !== undefined && !atmosphere.inspectingRing;
  return <div {...props} className={'fusion-surface ' + className}
    data-atmosphere-binding={binding.id} data-element={binding.element}
    data-resonance={active ? atmosphere.related(binding) ? 'related' : 'quiet' : undefined}
    tabIndex={readOnlyFocus ? 0 : props.tabIndex}>
    <div className="fusion-surface__body">{children}</div>
  </div>;
}
