import { useContext, useEffect, useState } from 'react';
import { PanelExpanded, useSessionVisible } from '../../../components/layout/SessionVisibility';

/** One visibility boundary for decorative CSS, pointer frames and live refresh.
 * Browser focus reflects the WebView's native window focus; no polling clock. */
export function useAtmosphereAwake(): boolean {
  const visible = useSessionVisible();
  const expanded = useContext(PanelExpanded);
  const [strip] = useState(() => window.matchMedia?.('(max-height: 8px)'));
  const [foreground, setForeground] = useState(() => !document.hidden && document.hasFocus() && !strip?.matches);
  useEffect(() => {
    const sync = () => setForeground(!document.hidden && document.hasFocus() && !strip?.matches);
    const blur = () => setForeground(false);
    sync();
    strip?.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('focus', sync);
    window.addEventListener('blur', blur);
    return () => {
      strip?.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('focus', sync);
      window.removeEventListener('blur', blur);
    };
  }, [strip]);
  return visible && expanded && foreground;
}
