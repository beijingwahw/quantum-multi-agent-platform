/** Finite-shot, fixed-patch Walsh inversion with positive-moment identifiability gating. */
export interface PatchSyndromeCount {
  readonly word: string;
  readonly count: number;
}
export interface PatchNoiseMomentRequest {
  readonly contextId: string;
  readonly patchId: string;
  readonly detectors: readonly string[];
  readonly counts: readonly PatchSyndromeCount[];
  readonly confidence: number;
}
export interface PatchNoiseMomentReport {
  readonly status: 'bounded' | 'unresolved-moment' | 'inconsistent-evidence';
  readonly contextId: string;
  readonly patchId: string;
  readonly confidence: number;
  readonly totalShots: string;
  readonly ambiguousParities: readonly string[];
  readonly effectiveMechanisms: ReadonlyArray<{
    readonly support: readonly string[];
    readonly logRateInterval: readonly [number, number];
    readonly probabilityInterval: readonly [number, number];
  }> | null;
}
const PAD = 64 * Number.EPSILON;
function wht<T extends number | bigint>(
  values: T[],
  add: (a: T, b: T) => T,
  subtract: (a: T, b: T) => T,
): void {
  for (let stride = 1; stride < values.length; stride *= 2)
    for (let start = 0; start < values.length; start += stride * 2)
      for (let j = 0; j < stride; j++) {
        const a = start + j,
          b = a + stride,
          x = values[a]!,
          y = values[b]!;
        values[a] = add(x, y);
        values[b] = subtract(x, y);
      }
}
/** For one fixed patch, raw counts give all parity moments by an exact
 * integer Walsh transform. Simultaneous two-sided Hoeffding intervals
 * account for their finite-shot uncertainty; no independence between
 * parity measurements from the same shots is needed for the union bound.
 * Positive moment intervals are required before the log transform. The
 * population inversion Eq.9 of arXiv:2602.19722v4 then gives effective
 * restricted-support log rates. All signed interval widths propagate via
 * an absolute sum (every nontrivial Walsh coefficient has equal magnitude).
 * Binary64 logs/exponentials and the explicit outward guard are numerical
 * evaluations of that analytic bound, not verified transcendental arithmetic.
 * Confidence is per declared patch, not simultaneous across multiple patches. */
export function boundPatchNoiseMoments(request: PatchNoiseMomentRequest): PatchNoiseMomentReport {
  const { contextId, patchId, detectors, confidence } = request,
    n = detectors.length;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    typeof patchId !== 'string' ||
    !patchId.trim() ||
    n < 1 ||
    n > 12 ||
    new Set(detectors).size !== n ||
    Array.from(detectors).some((d) => typeof d !== 'string' || !d.trim()) ||
    !Number.isFinite(confidence) ||
    confidence <= 0 ||
    confidence >= 1 ||
    request.counts.length > 2 ** n
  )
    throw new RangeError('Invalid bounded fixed-patch moment context');
  const N = 2 ** n,
    counts = Array<bigint>(N).fill(0n),
    seen = new Set<string>();
  let total = 0n;
  for (const entry of request.counts) {
    if (
      typeof entry.word !== 'string' ||
      entry.word.length !== n ||
      /[^01]/.test(entry.word) ||
      seen.has(entry.word) ||
      !Number.isSafeInteger(entry.count) ||
      entry.count < 0
    )
      throw new RangeError('Invalid or duplicate patch histogram count');
    seen.add(entry.word);
    let index = 0;
    for (let i = 0; i < n; i++) if (entry.word[i] === '1') index += 2 ** i;
    counts[index] = BigInt(entry.count);
    total += BigInt(entry.count);
  }
  if (total === 0n || total > BigInt(Number.MAX_SAFE_INTEGER))
    throw new RangeError('Patch total shot count must be a positive safe integer');
  wht(
    counts,
    (a, b) => a + b,
    (a, b) => a - b,
  );
  const epsilon =
    Math.sqrt((2 * (Math.log(2 * (N - 1)) - Math.log1p(-confidence))) / Number(total)) + PAD;
  const center = Array<number>(N).fill(0),
    width = Array<number>(N).fill(0),
    ambiguousParities: string[] = [];
  const word = (mask: number) =>
    Array.from({ length: n }, (_, i) => (mask & (1 << i) ? '1' : '0')).join('');
  let inconsistent = false;
  for (let a = 1; a < N; a++) {
    const empirical = Number(counts[a]!) / Number(total),
      lower = Math.max(-1, empirical - epsilon - PAD),
      upper = Math.min(1, empirical + epsilon + PAD);
    if (lower <= 0) {
      ambiguousParities.push(word(a));
      if (upper <= 0) inconsistent = true;
      continue;
    }
    const lo = Math.max(0, -Math.log(upper) - PAD),
      hi = -Math.log(lower) + PAD;
    center[a] = (lo + hi) / 2;
    width[a] = (hi - lo) / 2 + PAD;
  }
  const common = {
    contextId,
    patchId,
    confidence,
    totalShots: total.toString(),
    ambiguousParities,
  };
  if (ambiguousParities.length)
    return {
      ...common,
      status: inconsistent ? 'inconsistent-evidence' : 'unresolved-moment',
      effectiveMechanisms: null,
    };
  wht(
    center,
    (a, b) => a + b,
    (a, b) => a - b,
  );
  const scale = 2 / N,
    rawRadius = scale * width.reduce((sum, v) => sum + v, 0);
  const margin = PAD * N * Math.max(1, rawRadius, ...center.map(Math.abs));
  const radius = rawRadius + margin;
  const effectiveMechanisms: Array<
    NonNullable<PatchNoiseMomentReport['effectiveMechanisms']>[number]
  > = [];
  for (let t = 1; t < N; t++) {
    const estimate = -scale * center[t]!,
      upper = estimate + radius;
    if (upper < 0) return { ...common, status: 'inconsistent-evidence', effectiveMechanisms: null };
    const lower = Math.max(0, estimate - radius);
    effectiveMechanisms.push({
      support: detectors.filter((_, i) => (t & (1 << i)) !== 0),
      logRateInterval: [lower, upper],
      probabilityInterval: [
        Math.max(0, -0.5 * Math.expm1(-lower) - PAD),
        Math.min(0.5, -0.5 * Math.expm1(-upper) + PAD),
      ],
    });
  }
  return { ...common, status: 'bounded', effectiveMechanisms };
}
