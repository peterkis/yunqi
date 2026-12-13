import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { deferredSession } from './deferred-session';
import { RetainedSession } from './RetainedSession';

describe('deferred page code and styles', () => {
  it('only prepares code on intent, reuses it and keeps a retained input across updates', async () => {
    const mounted = vi.fn();
    const load = vi.fn(async () => function Page({ label }: { label: string }) {
      mounted();
      return <input aria-label={label} />;
    });
    const page = deferredSession(load);
    await Promise.all([page.preload(), page.preload()]);
    expect(load).toHaveBeenCalledOnce();
    expect(mounted).not.toHaveBeenCalled();
    const view = (active: boolean) => <RetainedSession active={active}><page.Session label="填写" /></RetainedSession>;
    const { rerender } = render(view(true));
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '42' } });
    rerender(view(false));
    expect(input).not.toBeVisible();
    rerender(view(true));
    expect(screen.getByRole('textbox')).toBe(input);
    expect(input).toHaveValue('42');
  });

  it('handles failed preloading and retries inside the affected section only', async () => {
    const load = vi.fn<() => Promise<() => React.JSX.Element>>()
      .mockRejectedValueOnce(new Error('local chunk'))
      .mockRejectedValueOnce(new Error('local chunk'))
      .mockResolvedValue(() => <p>已就绪</p>);
    const page = deferredSession(load);
    await page.preload();
    render(<page.Session />);
    expect(await screen.findByRole('alert')).toHaveTextContent('页面加载失败');
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByText('已就绪')).toBeVisible();
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('never mounts a late first visit in a hidden session', async () => {
    let resolve!: (component: () => React.JSX.Element) => void;
    const pending = new Promise<() => React.JSX.Element>(done => { resolve = done; });
    const page = deferredSession(() => pending);
    const mount = vi.fn(() => <input />);
    const view = (active: boolean) => <RetainedSession active={active}><page.Session /></RetainedSession>;
    const { rerender } = render(view(true));
    expect(screen.getByRole('status')).toBeVisible();
    rerender(view(false));
    await act(async () => resolve(mount));
    rerender(view(false));
    expect(mount).not.toHaveBeenCalled();
    rerender(view(true));
    expect(await screen.findByRole('textbox')).toBeVisible();
  });

  it('shows the current props on a cold visit and keeps that same input when the page returns', async () => {
    const pending = Promise.withResolvers<React.ComponentType<{ label: string }>>();
    const load = vi.fn(() => pending.promise);
    const page = deferredSession(load);
    const view = (active: boolean, label: string) =>
      <RetainedSession active={active}><page.Session label={label} /></RetainedSession>;
    const { rerender } = render(view(true, '之前'));
    expect(screen.getByRole('status')).toBeVisible();
    rerender(view(true, '本次'));
    await act(async () => pending.resolve(({ label }) => <input aria-label={label} />));
    const input = screen.getByRole('textbox', { name: '本次' });
    expect(screen.queryByRole('status')).toBeNull();
    fireEvent.change(input, { target: { value: '42' } });
    rerender(view(false, '本次'));
    expect(input).not.toBeVisible();
    rerender(view(true, '返回'));
    expect(screen.getByRole('textbox', { name: '返回' })).toBe(input);
    expect(input).toHaveValue('42');
    expect(load).toHaveBeenCalledOnce();
  });

  it('does not carry a hidden import failure into the next visit', async () => {
    const pending = Promise.withResolvers<() => React.JSX.Element>();
    const load = vi.fn<() => typeof pending.promise>()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(() => <p>重访</p>);
    const page = deferredSession(load);
    const view = (active: boolean) => <RetainedSession active={active}><page.Session /></RetainedSession>;
    const { rerender } = render(view(true));
    rerender(view(false));
    await act(async () => pending.reject(new Error('local chunk')));
    expect(screen.queryByRole('alert', { hidden: true })).toBeNull();
    rerender(view(true));
    expect(await screen.findByText('重访')).toBeVisible();
    expect(load).toHaveBeenCalledTimes(2);
  });
});
