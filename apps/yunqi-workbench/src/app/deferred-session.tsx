import { useEffect, useState, type ComponentType } from 'react';
import { useSessionVisible } from '../components/layout/SessionVisibility';

/** Only code and CSS may be prefetched. Never create a query or an answer session on hover. */
export function deferredSession<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  let ready: ComponentType<Props> | undefined;
  let pending: Promise<ComponentType<Props>> | undefined;
  const prepare = () => pending ??= load().then(screen => {
    ready = screen;
    return screen;
  }, error => {
    pending = undefined;
    throw error;
  });

  function Session(props: Props) {
    const visible = useSessionVisible();
    // A cold chunk can resolve just after the navigation commits. Show it as
    // soon as it arrives without waiting for a Suspense fallback retry.
    const [Screen, setScreen] = useState<ComponentType<Props> | 'loading' | 'failed'>(() => ready ?? 'loading');
    const [shown, setShown] = useState(visible && Screen !== 'loading');
    useEffect(() => {
      if (!visible || Screen !== 'loading') return;
      let active = true;
      void prepare().then(
        Page => { if (active) setScreen(() => Page); },
        () => { if (active) setScreen('failed'); },
      );
      return () => { active = false; };
    }, [visible, Screen]);

    // A hide can commit together with the import. Only retain a page that
    // actually rendered while visible, including its in-progress form.
    if (!visible && !shown) return null;
    if (Screen === 'loading') return <p role="status" className="current-copy">正在加载页面…</p>;
    if (Screen === 'failed') return <div role="alert">
      <p>页面加载失败</p>
      <button type="button" onClick={() => setScreen('loading')}>重试</button>
    </div>;
    if (!shown) setShown(true);
    return <Screen {...props} />;
  }
  return { Session, preload: () => prepare().catch(() => undefined) };
}
