export interface SpringAxis { value: number; velocity: number }

export function stepSpring(axis: SpringAxis, target: number, stiffness: number, damping: number, elapsed: number) {
  // Integrate elapsed wall time in stable substeps (at most 60). A suspended
  // WebView should resume at the endpoint instead of replaying stale movement.
  if (elapsed > 0.25) {
    axis.value = target;
    axis.velocity = 0;
    return true;
  }
  const dt = Math.max(0, elapsed);
  const steps = Math.max(1, Math.ceil(dt * 240));
  const step = dt / steps;
  for (let i = 0; i < steps; i++) {
    axis.velocity += ((target - axis.value) * stiffness - axis.velocity * damping) * step;
    axis.value += axis.velocity * step;
  }
  // Once both the remaining distance and velocity are subpixel, paint the exact
  // endpoint. A long, invisible spring tail would keep scheduling frames.
  if (Math.abs(axis.value - target) >= 0.05 || Math.abs(axis.velocity) >= 0.5) return false;
  axis.value = target;
  axis.velocity = 0;
  return true;
}
