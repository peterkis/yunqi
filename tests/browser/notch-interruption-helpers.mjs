// Run inside the actual WebView. Read both sides of the same WAAPI handoff at
// the same document-timeline time, independently of polling or IPC latency.
export function observeNotchInterruption(button) {
  const preview = button.querySelector('.yqt-notch__preview');
  const footer = preview.querySelector('.yqt-notch__footer');
  const ring = preview.querySelector('.yqt-notch__progress-ring');
  const compactRing = button.querySelector('.yqt-notch__compact .yqt-notch__progress-ring');
  const compact = button.querySelector('.yqt-notch__compact');
  const frames = [];
  const events = [];
  const exits = [];
  const entries = [];
  const clock = () => document.timeline.currentTime;
  function snapshot() {
    const rect = button.getBoundingClientRect();
    const layer = getComputedStyle(preview);
    const row = getComputedStyle(footer);
    const ringRect = ring.getBoundingClientRect();
    const small = compactRing.getBoundingClientRect();
    return { time: clock(), width: rect.width, height: rect.height, phase: button.dataset.motionPhase,
      previewOpacity: +layer.opacity, rowOpacity: +row.opacity, top: footer.getBoundingClientRect().top - rect.top,
      blur: parseFloat(layer.filter.match(/[\d.]+/)?.[0] ?? 0), targetOpacity: preview.style.opacity,
      ringAlpha: +layer.opacity * +getComputedStyle(ring.parentElement).opacity,
      ringInset: Math.min(ringRect.left - rect.left, rect.right - ringRect.right),
      compactAlpha: +getComputedStyle(compact).opacity, compactInset: Math.min(small.left-rect.left,rect.right-small.right) };
  }
  // The first interruption of the moving preview samples the actual animated
  // values; the microtask sees replacement effects before the next render.
  const cancel = Animation.prototype.cancel;
  const pause = Animation.prototype.pause;
  const animate = Element.prototype.animate;
  function captureExit(animation) {
    if (animation.effect?.target === preview && button.dataset.motionPhase === 'collapsing' && preview.style.opacity === '1') {
      const before = snapshot();
      queueMicrotask(() => exits.push({ before, after: snapshot() }));
    }
  }
  Animation.prototype.cancel = function (...args) {
    captureExit(this);
    return cancel.apply(this, args);
  };
  Animation.prototype.pause = function (...args) {
    captureExit(this);
    return pause.apply(this, args);
  };
  Element.prototype.animate = function (...args) {
    const animation = animate.apply(this, args);
    if (this === preview && preview.style.opacity === '1') entries.push(snapshot());
    return animation;
  };
  function event(e) {
    if (e.target === button) events.push({ type: e.type, key: e.key, ...snapshot() });
  }
  for (const type of ['pointerenter', 'pointerleave', 'keydown']) button.addEventListener(type, event, true);
  let raf;
  function record() { frames.push(snapshot()); raf = requestAnimationFrame(record); }
  record();
  return { frames, events, exits, entries, snapshot,
    stop() {
      cancelAnimationFrame(raf);
      Animation.prototype.cancel = cancel;
      Animation.prototype.pause = pause;
      Element.prototype.animate = animate;
      for (const type of ['pointerenter', 'pointerleave', 'keydown']) button.removeEventListener(type, event, true);
      return { frames, events, exits, entries };
    } };
}
