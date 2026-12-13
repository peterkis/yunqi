import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PanelExpanded, SessionVisibility } from '../../../components/layout/SessionVisibility';
import { ConstitutionSexCards } from './ConstitutionSexCards';

const questions = [
  { id: 'first', sex: 'all', text: '第一题' },
  { id: 'second', sex: 'female', text: '第二题' },
] as const;
const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');

afterEach(() => {
  cleanup();
  if (originalFonts) Object.defineProperty(document, 'fonts', originalFonts);
  else Reflect.deleteProperty(document, 'fonts');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function prepare() {
  const focused = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  const check = vi.fn<(font: string, text: string) => boolean>(() => true);
  Object.defineProperty(document, 'fonts', { configurable: true, value: { check } });
  let idle: (() => void) | undefined;
  let frame: (() => void) | undefined;
  vi.stubGlobal('requestIdleCallback', (fn: () => void) => { idle = fn; return 1; });
  vi.stubGlobal('cancelIdleCallback', () => { idle = undefined; });
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => { frame = fn; return 2; });
  vi.stubGlobal('cancelAnimationFrame', () => { frame = undefined; });
  const start = () => { const fn = idle; idle = undefined; fn?.(); };
  const paint = () => { const fn = frame; frame = undefined; fn?.(); };
  const change = vi.fn();
  const list = [...questions];
  const view = (visible: boolean, expanded = true) => (
    <PanelExpanded.Provider value={expanded}>
      <SessionVisibility.Provider value={visible}>
        <ConstitutionSexCards questions={list} describedBy="instructions" disabled={false} onChange={change} />
      </SessionVisibility.Provider>
    </PanelExpanded.Provider>
  );
  const { container, rerender, unmount } = render(view(true));
  const sample = container.querySelector('.constitution-prompt-sample')!;
  return { start, paint, change, check, focused, sample, pending: () => Boolean(frame || idle),
    show: (visible: boolean, expanded = true) => rerender(view(visible, expanded)), unmount,
    remount: () => { rerender(<></>); rerender(view(true)); } };
}

it('prepares one title per idle frame without exposing an extra choice or retaining the text', () => {
  const p = prepare();
  expect(p.sample).toHaveAttribute('aria-hidden', 'true');
  expect(p.sample).toHaveAttribute('inert');
  p.start();
  expect(p.sample).not.toHaveAttribute('data-prompt');
  p.paint();
  expect(p.sample).toHaveAttribute('data-prompt', '第一题');
  p.start();
  p.paint();
  expect(p.sample).toHaveAttribute('data-prompt', '第二题');
  p.start();
  p.paint();
  expect(p.sample).not.toHaveAttribute('data-prompt');
  expect(p.change).not.toHaveBeenCalled();
  expect(screen.getAllByRole('radio')).toHaveLength(2);
  p.show(false);
  p.show(true);
  expect(p.pending()).toBe(false);
  p.remount();
  expect(p.pending()).toBe(false);
});

it('continues the same list on return without preparing its first title again', () => {
  const p = prepare();
  p.start();
  p.paint();
  p.remount();
  p.start();
  p.paint();
  expect(p.check.mock.calls.map(call => call[1])).toEqual(['第一题', '第二题']);
});

it('cancels pending work when hidden, folded, blurred or unmounted, and skips unloaded glyphs', () => {
  const p = prepare();
  p.start();
  p.show(false);
  expect(p.pending()).toBe(false);
  p.show(true);
  p.check.mockReturnValueOnce(false);
  p.start();
  p.paint();
  expect(p.check).toHaveBeenCalledOnce();
  expect(p.sample).not.toHaveAttribute('data-prompt');
  p.show(true, false);
  expect(p.pending()).toBe(false);
  p.show(true);
  p.focused.mockReturnValue(false);
  p.start();
  p.paint();
  expect(p.pending()).toBe(false);
  p.focused.mockReturnValue(true);
  p.show(false);
  p.show(true);
  p.start();
  p.paint();
  p.unmount();
  expect(p.sample).not.toHaveAttribute('data-prompt');
  expect(p.pending()).toBe(false);
});

it('accepts an immediate choice when the optional idle API is missing', () => {
  vi.stubGlobal('requestIdleCallback', undefined);
  const change = vi.fn();
  render(<ConstitutionSexCards questions={questions} describedBy="instructions" disabled={false} onChange={change} />);
  fireEvent.click(screen.getByRole('radio', { name: '男性量表' }));
  expect(change).toHaveBeenCalledWith('male');
});
