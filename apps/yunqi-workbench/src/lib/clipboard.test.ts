import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeClipboardText } from './clipboard';

const originalExecCommand = Object.getOwnPropertyDescriptor(document, 'execCommand');
const text = '中医体质测评提示：气虚质、阳虚质（兼夹）；有痰湿质倾向。';
function fallback(implementation: () => boolean) {
  const command = vi.fn(implementation);
  Object.defineProperty(document, 'execCommand', { configurable: true, value: command });
  return command;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  window.getSelection()?.removeAllRanges();
  if (originalExecCommand) Object.defineProperty(document, 'execCommand', originalExecCommand);
  else Reflect.deleteProperty(document, 'execCommand');
});

describe('writeClipboardText', () => {
  it('writes the exact plain text with the native API without reading the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const readText = vi.fn();
    vi.stubGlobal('navigator', { clipboard: { writeText, readText } });
    const command = fallback(() => true);
    await writeClipboardText(text);
    expect(writeText).toHaveBeenCalledExactlyOnceWith(text);
    expect(readText).not.toHaveBeenCalled();
    expect(command).not.toHaveBeenCalled();
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('selects the exact text when the native API is absent and restores the prior input caret', async () => {
    vi.stubGlobal('navigator', {});
    const previous = document.createElement('input');
    previous.value = '病历原文仍在编辑';
    document.body.append(previous);
    previous.focus();
    previous.setSelectionRange(2, 5, 'backward');
    const command = fallback(() => {
      const field = document.activeElement as HTMLTextAreaElement;
      expect(field.tagName).toBe('TEXTAREA');
      expect(field.value).toBe(text);
      expect(field.readOnly).toBe(true);
      expect(field.selectionStart).toBe(0);
      expect(field.selectionEnd).toBe(text.length);
      return true;
    });
    await writeClipboardText(text);
    expect(command).toHaveBeenCalledExactlyOnceWith('copy');
    expect(previous).toHaveFocus();
    expect([previous.selectionStart, previous.selectionEnd, previous.selectionDirection]).toEqual([2, 5, 'backward']);
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('tries the checked selection path when an exposed clipboard API rejects permission', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    const command = fallback(() => true);
    await expect(writeClipboardText(text)).resolves.toBeUndefined();
    expect(command).toHaveBeenCalledOnce();
  });

  it('can recover when merely obtaining the clipboard API throws', async () => {
    vi.stubGlobal('navigator', { get clipboard() { throw new Error('denied'); } });
    const command = fallback(() => true);
    await writeClipboardText(text);
    expect(command).toHaveBeenCalledOnce();
  });

  it('restores a normal document selection and the focused button', async () => {
    vi.stubGlobal('navigator', {});
    document.body.innerHTML = '<button>复制</button><p>保留这一段选中的原文</p>';
    const button = document.querySelector('button')!;
    button.focus();
    const range = document.createRange();
    range.setStart(document.querySelector('p')!.firstChild!, 2);
    range.setEnd(document.querySelector('p')!.firstChild!, 5);
    window.getSelection()!.addRange(range);
    const selected = window.getSelection()!.toString();
    fallback(() => true);
    await writeClipboardText(text);
    expect(button).toHaveFocus();
    expect(window.getSelection()!.toString()).toBe(selected);
  });

  it.each([false, 'throw'])('reports failure and removes its temporary field when copy returns %s', async outcome => {
    vi.stubGlobal('navigator', {});
    const previous = document.createElement('textarea');
    previous.value = '原有文本';
    document.body.append(previous);
    previous.focus();
    previous.setSelectionRange(1, 2);
    fallback(() => { if (outcome === 'throw') throw new Error(text); return false; });
    await expect(writeClipboardText(text)).rejects.toThrow('Clipboard write unavailable.');
    expect(document.querySelectorAll('textarea')).toHaveLength(1);
    expect(previous).toHaveFocus();
    expect([previous.selectionStart, previous.selectionEnd]).toEqual([1, 2]);
  });

  it('fails truthfully when neither API exists, or when given empty text', async () => {
    vi.stubGlobal('navigator', {});
    await expect(writeClipboardText(text)).rejects.toThrow('unavailable');
    const command = fallback(() => true);
    await expect(writeClipboardText(' \n ')).rejects.toThrow('unavailable');
    expect(command).not.toHaveBeenCalled();
  });

  it('does not fall back after the owner cancels a pending request', async () => {
    let reject!: (error: Error) => void;
    vi.stubGlobal('navigator', { clipboard: { writeText: () => new Promise<void>((_, fail) => { reject = fail; }) } });
    const command = fallback(() => true);
    const controller = new AbortController();
    const writing = writeClipboardText(text, controller.signal);
    controller.abort();
    reject(new Error('denied'));
    await expect(writing).rejects.toThrow('cancelled');
    expect(command).not.toHaveBeenCalled();
    await expect(writeClipboardText(text, controller.signal)).rejects.toThrow('unavailable');
  });

  it('tolerates a focus target without a text caret and absent document selection', async () => {
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('getSelection', () => null);
    const input = document.createElement('input');
    input.type = 'number';
    document.body.append(input);
    input.focus();
    fallback(() => true);
    await writeClipboardText(text);
    expect(input).toHaveFocus();
  });

  it('does not restore nodes or document ranges removed during a synchronous copy event', async () => {
    vi.stubGlobal('navigator', {});
    document.body.innerHTML = '<input><p>原文</p>';
    const input = document.querySelector('input')!;
    input.focus();
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('p')!);
    window.getSelection()!.addRange(range);
    fallback(() => { input.remove(); document.querySelector('p')!.remove(); return true; });
    await expect(writeClipboardText(text)).resolves.toBeUndefined();
    expect(document.querySelector('textarea')).toBeNull();
  });
});
