import { createHash } from 'node:crypto';
export type RbSquareQuarterTurn = 'x+' | 'x-' | 'y+' | 'y-' | 'vz+' | 'vz-';
export interface ExactRbStaticDetuningFilterRequest {
  readonly cliffords: ReadonlyArray<{
    readonly id: string;
    readonly pulses: readonly RbSquareQuarterTurn[];
  }>;
  readonly maximumWork: number;
}
type V = readonly [number, number, number];
type M = readonly [V, V, V];
const I: M = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  G: Record<RbSquareQuarterTurn, M> = {
    'x+': [
      [1, 0, 0],
      [0, 0, -1],
      [0, 1, 0],
    ],
    'x-': [
      [1, 0, 0],
      [0, 0, 1],
      [0, -1, 0],
    ],
    'y+': [
      [0, 0, 1],
      [0, 1, 0],
      [-1, 0, 0],
    ],
    'y-': [
      [0, 0, -1],
      [0, 1, 0],
      [1, 0, 0],
    ],
    'vz+': [
      [0, -1, 0],
      [1, 0, 0],
      [0, 0, 1],
    ],
    'vz-': [
      [0, 1, 0],
      [-1, 0, 0],
      [0, 0, 1],
    ],
  };
const pulseIntegral: Record<RbSquareQuarterTurn, V> = {
  'x+': [0, 1, 1],
  'x-': [0, -1, 1],
  'y+': [-1, 0, 1],
  'y-': [1, 0, 1],
  'vz+': [0, 0, 0],
  'vz-': [0, 0, 0],
};
const dot = (x: V, y: V) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2],
  row = (x: V, m: M): V => [
    x[0] * m[0][0] + x[1] * m[1][0] + x[2] * m[2][0],
    x[0] * m[0][1] + x[1] * m[1][1] + x[2] * m[2][1],
    x[0] * m[0][2] + x[1] * m[1][2] + x[2] * m[2][2],
  ],
  mul = (a: M, b: M): M => [row(a[0], b), row(a[1], b), row(a[2], b)],
  add = (x: V, y: V): V => [x[0] + y[0], x[1] + y[1], x[2] + y[2]],
  transpose = (x: M): M => [
    [x[0][0], x[1][0], x[2][0]],
    [x[0][1], x[1][1], x[2][1]],
    [x[0][2], x[1][2], x[2][2]],
  ];
const gcd = (x: bigint, y: bigint): bigint => {
    x = x < 0n ? -x : x;
    while (y !== 0n) [x, y] = [y, x % y];
    return x;
  },
  ratio = (n: bigint, d: bigint) => {
    const g = gcd(n, d);
    return { numerator: String(n / g), denominator: String(d / g) };
  };
/** Static f=0 leading order RB filter, normalized by (2 tau/pi)^2
 * for common-duration physical square +/-pi/2 pulses. Virtual Z
 * quarter turns are explicitly zero-duration ideal frame operations.
 * Requires the complete 24 distinct single-qubit Clifford rotations. */
export function certifyExactRbStaticDetuningFilter(input: ExactRbStaticDetuningFilterRequest) {
  const r = structuredClone(input),
    scope = 'exact-declared-square-quarter-turn-uniform-Clifford-RB-static-leading-filter' as const;
  if (
    !Number.isSafeInteger(r.maximumWork) ||
    r.maximumWork < 1 ||
    r.maximumWork > 10000000 ||
    r.cliffords.length !== 24 ||
    r.cliffords.some(
      (x) =>
        typeof x.id !== 'string' ||
        !x.id.trim() ||
        x.pulses.length > 128 ||
        x.pulses.some((p) => !Object.hasOwn(G, p)),
    ) ||
    new Set(r.cliffords.map((x) => x.id)).size !== 24
  )
    throw new RangeError('Original RB compilation must contain 24 bounded Clifford pulse words');
  const total = r.cliffords.reduce((s, x) => s + x.pulses.length, 0),
    work = total * 24 + 24 * 24 * 9;
  if (work > r.maximumWork)
    return { status: 'RB-static-filter-work-withheld' as const, scope, certificate: null };
  const endpoints = new Set<string>(),
    physicalAxes = new Set<RbSquareQuarterTurn>();
  let sumY: V = [0, 0, 0],
    sumU: V = [0, 0, 0],
    sq = 0,
    totalPhysical = 0,
    totalVirtual = 0;
  const rows = r.cliffords.map((c) => {
    let p = I,
      y: V = [0, 0, 0],
      physicalPulses = 0;
    for (const g of c.pulses) {
      y = add(y, row(pulseIntegral[g], p));
      p = mul(G[g], p);
      if (g.startsWith('v')) totalVirtual++;
      else {
        physicalAxes.add(g);
        physicalPulses++;
        totalPhysical++;
      }
    }
    const key = JSON.stringify(p);
    if (endpoints.has(key)) throw new RangeError('Original RB Clifford endpoints duplicate');
    endpoints.add(key);
    sumY = add(sumY, y);
    sumU = add(sumU, row(y, transpose(p)));
    sq += dot(y, y);
    return { id: c.id, endpoint: p, scaledIntegral: y, physicalPulses };
  });
  const single = 24n * BigInt(sq),
    cross = 2n * BigInt(dot(sumU, sumY)),
    combined = single + cross;
  if (combined < 0n) throw new Error('Exact static RB filter violates nonnegativity');
  const certificate = {
    rows,
    requiredWork: work,
    physicalAxes: [...physicalAxes].sort(),
    totalVirtualQuarterTurns: totalVirtual,
    meanPhysicalPulses: ratio(BigInt(totalPhysical), 24n),
    singleCliffordScaledFilter: ratio(single, 576n),
    adjacentCrossScaledFilter: ratio(cross, 576n),
    asymptoticScaledStaticFilter: ratio(combined, 576n),
    leadingStaticDetuningCanceled: combined === 0n,
    scale: 'multiply-by-(2*common-physical-pulse-duration/pi)^2' as const,
    weakStaticLeadingOrderOnly: true as const,
    finiteFrequencyOrPhysicalNoiseCalibrationEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'certified-exact-RB-static-detuning-filter' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
