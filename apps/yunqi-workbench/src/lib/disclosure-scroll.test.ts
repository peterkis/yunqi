import { afterEach, expect, it, vi } from 'vitest';
import { attachDisclosureScroll } from './disclosure-scroll';

afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); });

it('cancels an in-flight reveal on user input or teardown, without scrolling on passive opens', () => {
  const main = document.createElement('main');
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  details.append(summary);
  main.append(details);
  document.body.append(main);
  main.style.setProperty('--motion-slow', '240ms');
  const rect = (top: number, height: number) => new DOMRect(0, top, 400, height);
  vi.spyOn(main, 'getBoundingClientRect').mockReturnValue(rect(0, 480));
  vi.spyOn(details, 'getBoundingClientRect').mockImplementation(() => rect(400 - main.scrollTop, 240));
  vi.spyOn(summary, 'getBoundingClientRect').mockImplementation(() => rect(400 - main.scrollTop, 32));
  vi.spyOn(summary, 'getClientRects').mockReturnValue([rect(400, 32)] as unknown as DOMRectList);
  const frames = new Map<number, FrameRequestCallback>();
  let next = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++next, callback); return next; });
  vi.stubGlobal('cancelAnimationFrame', (frame: number) => frames.delete(frame));
  function advance(time: number) {
    const callbacks = [...frames.values()];
    frames.clear();
    for (const callback of callbacks) callback(time);
  }

  const detach = attachDisclosureScroll(main, 'full');
  try {
    details.open = true;
    expect(frames.size).toBe(0);
    summary.click();
    expect(frames.size).toBe(0);
    for (const input of ['wheel', 'touchstart', 'pointerdown', 'keydown', 'visibilitychange']) {
      main.scrollTop = 0;
      summary.click();
      advance(0);
      advance(100);
      expect(main.scrollTop).toBeGreaterThan(0);
      expect(main.scrollTop).toBeLessThan(168);
      const position = main.scrollTop;
      document.dispatchEvent(new Event(input));
      expect(frames.size).toBe(0);
      advance(400);
      expect(main.scrollTop).toBe(position);
      summary.click();
    }
    summary.click();
    expect(frames.size).toBe(1);
  } finally { detach(); }
  expect(frames.size).toBe(0);
});

it('ignores popups, missing panels and ordinary actions', () => {
  const main = document.createElement('main');
  main.innerHTML = '<button>save</button><button aria-expanded="false" aria-controls="absent">more</button>'
    + '<button aria-haspopup="dialog" aria-expanded="false" aria-controls="popup">change</button><div id="popup"></div>';
  document.body.append(main);
  const schedule = vi.fn();
  vi.stubGlobal('requestAnimationFrame', schedule);
  const detach = attachDisclosureScroll(main, 'off');
  try {
    for (const button of main.querySelectorAll('button')) button.click();
    expect(schedule).not.toHaveBeenCalled();
  } finally { detach(); }
});
