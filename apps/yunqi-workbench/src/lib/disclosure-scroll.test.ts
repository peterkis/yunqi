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

it.each([[40, 352], [72, 330.75]])('measures a growing rail row after layout and respects %ipx of final padding without reversing', (padding, expected) => {
  const main = document.createElement('main');
  main.innerHTML = '<button aria-expanded="false" aria-controls="row">select</button>'
    + '<article id="row" data-disclosure-row></article><aside class="classics-reading-notice"></aside>';
  document.body.append(main);
  const trigger = main.querySelector('button')!;
  const row = main.querySelector('article')!;
  const notice = main.querySelector('aside')!;
  main.style.setProperty('--motion-slow', '240ms');
  const viewport = vi.spyOn(main, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 480));
  vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 16, 400, 36));
  vi.spyOn(notice, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 440, 400, 40));
  let height = 96;
  const bounds = vi.spyOn(row, 'getBoundingClientRect').mockImplementation(() =>
    new DOMRect(0, 400 - main.scrollTop, 400, height));
  const observe = vi.fn(), disconnect = vi.fn();
  let deliver!: () => void;
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { deliver = callback; }
    observe = observe;
    disconnect = disconnect;
  });
  let frame: FrameRequestCallback | undefined;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frame = callback; return 1; });
  vi.stubGlobal('cancelAnimationFrame', () => { frame = undefined; });
  const detach = attachDisclosureScroll(main, 'full');
  try {
    trigger.click();
    trigger.setAttribute('aria-expanded', 'true');
    expect(observe).toHaveBeenCalledWith(row);
    expect(observe).toHaveBeenCalledWith(main);
    expect(observe).toHaveBeenCalledWith(notice);
    frame!(0);
    expect(bounds).not.toHaveBeenCalled();
    deliver();
    frame!(60);
    frame!(120);
    expect(main.scrollTop).toBe(32);
    expect(bounds).toHaveBeenCalledOnce();
    expect(viewport).toHaveBeenCalledOnce();
    height = 600;
    deliver();
    frame!(180);
    expect(main.scrollTop).toBe(330.75);
    expect(bounds).toHaveBeenCalledTimes(2);
    main.style.scrollPaddingTop = `${padding}px`;
    frame!(240);
    expect(main.scrollTop).toBe(expected);
    expect(bounds).toHaveBeenCalledTimes(3);
    expect(disconnect).toHaveBeenCalledOnce();
    expect(frame).toBeUndefined();
    deliver();
    expect(bounds).toHaveBeenCalledTimes(3);
    trigger.setAttribute('aria-expanded', 'false');
    trigger.click();
    document.dispatchEvent(new Event('wheel'));
    expect(disconnect).toHaveBeenCalledTimes(2);
    expect(frame).toBeUndefined();
  } finally { detach(); }
});

it.each(['off', 'reduced'] as const)('reveals a native disclosure once in %s motion without observing it', level => {
  const main = document.createElement('main');
  main.innerHTML = '<details><summary>more</summary><p>text</p></details>';
  document.body.append(main);
  const summary = main.querySelector('summary')!;
  const details = main.querySelector('details')!;
  vi.spyOn(main, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 480));
  vi.spyOn(summary, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 400, 400, 32));
  vi.spyOn(details, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 400, 400, 120));
  const resize = vi.fn();
  vi.stubGlobal('ResizeObserver', resize);
  let frame: FrameRequestCallback | undefined;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frame = callback; return 1; });
  vi.stubGlobal('cancelAnimationFrame', () => { frame = undefined; });
  const detach = attachDisclosureScroll(main, level);
  try {
    summary.click();
    frame!(0);
    expect(main.scrollTop).toBe(48);
    expect(resize).not.toHaveBeenCalled();
    expect(frame).toBeUndefined();
  } finally { detach(); }
});
