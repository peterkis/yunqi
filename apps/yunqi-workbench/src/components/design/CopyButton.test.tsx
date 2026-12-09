import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeClipboardText } from '../../lib/clipboard';
import { CopyButton } from './CopyButton';

vi.mock('../../lib/clipboard', () => ({ writeClipboardText: vi.fn() }));
const write = vi.mocked(writeClipboardText);
const value = '中医体质测评提示：气虚质、阳虚质（兼夹）；有痰湿质倾向。';
const props = { value, label: '复制体质测评结果', successLabel: '已复制，可粘贴到病历' };
function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
beforeEach(() => { vi.useFakeTimers(); write.mockReset().mockResolvedValue(undefined); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('CopyButton', () => {
  it('uses a real named non-submit button and keeps empty or inactive values unavailable', () => {
    const view = render(<CopyButton value="" />);
    const button = screen.getByRole('button', { name: '复制' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toBeDisabled();
    fireEvent.click(button);
    view.rerender(<CopyButton value={value} active={false} />);
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(write).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows the shared tooltip on hover, closes it with Escape, and reopens on a fresh hover', async () => {
    vi.useRealTimers();
    render(<CopyButton {...props} />);
    const user = userEvent.setup();
    const button = screen.getByRole('button', { name: props.label });
    await user.hover(button);
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent(props.label);
    expect(tooltip).toHaveClass('ds-tooltip-surface');
    expect(button).toHaveAttribute('aria-describedby', tooltip.id);
    // user-event 14 omits relatedTarget from pointerout; real movement between
    // these descendants supplies it, so exercise that browser event boundary.
    fireEvent.pointerOut(button, { relatedTarget: tooltip, pointerType: 'mouse' });
    fireEvent.pointerOver(tooltip, { relatedTarget: button, pointerType: 'mouse' });
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    await user.unhover(button);
    await user.hover(button);
    expect(screen.getByRole('tooltip')).toHaveTextContent(props.label);
  });

  it('supports keyboard activation, focus descriptions and blur without changing its accessible name', async () => {
    vi.useRealTimers();
    render(<><CopyButton {...props} /><button>下一操作</button></>);
    const user = userEvent.setup();
    await user.tab();
    const button = screen.getByRole('button', { name: props.label });
    expect(button).toHaveFocus();
    expect(screen.getByRole('tooltip')).toHaveTextContent(props.label);
    await user.keyboard('{Enter}');
    expect(write).toHaveBeenCalledOnce();
    expect(screen.getByRole('status')).toHaveTextContent(props.successLabel);
    expect(button).toHaveFocus();
    await user.keyboard(' ');
    expect(write).toHaveBeenCalledTimes(2);
    await user.keyboard('{Escape}');
    await user.tab();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(button).toHaveAccessibleName(props.label);
  });

  it('does not open a mouse tooltip for a touch pointer', () => {
    const view = render(<CopyButton {...props} />);
    fireEvent.pointerEnter(view.container.querySelector('.ds-copy__anchor')!, { pointerType: 'touch' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('locks concurrent writes and shows success only after completion for exactly 1800ms', async () => {
    const request = deferred();
    write.mockReturnValue(request.promise);
    const view = render(<CopyButton {...props} />);
    const button = screen.getByRole('button', { name: props.label });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0][0]).toBe(value);
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(view.container.firstElementChild).toHaveAttribute('data-copy-state', 'pending');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await act(async () => request.resolve());
    expect(button).not.toHaveAttribute('aria-busy');
    expect(view.container.firstElementChild).toHaveAttribute('data-copy-state', 'success');
    expect(screen.getByRole('tooltip')).toHaveTextContent(props.successLabel);
    act(() => { vi.advanceTimersByTime(1799); });
    expect(screen.getByRole('status')).toHaveTextContent(props.successLabel);
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('keeps failed text selectable without claiming success or reading the whole note aloud, then retries', async () => {
    write.mockRejectedValueOnce(new Error('denied'));
    const view = render(<CopyButton {...props} />);
    const button = screen.getByRole('button', { name: props.label });
    await act(async () => fireEvent.click(button));
    expect(view.container.firstElementChild).toHaveAttribute('data-copy-state', 'error');
    expect(screen.getByRole('status')).toHaveTextContent('未能复制，请手动复制');
    expect(screen.getByRole('status')).not.toHaveTextContent(value);
    const field = screen.getByRole('textbox', { name: '手动复制文本' }) as HTMLTextAreaElement;
    expect(field).toHaveValue(value);
    expect(field).toHaveAttribute('readonly');
    act(() => field.focus());
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(value.length);
    await act(async () => fireEvent.click(button));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(props.successLabel);
  });

  it.each(['success', 'error'])('ignores the old pending %s after receiving a different result', async outcome => {
    const request = deferred();
    write.mockReturnValueOnce(request.promise);
    const view = render(<CopyButton {...props} />);
    fireEvent.click(screen.getByRole('button', { name: props.label }));
    const signal = write.mock.calls[0][1]!;
    view.rerender(<CopyButton {...props} value="中医体质测评提示：平和质。" />);
    expect(signal.aborted).toBe(true);
    await act(async () => { if (outcome === 'success') request.resolve(); else request.reject(new Error('denied')); });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(view.container.firstElementChild).toHaveAttribute('data-copy-state', 'idle');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: props.label })));
    expect(write.mock.calls[1][0]).toBe('中医体质测评提示：平和质。');
    expect(screen.getByRole('status')).toHaveTextContent(props.successLabel);
  });

  it('invalidates pending writes while hidden and does not replay feedback when shown again', async () => {
    const request = deferred();
    write.mockReturnValueOnce(request.promise);
    const view = render(<CopyButton {...props} />);
    fireEvent.click(screen.getByRole('button', { name: props.label }));
    view.rerender(<CopyButton {...props} active={false} />);
    expect(write.mock.calls[0][1]!.aborted).toBe(true);
    await act(async () => request.resolve());
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    view.rerender(<CopyButton {...props} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: props.label })).toBeEnabled();
  });

  it('cancels feedback timers when hidden or unmounted and ignores unmounted request completion', async () => {
    const view = render(<CopyButton {...props} />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: props.label })));
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    view.rerender(<CopyButton {...props} active={false} />);
    expect(vi.getTimerCount()).toBe(0);
    view.rerender(<CopyButton {...props} />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: props.label })));
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
    const request = deferred();
    write.mockReturnValueOnce(request.promise);
    const another = render(<CopyButton {...props} />);
    fireEvent.click(screen.getByRole('button', { name: props.label }));
    another.unmount();
    await act(async () => request.resolve());
    expect(vi.getTimerCount()).toBe(0);
  });
});
