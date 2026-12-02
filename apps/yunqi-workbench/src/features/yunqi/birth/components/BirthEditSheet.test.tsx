import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BirthEditSheet } from './BirthEditSheet';

const motion = vi.hoisted(() => ({ level: 'full' as 'full' | 'reduced' | 'off' }));
vi.mock('../../../../providers/MotionProvider', () => ({ useMotionLevel: () => motion.level }));

let tokens: HTMLStyleElement;
beforeEach(() => {
  vi.useFakeTimers();
  motion.level = 'full';
  tokens = document.createElement('style');
  tokens.textContent = '.birth-edit-sheet { --birth-sheet-close: 600ms; }';
  document.head.append(tokens);
});
afterEach(() => {
  tokens.remove();
  vi.useRealTimers();
});

// These are compatibility baselines for replacing the rendering mechanism.
// Browser tests separately exercise the actual curves, geometry, focus and drag.
describe('birth editor lifecycle', () => {
  it('releases the modal immediately on close and preserves a rapid reopened draft past the old exit deadline', () => {
    const onExited = vi.fn();
    const sheet = (closing: boolean) => <BirthEditSheet closing={closing} pending={false} onExited={onExited}>
      <input aria-label="出生年份" defaultValue="1990" />
    </BirthEditSheet>;
    const { rerender } = render(sheet(false));
    const dialog = screen.getByRole('dialog', { name: '修改出生信息' });
    const year = screen.getByRole('textbox', { name: '出生年份' });
    fireEvent.change(year, { target: { value: '1998' } });
    expect(dialog).toHaveAttribute('open');

    rerender(sheet(true));
    expect(dialog).not.toHaveAttribute('open');
    expect(dialog).toHaveAttribute('inert');
    expect(dialog).toHaveAttribute('aria-hidden', 'true');
    act(() => vi.advanceTimersByTime(300));
    expect(onExited).not.toHaveBeenCalled();
    rerender(sheet(false));
    expect(dialog).toHaveAttribute('open');
    expect(dialog).not.toHaveAttribute('inert');
    expect(year).toHaveValue('1998');
    act(() => vi.advanceTimersByTime(600));
    expect(onExited).not.toHaveBeenCalled();

    rerender(sheet(true));
    act(() => vi.advanceTimersByTime(599));
    expect(onExited).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onExited).toHaveBeenCalledTimes(1);
  });

  it('keeps pending edits open for Escape, native cancellation and scrim clicks', () => {
    const onReturn = vi.fn();
    const sheet = (pending: boolean) => <BirthEditSheet closing={false} pending={pending} onReturn={onReturn}>
      <button>表单内容</button>
    </BirthEditSheet>;
    const { rerender } = render(sheet(true));
    const dialog = screen.getByRole('dialog', { name: '修改出生信息' });
    const cancel = () => fireEvent(dialog, new Event('cancel', { bubbles: false, cancelable: true }));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    cancel();
    fireEvent.click(dialog);
    expect(onReturn).not.toHaveBeenCalled();
    expect(dialog).toHaveAttribute('open');

    rerender(sheet(false));
    fireEvent.click(screen.getByRole('button', { name: '表单内容' }));
    expect(onReturn).not.toHaveBeenCalled();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    cancel();
    fireEvent.click(dialog);
    expect(onReturn).toHaveBeenCalledTimes(3);
  });

  it.each(['reduced', 'off'] as const)('finishes a %s close without an exit timer', level => {
    motion.level = level;
    const onExited = vi.fn();
    const { rerender } = render(<BirthEditSheet closing={false} pending={false} onExited={onExited}>出生资料</BirthEditSheet>);
    rerender(<BirthEditSheet closing pending={false} onExited={onExited}>出生资料</BirthEditSheet>);
    expect(onExited).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(600));
    expect(onExited).toHaveBeenCalledTimes(1);
  });

  it('finishes an in-flight close when motion is downgraded and cancels its old timer', () => {
    const onExited = vi.fn();
    const sheet = (closing: boolean) => <BirthEditSheet closing={closing} pending={false} onExited={onExited}>出生资料</BirthEditSheet>;
    const { rerender } = render(sheet(false));
    rerender(sheet(true));
    act(() => vi.advanceTimersByTime(120));
    motion.level = 'reduced';
    rerender(sheet(true));
    expect(onExited).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(600));
    expect(onExited).toHaveBeenCalledTimes(1);
  });
});
