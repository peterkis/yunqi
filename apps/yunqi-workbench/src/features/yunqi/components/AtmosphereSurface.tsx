import { useRef, type HTMLAttributes, type ReactNode } from 'react';
import { usePorcelainPointer } from '../hooks/usePorcelainPointer';
import type { AtmosphereBinding } from '../presentation/current-atmosphere';
import { useCurrentAtmosphere } from './CurrentAtmosphere';

interface AtmosphereSurfaceProps extends HTMLAttributes<HTMLDivElement> {
  readonly binding: AtmosphereBinding;
  readonly children: ReactNode;
  readonly readOnlyFocus?: boolean;
}

/** Stable outer geometry; only its visual child tilts. Text stays selectable. */
export function AtmosphereSurface({ binding, className = '', children, readOnlyFocus = false, ...props }: AtmosphereSurfaceProps) {
  const atmosphere = useCurrentAtmosphere();
  const ref = useRef<HTMLDivElement>(null);
  const enabled = atmosphere?.config.resonance ?? false;
  usePorcelainPointer(ref, { enabled: enabled && atmosphere?.level === 'full', paused: !atmosphere?.awake, revision: atmosphere?.amplitude });
  const active = enabled && atmosphere?.active !== undefined;
  return <div {...props} ref={ref} className={'fusion-surface ' + className}
    data-atmosphere-binding={binding.id} data-element={binding.element}
    data-resonance={active ? atmosphere.related(binding) ? 'related' : 'quiet' : undefined}
    tabIndex={readOnlyFocus && enabled ? 0 : props.tabIndex}>
    <div className="fusion-surface__body">{children}</div>
  </div>;
}
