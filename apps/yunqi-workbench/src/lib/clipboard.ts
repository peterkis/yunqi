/** A write-only clipboard boundary. Assessment text never enters storage or logs. */
export async function writeClipboardText(text: string, signal?: AbortSignal): Promise<void> {
  if (!text.trim() || signal?.aborted) throw new Error('Clipboard write unavailable.');
  try {
    if (typeof navigator.clipboard?.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {
    // Some embedded browsers expose the API but deny its permission. The
    // synchronous selection fallback below still checks actual copy success.
  }
  if (signal?.aborted) throw new Error('Clipboard write cancelled.');
  copyBySelection(text);
}

function copyBySelection(text: string): void {
  if (typeof document.execCommand !== 'function') throw new Error('Clipboard write unavailable.');
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  const input = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active : undefined;
  const inputSelection = input?.selectionStart !== null && input?.selectionStart !== undefined
    ? { start: input.selectionStart, end: input.selectionEnd!, direction: input.selectionDirection! } : undefined;
  const selection = window.getSelection();
  const ranges = selection ? Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index).cloneRange()) : [];
  const field = document.createElement('textarea');
  field.value = text;
  field.readOnly = true;
  field.tabIndex = -1;
  field.setAttribute('aria-hidden', 'true');
  // Utility geometry, not a rendered control. Keeping it fixed prevents a
  // selection fallback from scrolling the physician's reading position.
  Object.assign(field.style, { position: 'fixed', inset: '0', opacity: '0', pointerEvents: 'none' });
  document.body.append(field);
  let copied = false;
  try {
    field.focus({ preventScroll: true });
    field.select();
    copied = document.execCommand('copy');
  } catch {
    // Keep the public error independent of clipboard contents and host errors.
  } finally {
    field.remove();
    if (active?.isConnected) active.focus({ preventScroll: true });
    if (input?.isConnected && inputSelection) {
      input.setSelectionRange(inputSelection.start, inputSelection.end, inputSelection.direction);
    }
    if (selection) {
      selection.removeAllRanges();
      for (const range of ranges) if (range.commonAncestorContainer.isConnected) selection.addRange(range);
    }
  }
  if (!copied) throw new Error('Clipboard write unavailable.');
}
