import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SetNotchFrame } from '../../lib/notch-geometry';
import { NotchIsland } from './NotchIsland';
import type { DesktopNotchCare } from './useNotchCare';

const firstOffer = { slotId: '2026-12-04T11', localTime: '2026-12-04T11:04:00+08:00' };
const laterOffer = { slotId: '2026-12-04T13', localTime: '2026-12-04T13:04:00+08:00' };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('accepts the next host offer after a fulfilled claim is cancelled before the first care commit', async () => {
  let complete!: (offer: typeof firstOffer) => void;
  let signal!: Parameters<DesktopNotchCare['subscribe']>[0];
  const claim = vi.fn<DesktopNotchCare['claim']>()
    .mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }))
    .mockResolvedValueOnce(laterOffer);
  const source: DesktopNotchCare = {
    claim,
    subscribe: async callback => { signal = callback; return () => {}; },
  };
  const onFrame = vi.fn<SetNotchFrame>().mockResolvedValue(true);
  const buttonRef = { current: null as HTMLButtonElement | null };
  const view = render(<div data-panel-phase="collapsed">
    <NotchIsland buttonRef={buttonRef} notchCare={source} onFrame={onFrame}
      onRestore={() => {}} restoring={false} restoreFailed={false}/>
  </div>);
  await act(async () => {});
  expect(claim).toHaveBeenCalledOnce();
  const button = view.getByRole('button');

  await act(async () => {
    complete(firstOffer);
    // The claim continuation runs, but React has not committed its showing state.
    await Promise.resolve();
    expect(button).toHaveAttribute('data-state', 'compact');
    signal('cancel');
  });
  expect(button).toHaveAttribute('data-state', 'compact');
  expect(button).toHaveAttribute('data-motion-phase', 'settled');
  expect(onFrame).not.toHaveBeenCalled();

  await act(async () => signal('ready'));
  expect(claim).toHaveBeenCalledTimes(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(64); });
  expect(button).toHaveAttribute('data-state', 'care');
  expect(button).toHaveAttribute('data-motion-phase', 'settled');
  expect(button.querySelector('.yqt-notch__care-label')).toHaveTextContent('未时');
});

it('retains a cancelled committed notice until the native compact frame is acknowledged', async () => {
  let signal!: Parameters<DesktopNotchCare['subscribe']>[0];
  const claim = vi.fn<DesktopNotchCare['claim']>()
    .mockResolvedValueOnce(firstOffer).mockResolvedValueOnce(laterOffer);
  const source: DesktopNotchCare = {
    claim,
    subscribe: async callback => { signal = callback; return () => {}; },
  };
  const acks: ((accepted: boolean) => void)[] = [];
  const onFrame = vi.fn<SetNotchFrame>(() => new Promise(resolve => acks.push(resolve)));
  const buttonRef = { current: null as HTMLButtonElement | null };
  const view = render(<div data-panel-phase="collapsed">
    <NotchIsland buttonRef={buttonRef} notchCare={source} onFrame={onFrame}
      onRestore={() => {}} restoring={false} restoreFailed={false}/>
  </div>);
  await act(async () => {});
  const button = view.getByRole('button');
  expect(button).toHaveAttribute('data-state', 'care');
  expect(button).toHaveAttribute('data-motion-phase', 'expanding');
  expect(onFrame).toHaveBeenCalledOnce();

  await act(async () => signal('cancel'));
  expect(button).toHaveAttribute('data-state', 'compact');
  expect(button).toHaveAttribute('data-motion-phase', 'collapsing');
  // A repeated cancel during the real retreat must not remove its outgoing ink.
  await act(async () => signal('cancel'));
  expect(button.querySelector('.yqt-notch__care-label')).toHaveTextContent('午时');
  await act(async () => signal('ready'));
  expect(claim).toHaveBeenCalledOnce();

  await act(async () => acks.shift()!(true));
  expect(onFrame).toHaveBeenCalledTimes(2);
  expect(onFrame.mock.lastCall?.[0]).toMatchObject({ commit: false, shape: { width: 187.6 } });
  await act(async () => acks.shift()!(true));
  await act(async () => { await vi.advanceTimersByTimeAsync(64); });
  expect(onFrame.mock.lastCall?.[0]).toMatchObject({ commit: true, settledCompact: true });
  expect(button.querySelector('.yqt-notch__care-label')).toHaveTextContent('午时');
  expect(button).toHaveAttribute('data-motion-phase', 'collapsing');

  await act(async () => acks.shift()!(true));
  expect(button).toHaveAttribute('data-motion-phase', 'settled');
  expect(button.querySelector('.yqt-notch__care-label')).toBeNull();
  await act(async () => signal('ready'));
  expect(claim).toHaveBeenCalledTimes(2);
  expect(button).toHaveAttribute('data-state', 'care');
  expect(button.querySelector('.yqt-notch__care-label')).toHaveTextContent('未时');
});
