// The immutable 1.4 reference provides the complete calculation input and interval.
// Add the single 1.5 field independently, including nested learning/birth facts.
export function withYearElapsedRatio(value) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(withYearElapsedRatio);
  if (Object.hasOwn(value, 'currentStepProgress')) {
    const input = value.input.epochMilliseconds;
    const start = value.interval.start.epochMilliseconds;
    const end = value.interval.end.epochMilliseconds;
    if (!(start <= input && input < end)) throw new Error('Invalid calculation witness');
    const scaled = 1000n * (BigInt(input) - BigInt(start));
    const duration = BigInt(end) - BigInt(start);
    const elapsed = scaled / duration + (2n * (scaled % duration) >= duration ? 1n : 0n);
    return { ...value, yearElapsedRatio: Math.min(999, Number(elapsed)) / 1000 };
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withYearElapsedRatio(item)]));
}
