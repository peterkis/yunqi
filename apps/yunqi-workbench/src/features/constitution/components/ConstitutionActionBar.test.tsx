import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PanelExpanded } from '../../../components/layout/SessionVisibility';
import { MotionProvider } from '../../../providers/MotionProvider';
import { ConstitutionActionBar } from './ConstitutionActionBar';

function Actions({ expanded = true, destroy = vi.fn() }) {
  const [confirming, setConfirming] = useState(false);
  return <MotionProvider><PanelExpanded.Provider value={expanded}>
    <ConstitutionActionBar confirming={confirming} onRequest={() => setConfirming(true)}
      onCancel={() => setConfirming(false)} onDestroy={destroy}>上一题</ConstitutionActionBar>
  </PanelExpanded.Provider></MotionProvider>;
}

function collectBoxes() {
  let notify: ResizeObserverCallback;
  const disconnect = vi.fn();
  const observe = vi.fn();
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: ResizeObserverCallback) { notify = callback; }
    observe = observe;
    disconnect = disconnect;
  });
  const resize = (target: Element, inlineSize: number, blockSize: number) =>
    notify([{ target, borderBoxSize: [{ inlineSize, blockSize }], contentBoxSize: [], devicePixelContentBoxSize: [],
      contentRect: new DOMRect(0, 0, inlineSize, blockSize) }], {} as ResizeObserver);
  return { resize, observe, disconnect };
}

beforeEach(() => {
  vi.stubGlobal('CSS', { supports: () => true });
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('accepts an immediate first confirmation without synchronous layout or a delayed replay', () => {
  const { resize } = collectBoxes();
  const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get');
  const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get');
  const bounds = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');
  const destroy = vi.fn();
  const { container } = render(<Actions destroy={destroy} />);
  const row = container.querySelector<HTMLElement>('.constitution-actions')!;
  const trigger = row.querySelector('[data-request-destroy]')!;
  expect(row).toHaveAttribute('data-destroy-fluid');
  fireEvent.click(trigger);
  expect(width).not.toHaveBeenCalled();
  expect(height).not.toHaveBeenCalled();
  expect(bounds).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: '取消' })).toHaveFocus();
  const confirm = screen.getByRole('button', { name: '确认销毁' });
  resize(row, 368, 44);
  resize(trigger, 116, 36);
  resize(confirm, 80, 36);
  expect(requestAnimationFrame).not.toHaveBeenCalled();
  expect(row).not.toHaveAttribute('data-destroy-revealing');
  fireEvent.click(confirm);
  expect(destroy).toHaveBeenCalledOnce();
});

it('uses fractional border boxes across deliveries, updates a moving spring and discards stale sizes on fold', () => {
  const { observe, resize, disconnect } = collectBoxes();
  const view = render(<Actions />);
  const row = view.container.querySelector<HTMLElement>('.constitution-actions')!;
  const trigger = row.querySelector('[data-request-destroy]')!;
  const confirm = row.querySelector('[data-confirm-destroy]')!;
  row.style.setProperty('--space-4', '16px');
  row.style.setProperty('--space-2', '8px');
  row.style.setProperty('--space-0_5', '2px');
  for (const target of [row, trigger, confirm]) expect(observe).toHaveBeenCalledWith(target, { box: 'border-box' });
  resize(row, 0, 0);
  resize(trigger, 116.5, 36);
  resize(confirm, 80, 36);
  fireEvent.click(trigger);
  expect(row).not.toHaveAttribute('data-destroy-moving');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(trigger).toHaveFocus();
  resize(row, 367.5, 44);
  expect(row.style.getPropertyValue('--destroy-shell-start-x')).toBe('');
  fireEvent.click(trigger);
  expect(row).toHaveAttribute('data-destroy-revealing');
  expect(row).toHaveAttribute('data-destroy-moving');
  const ratio = (name: string) => Number(row.style.getPropertyValue('--destroy-' + name));
  expect(ratio('shell-start-x')).toBeCloseTo(116.5 / 367.5);
  expect(ratio('shell-max-x')).toBeCloseTo(1 + 16 / 367.5);
  expect(ratio('shell-start-y')).toBeCloseTo(36 / 44);
  expect(ratio('core-start-x')).toBeCloseTo(116.5 / 80);
  expect(ratio('core-inset-y')).toBeCloseTo(2 / 36);
  resize(row, 288, 44);
  resize(confirm, 72, 36);
  expect(ratio('shell-start-x')).toBeCloseTo(116.5 / 288);
  expect(ratio('core-start-x')).toBeCloseTo(116.5 / 72);
  view.rerender(<Actions expanded={false} />);
  expect(disconnect).toHaveBeenCalledOnce();
  expect(cancelAnimationFrame).toHaveBeenCalledWith(1);
  expect(row).not.toHaveAttribute('data-destroy-moving');
  view.rerender(<Actions />);
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  expect(trigger).toHaveFocus();
  expect(row).not.toHaveAttribute('data-destroy-moving');
});
