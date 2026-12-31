import { createHash } from 'node:crypto';
/** arXiv:2612.40068v1, Lemma 3.1: a canonical sparse grid shift.
 * This reference checks supplied explicit paths. It does not implement the
 * paper's full weighted-machine space complexity theorem.
 */
export interface CanonicalGridCutRequest {
  readonly width: number;
  readonly mode: 'axis-only' | 'coordinatewise';
  readonly paths: ReadonlyArray<ReadonlyArray<readonly number[]>>;
  readonly box?: { readonly low: readonly number[]; readonly high: readonly number[] };
}
const isArray = (x: unknown): boolean => Array.isArray(x);
const validPoint = (x: readonly number[], d: number) =>
  isArray(x) && x.length === d && Array.from(x).every(Number.isSafeInteger);
function mod(x: bigint, w: bigint) {
  return Number(((x % w) + w) % w);
}
export function certifyCanonicalGridCut(r: CanonicalGridCutRequest) {
  const { width, mode, paths, box } = r;
  if (
    !Number.isSafeInteger(width) ||
    width < 2 ||
    !['axis-only', 'coordinatewise'].includes(mode) ||
    !isArray(paths) ||
    paths.length < 1 ||
    paths.length > 64 ||
    !isArray(paths[0]) ||
    !isArray(paths[0]![0])
  )
    throw new RangeError('Invalid grid cut request');
  const d = paths[0]![0]!.length,
    m = paths[0]!.length - 1,
    W = BigInt(width);
  if (
    d < 1 ||
    d > 8 ||
    m < 0 ||
    m > 1_000_000 ||
    (m + 1) * paths.length * d * (Math.ceil(Math.log2(width)) + 1) > 8_000_000
  )
    throw new RangeError('Grid cut work budget exceeded');
  if (
    box !== undefined &&
    (!validPoint(box.low, d) ||
      !validPoint(box.high, d) ||
      box.low.some((v, i) => v > box.high[i]!))
  )
    throw new RangeError('Invalid grid cut box');
  const inBox = (p: readonly number[]) =>
    box === undefined || p.every((x, i) => x >= box.low[i]! && x <= box.high[i]!);
  const rho = mode === 'axis-only' ? 1 : d,
    H = BigInt(paths.length) * BigInt(rho) * BigInt(m);
  const hash = createHash('sha256').update(
    JSON.stringify({
      width,
      mode,
      box: box === undefined ? null : { low: box.low, high: box.high },
      dimension: d,
      horizon: m,
      paths: paths.length,
    }),
  );
  for (const p of paths) {
    if (!isArray(p) || p.length !== m + 1) throw new RangeError('Unequal grid path horizon');
    for (let t = 0; t < p.length; t++) {
      const a = p[t]!;
      if (!validPoint(a, d)) throw new RangeError('Invalid integer grid position');
      hash.update('\n' + JSON.stringify(a));
      if (t === 0) continue;
      const prev = p[t - 1]!;
      let moves = 0;
      for (let j = 0; j < d; j++) {
        const dx = BigInt(a[j]!) - BigInt(prev[j]!);
        if (dx < -1n || dx > 1n) throw new RangeError('Nonlocal grid move');
        if (dx !== 0n) moves++;
      }
      if (mode === 'axis-only' && moves > 1)
        throw new RangeError('Non-axis move in axis-only mode');
    }
  }
  // Add contributions at departure only, deduplicating simultaneous axes
  // that cross the same shifted boundary.
  function visit(lo: number, hi: number, record?: Array<{ path: number; step: number }>) {
    let count = 0n;
    for (let p = 0; p < paths.length; p++)
      for (let t = 1; t <= m; t++) {
        const a = paths[p]![t - 1]!,
          b = paths[p]![t]!;
        if (!inBox(a) || !inBox(b)) continue;
        const residues = new Set<number>();
        for (let j = 0; j < d; j++) {
          if (a[j] === b[j]) continue;
          const u = mod(BigInt(Math.min(a[j]!, b[j]!)), W);
          if (u >= lo && u < hi) residues.add(u);
        }
        count += BigInt(residues.size);
        if (record !== undefined && residues.size > 0) record.push({ path: p, step: t });
      }
    return count;
  }
  let lo = 0,
    hi = width;
  const total = visit(lo, hi);
  if (total > H) throw new Error('Grid crossing bound contradiction');
  const decisions: Array<{
    low: number;
    high: number;
    mid: number;
    leftTotal: string;
    turn: 'left' | 'right';
  }> = [];
  while (hi - lo > 1) {
    const mid = lo + Math.floor((hi - lo) / 2),
      left = visit(lo, mid);
    const takeLeft = W * left <= H * BigInt(mid - lo);
    decisions.push({
      low: lo,
      high: hi,
      mid,
      leftTotal: left.toString(),
      turn: takeLeft ? 'left' : 'right',
    });
    if (takeLeft) hi = mid;
    else lo = mid;
  }
  const crossings: Array<{ path: number; step: number }> = [];
  const chosen = visit(lo, hi, crossings);
  if (chosen > H / W || chosen !== BigInt(crossings.length))
    throw new Error('Canonical sparse shift contradiction');
  return {
    historyDigest: hash.digest('hex'),
    shift: lo,
    width,
    dimension: d,
    horizon: m,
    totalAcrossShifts: total.toString(),
    crossingBudget: (H / W).toString(),
    selectedCrossings: chosen.toString(),
    decisions,
    crossings,
    selectionRule: 'fixed-H-binary-left-on-inclusive-bound' as const,
  };
}

/** Exact finite listed-path interference ledger. Each endpoint key must name
 * the full basis configuration, not just the head position. Input integer
 * weights are scaled amplitudes already multiplied along the labelled path.
 * Neither completeness of the list nor unitarity is inferred from the data.
 */
export interface ListedGridHistory {
  readonly id: string;
  readonly endpoint: string;
  readonly positions: ReadonlyArray<readonly number[]>;
  readonly real: string;
  readonly imag: string;
}
export function sumCanonicalGridHistories(r: {
  readonly width: number;
  readonly mode: CanonicalGridCutRequest['mode'];
  readonly histories: readonly ListedGridHistory[];
  readonly amplitudeDenominator: string;
}) {
  const { width, mode, histories, amplitudeDenominator } = r;
  const integer = (s: string) => {
    if (typeof s !== 'string' || s.length > 128 || !/^-?(0|[1-9][0-9]*)$/.test(s))
      throw new RangeError('Invalid scaled history weight');
    return BigInt(s);
  };
  const denominator = integer(amplitudeDenominator);
  if (denominator <= 0n || !isArray(histories) || histories.length < 1 || histories.length > 1024)
    throw new RangeError('Invalid listed grid histories');
  const seen = new Set<string>(),
    groups = new Map<string, Map<number, { real: bigint; imag: bigint }>>();
  let horizon = -1,
    dimension = -1,
    work = 0;
  for (const h of histories) {
    if (
      typeof h.id !== 'string' ||
      h.id.length < 1 ||
      h.id.length > 256 ||
      seen.has(h.id) ||
      typeof h.endpoint !== 'string' ||
      h.endpoint.length < 1 ||
      h.endpoint.length > 1024
    )
      throw new RangeError('Duplicate labelled history or invalid endpoint identity');
    seen.add(h.id);
    if (!isArray(h.positions) || !isArray(h.positions[0]))
      throw new RangeError('Invalid history positions');
    if (horizon < 0) {
      horizon = h.positions.length - 1;
      dimension = h.positions[0]!.length;
    }
    if (horizon !== h.positions.length - 1 || dimension !== h.positions[0]!.length)
      throw new RangeError('Unmatched history horizon or dimension');
    work += (horizon + 1) * dimension * (Math.ceil(Math.log2(width)) + 1);
    if (work > 8_000_000) throw new RangeError('Listed history work budget exceeded');
    const shift = certifyCanonicalGridCut({ width, mode, paths: [h.positions] }).shift;
    const real = integer(h.real),
      imag = integer(h.imag);
    const group = groups.get(h.endpoint) ?? new Map<number, { real: bigint; imag: bigint }>();
    const a = group.get(shift) ?? { real: 0n, imag: 0n };
    group.set(shift, { real: a.real + real, imag: a.imag + imag });
    groups.set(h.endpoint, group);
  }
  let numerator = 0n,
    incorrectSeparateCutMass = 0n;
  const endpoints = [...groups.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([endpoint, cuts]) => {
      let real = 0n,
        imag = 0n;
      const byShift = [...cuts.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([shift, a]) => {
          real += a.real;
          imag += a.imag;
          incorrectSeparateCutMass += a.real * a.real + a.imag * a.imag;
          return { shift, real: a.real.toString(), imag: a.imag.toString() };
        });
      const mass = real * real + imag * imag;
      numerator += mass;
      return {
        endpoint,
        real: real.toString(),
        imag: imag.toString(),
        byShift,
        mass: mass.toString(),
      };
    });
  return {
    historyCount: histories.length,
    endpoints,
    scaledSquaredAmplitudeSum: numerator.toString(),
    squaredAmplitudeDenominator: (denominator * denominator).toString(),
    negativeControlSeparateCutMass: incorrectSeparateCutMass.toString(),
    evidenceScope: 'listed-histories-only' as const,
  };
}
