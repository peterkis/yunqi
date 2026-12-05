export interface SpringAxis { value: number; velocity: number }

const pixelRest = { distance: 0.05, speed: 0.5 };

export function stepSpring(axis: SpringAxis, target: number, stiffness: number, damping: number, elapsed: number, rest = pixelRest) {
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
  // Paint the exact endpoint after distance and speed fall below their useful precision.
  if (Math.abs(axis.value - target) >= rest.distance || Math.abs(axis.velocity) >= rest.speed) return false;
  axis.value = target;
  axis.velocity = 0;
  return true;
}
