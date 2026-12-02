import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BirthImpactDialog } from './BirthImpactDialog';

const setting = vi.hoisted(() => ({ motion: 'full' as 'full' | 'reduced' | 'off' }));
vi.mock('../../../../providers/MotionProvider', async importOriginal => ({
  ...await importOriginal<typeof import('../../../../providers/MotionProvider')>(),
  useMotionLevel: () => setting.motion,
}));

beforeEach(() => { setting.motion = 'full'; vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function Host({ replacing, onConfirm, onExit }: {
  replacing: boolean; onConfirm: () => void; onExit: () => void;
}) {
  const [open, setOpen] = useState(false);
  return <>
    <button onClick={() => setOpen(true)}>打开确认</button>
    {open && <BirthImpactDialog replacing={replacing} completed={1} onConfirm={onConfirm}
      onExit={() => { onExit(); setOpen(false); }} />}
  </>;
}

function openDialog() {
  const opener = screen.getByRole('button', { name: '打开确认' });
  opener.focus();
  fireEvent.click(opener);
  const dialog = screen.getByRole('alertdialog');
  dialog.style.setProperty('--birth-modal-close', '280ms');
  expect(within(dialog).getByRole('button', { name: '取消' })).toHaveFocus();
  return { opener, dialog };
}

describe('birth impact dialog decision and visual exit', () => {
  for (const motion of ['full', 'reduced', 'off'] as const) {
    it.each([false, true])(`${motion} commits replacing=%s once before visual exit`, replacing => {
      setting.motion = motion;
      const confirm = vi.fn(), exit = vi.fn();
      render(<Host replacing={replacing} onConfirm={confirm} onExit={exit} />);
      const { opener, dialog } = openDialog();
      const button = within(dialog).getByRole('button', { name: replacing ? '确认替换' : '确认清空' });
      fireEvent.click(button);
      expect(confirm).toHaveBeenCalledOnce();
      if (motion === 'full') {
        expect(dialog).toHaveAttribute('data-closing', 'true');
        expect(within(dialog).getAllByRole('button', { hidden: true }).every(control => (control as HTMLButtonElement).disabled)).toBe(true);
        fireEvent.click(button);
        fireEvent.keyDown(dialog, { key: 'Escape' });
        fireEvent.click(dialog);
        act(() => { vi.advanceTimersByTime(279); });
        expect(exit).not.toHaveBeenCalled();
        act(() => { vi.advanceTimersByTime(1); });
      }
      expect(confirm).toHaveBeenCalledOnce();
      expect(exit).toHaveBeenCalledOnce();
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(opener).toHaveFocus();
      act(() => { vi.advanceTimersByTime(1000); });
      expect(confirm).toHaveBeenCalledOnce();
      expect(exit).toHaveBeenCalledOnce();
    });
  }

  it.each(['button', 'close', 'escape', 'native-cancel', 'backdrop'] as const)('only closes on %s and restores opener focus', action => {
    const confirm = vi.fn(), exit = vi.fn();
    render(<Host replacing={false} onConfirm={confirm} onExit={exit} />);
    const { opener, dialog } = openDialog();
    if (action === 'button') fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    if (action === 'close') fireEvent.click(within(dialog).getByRole('button', { name: '关闭确认框' }));
    if (action === 'escape') fireEvent.keyDown(dialog, { key: 'Escape' });
    if (action === 'native-cancel') fireEvent(dialog, new Event('cancel', { bubbles: true, cancelable: true }));
    if (action === 'backdrop') fireEvent.click(dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: '确认清空', hidden: true }));
    expect(confirm).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(280); });
    expect(confirm).not.toHaveBeenCalled();
    expect(exit).toHaveBeenCalledOnce();
    expect(opener).toHaveFocus();
  });

  it('keeps the accepted text and original exit deadline when business props change', () => {
    const confirm = vi.fn(), exit = vi.fn();
    const { rerender } = render(<BirthImpactDialog replacing={true} completed={4} onConfirm={confirm} onExit={exit} />);
    const dialog = screen.getByRole('alertdialog');
    dialog.style.setProperty('--birth-modal-close', '280ms');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认替换' }));
    expect(confirm).toHaveBeenCalledOnce();
    act(() => { vi.advanceTimersByTime(100); });
    rerender(<BirthImpactDialog replacing={false} completed={0} onConfirm={confirm} onExit={() => exit()} />);
    expect(dialog.querySelector('h3')).toHaveTextContent('替换出生对照？');
    expect(dialog.querySelector('p')).toHaveTextContent('关联量表已答的 4 题');
    expect(within(dialog).getByText('确认替换')).toBeDisabled();
    act(() => { vi.advanceTimersByTime(180); });
    expect(exit).toHaveBeenCalledOnce();
    expect(confirm).toHaveBeenCalledOnce();
  });

  it('only cancels visual cleanup when the confirmed dialog unmounts', () => {
    const confirm = vi.fn(), exit = vi.fn();
    const { unmount } = render(<BirthImpactDialog replacing={false} completed={1} onConfirm={confirm} onExit={exit} />);
    const dialog = screen.getByRole('alertdialog');
    dialog.style.setProperty('--birth-modal-close', '280ms');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认清空' }));
    expect(confirm).toHaveBeenCalledOnce();
    unmount();
    act(() => { vi.advanceTimersByTime(1000); });
    expect(confirm).toHaveBeenCalledOnce();
    expect(exit).not.toHaveBeenCalled();
  });
});

describe('birth impact dialog releases modal ownership', () => {
  it.each(['button', 'close', 'escape', 'native-cancel', 'backdrop'] as const)('releases cancellation via %s immediately and does not steal subsequent focus', action => {
    const confirm = vi.fn(), exit = vi.fn();
    render(<><Host replacing={false} onConfirm={confirm} onExit={exit} /><input aria-label="接着输入" /></>);
    const { opener, dialog } = openDialog();
    if (action === 'button') fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    if (action === 'close') fireEvent.click(within(dialog).getByRole('button', { name: '关闭确认框' }));
    if (action === 'escape') fireEvent.keyDown(dialog, { key: 'Escape' });
    if (action === 'native-cancel') fireEvent(dialog, new Event('cancel', { bubbles: true, cancelable: true }));
    if (action === 'backdrop') fireEvent.click(dialog);

    expect(dialog).not.toHaveAttribute('open');
    expect(dialog).toHaveAttribute('inert');
    expect(dialog).toHaveAttribute('aria-hidden', 'true');
    expect(opener).toHaveFocus();
    expect(confirm).not.toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();

    act(() => { vi.advanceTimersByTime(100); });
    const next = screen.getByRole('textbox', { name: '接着输入' });
    next.focus();
    fireEvent.change(next, { target: { value: '继续' } });
    expect(next).toHaveValue('继续');
    act(() => { vi.advanceTimersByTime(180); });
    expect(exit).toHaveBeenCalledOnce();
    expect(confirm).not.toHaveBeenCalled();
    expect(next).toHaveFocus();
  });

  it('releases the modal before the confirmed operation can mount its focus target', () => {
    let openAtConfirmation: boolean | undefined;
    const confirm = vi.fn(() => { openAtConfirmation = (document.querySelector('.birth-impact') as HTMLDialogElement).open; });
    render(<Host replacing={false} onConfirm={confirm} onExit={vi.fn()} />);
    const { dialog } = openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: '确认清空' }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(openAtConfirmation).toBe(false);
    expect(dialog).not.toHaveAttribute('open');
    expect(dialog).toHaveAttribute('inert');
    expect(dialog).toHaveAttribute('aria-hidden', 'true');
  });

  it('does not restore the opener again after a confirmed operation has moved focus', () => {
    const confirm = vi.fn(), exit = vi.fn();
    render(<><Host replacing={false} onConfirm={confirm} onExit={exit} /><button>接着操作</button></>);
    const { opener, dialog } = openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: '确认清空' }));
    expect(dialog).not.toHaveAttribute('open');
    expect(opener).toHaveFocus();
    const next = screen.getByRole('button', { name: '接着操作' });
    next.focus();
    act(() => { vi.advanceTimersByTime(280); });
    expect(exit).toHaveBeenCalledOnce();
    expect(confirm).toHaveBeenCalledOnce();
    expect(next).toHaveFocus();
  });
});
