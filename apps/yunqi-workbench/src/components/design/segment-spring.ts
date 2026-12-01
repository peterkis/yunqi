import { stepSpring, type SpringAxis } from '../../lib/spring';

// The liquid preset from the interaction reference. The front edge accelerates
// first, then the trailing edge catches it. On reversal the roles change, but
// both edges keep the position and momentum of the frame already on screen.
const stiffness = 340;
const damping = 26;
const lag = 0.44;
const leading = { stiffness: stiffness * (1 + lag * .65), damping: damping * (1 + lag * .14) };
const trailing = { stiffness: stiffness * (1 - lag * .48), damping: damping * (1 - lag * .10) };

interface Rail { width: number; insetLeft: number; insetRight: number }

// Inside the normal travel range the edge stays untouched. Outward momentum
// can use half the padding with continuously decreasing travel, so the pill
// compresses against the end without clipping its corners or its shadow.
function cushion(overrun: number, inset: number) {
  const travel = inset / 2;
  return travel > 0 ? -travel * Math.expm1(-overrun / travel) : 0;
}

function fitEdge(value: number, rail: Rail) {
  if (value < rail.insetLeft) return rail.insetLeft - cushion(rail.insetLeft - value, rail.insetLeft);
  const end = rail.width - rail.insetRight;
  return value > end ? end + cushion(value - end, rail.insetRight) : value;
}

export function createSegmentSpring(track: HTMLElement, indicator: HTMLElement, onSettled?: (frameTime: number) => void) {
  const left: SpringAxis = { value: 0, velocity: 0 };
  const right: SpringAxis = { value: 0, velocity: 0 };
  const pressure: SpringAxis = { value: 0, velocity: 0 };
  let targetLeft = 0;
  let targetWidth = 0;
  let rail: Rail = { width: 0, insetLeft: 0, insetRight: 0 };
  let movingRight = true;
  let pressed = false;
  let frame: number | undefined;
  let last = 0;

  function stop() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    track.dataset.indicatorAnimated = 'false';
    indicator.style.removeProperty('transform');
  }

  function paint() {
    const center = (left.value + right.value) / 2;
    const speed = Math.abs((left.velocity + right.velocity) / 2);
    const stretch = 1 + .08 * Math.tanh(speed / 1550);
    const freeWidth = Math.max(Math.min(28, targetWidth), right.value - left.value) * stretch;
    const freeLeft = center - freeWidth / 2;
    const freeRight = center + freeWidth / 2;
    const near = fitEdge(freeLeft, rail);
    const width = Math.max(1, fitEdge(freeRight, rail) - near);
    const x = Math.min(near, Math.max(0, rail.width - width));
    const contact = Math.max(0, Math.min(1, pressure.value));
    // Compress the two transverse dimensions equally: width × scaleY²
    // stays at rest volume. Bound the silhouette for very unequal tab sizes.
    const scaleY = Math.max(.76, Math.min(1.20, Math.sqrt(targetWidth / width)));
    const scaleX = width / targetWidth * (1 - .022 * contact);
    // Scale the measured box about its left edge. Keep contact compression
    // centered on the painted pill without changing its layout dimensions.
    const paintedLeft = x + width * .011 * contact;
    indicator.style.transform = `translate3d(${paintedLeft.toFixed(3)}px, 0, 0) scale(${scaleX}, ${scaleY * (1 - .048 * contact)})`;
  }

  function tick(now: number) {
    const elapsed = (now - last) / 1000;
    last = now;
    const a = movingRight ? trailing : leading;
    const b = movingRight ? leading : trailing;
    const leftSettled = stepSpring(left, targetLeft, a.stiffness, a.damping, elapsed);
    const rightSettled = stepSpring(right, targetLeft + targetWidth, b.stiffness, b.damping, elapsed);
    const pressSettled = stepSpring(pressure, pressed ? 1 : 0, 520, 32, elapsed);
    frame = undefined;
    if (leftSettled && rightSettled && pressSettled) {
      if (pressed) {
        paint();
        track.dataset.indicatorAnimated = 'false';
      } else stop();
      onSettled?.(now);
      return;
    }
    paint();
    frame = requestAnimationFrame(tick);
  }

  function wake() {
    track.dataset.indicatorAnimated = 'true';
    if (frame !== undefined) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  function target(x: number, width: number, animate: boolean, bounds: Rail) {
    rail = bounds;
    targetLeft = x;
    targetWidth = width;
    if (!animate || width === 0) {
      left.value = x;
      right.value = x + width;
      left.velocity = right.velocity = pressure.value = pressure.velocity = 0;
      pressed = false;
      stop();
      return;
    }
    movingRight = x + width / 2 >= (left.value + right.value) / 2;
    paint();
    wake();
  }

  function press(down: boolean) {
    if (pressed === down || targetWidth === 0) return;
    pressed = down;
    // A click can begin and end between paints. The impulse survives that
    // release, so a quick tap still has a visible contact and rebound.
    if (down) pressure.velocity = Math.max(pressure.velocity, 9);
    wake();
  }

  return { target, press, stop };
}
