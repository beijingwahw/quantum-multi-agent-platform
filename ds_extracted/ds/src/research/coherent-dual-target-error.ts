import { createHash } from 'node:crypto';
/** Finite ideal CNOT/CNOTNOT trace with declared coherent XX errors after native dual gates.
 * CNOT conjugation maps X strings to X strings, permitting exact coherent and twirled references. */
export interface CoherentDualTargetErrorRequest {
  readonly contextId: string;
  readonly qubits: number;
  readonly gates: ReadonlyArray<{
    readonly id: string;
    readonly control: number;
    readonly targets: readonly number[];
    readonly mixedTargetXX?: {
      readonly cosHalfNumerator: number;
      readonly sinHalfNumerator: number;
      readonly denominator: number;
    };
  }>;
  readonly maxTerms: number;
  readonly maxWork: number;
  readonly maxIntegerBits: number;
}
type C = { re: bigint; im: bigint };
const abs = (n: bigint) => (n < 0n ? -n : n);
const nonneg = (n: number) => Number.isSafeInteger(n) && n >= 0;
const pos = (n: number) => nonneg(n) && n > 0;
const isArray = (x: unknown): boolean => Array.isArray(x);
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function ratio(n: bigint, d: bigint) {
  const g = gcd(n, d);
  return { numerator: (n / g).toString(), denominator: (d / g).toString() };
}
export function evaluateCoherentDualTargetError(r: CoherentDualTargetErrorRequest) {
  const n = r.qubits;
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !pos(n) ||
    n > 128 ||
    !isArray(r.gates) ||
    r.gates.length > 4096 ||
    !pos(r.maxTerms) ||
    r.maxTerms > 100000 ||
    !pos(r.maxWork) ||
    r.maxWork > 10000000 ||
    !pos(r.maxIntegerBits) ||
    r.maxIntegerBits > 65536
  )
    throw new RangeError('Invalid bounded dual error trace');
  let work = 0;
  const check = (x: bigint) => {
    if (abs(x).toString(2).length > r.maxIntegerBits)
      throw new RangeError('Dual coherent integer budget exhausted');
    return x;
  };
  const charge = () => {
    if (work === r.maxWork) throw new RangeError('Dual coherent work exhausted');
    work++;
  };
  const bit = (q: number) => 1n << BigInt(q),
    wire = (q: number) => nonneg(q) && q < n;
  const ids = new Set<string>();
  let den = 1n,
    amps = new Map<bigint, C>([[0n, { re: 1n, im: 0n }]]),
    twirl = new Map<bigint, bigint>([[0n, 1n]]);
  let peak = 1,
    rotations = 0;
  function aPut(m: Map<bigint, C>, k: bigint, v: C) {
    const old = m.get(k);
    const re = check((old?.re ?? 0n) + v.re),
      im = check((old?.im ?? 0n) + v.im);
    if (re === 0n && im === 0n) m.delete(k);
    else {
      if (!m.has(k) && m.size === r.maxTerms)
        throw new RangeError('Dual coherent term cap exceeded');
      m.set(k, { re, im });
    }
  }
  function pPut(m: Map<bigint, bigint>, k: bigint, v: bigint) {
    const sum = check((m.get(k) ?? 0n) + v);
    if (sum !== 0n) {
      if (!m.has(k) && m.size === r.maxTerms)
        throw new RangeError('Dual twirled term cap exceeded');
      m.set(k, sum);
    }
  }
  for (const g of r.gates) {
    const raw: unknown = g;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      typeof g.id !== 'string' ||
      !g.id.trim() ||
      ids.has(g.id) ||
      !wire(g.control) ||
      !isArray(g.targets) ||
      g.targets.length < 1 ||
      g.targets.length > 2 ||
      !g.targets.every(wire) ||
      g.targets.includes(g.control) ||
      new Set(g.targets).size !== g.targets.length
    )
      throw new RangeError('Invalid dual coherent gate');
    ids.add(g.id);
    const targetMask = g.targets.reduce((a, q) => a | bit(q), 0n),
      control = bit(g.control),
      perm = (x: bigint) => ((x & control) !== 0n ? x ^ targetMask : x);
    const e = g.mixedTargetXX;
    if (e === undefined) {
      amps = new Map(
        [...amps].map(([x, a]) => {
          charge();
          return [perm(x), a];
        }),
      );
      twirl = new Map(
        [...twirl].map(([x, p]) => {
          charge();
          return [perm(x), p];
        }),
      );
      continue;
    }
    const rawE: unknown = e;
    if (
      rawE === null ||
      typeof rawE !== 'object' ||
      g.targets.length !== 2 ||
      !Number.isSafeInteger(e.cosHalfNumerator) ||
      !Number.isSafeInteger(e.sinHalfNumerator) ||
      !pos(e.denominator)
    )
      throw new RangeError('Invalid declared dual XX rotation');
    const c = BigInt(e.cosHalfNumerator),
      s = BigInt(e.sinHalfNumerator),
      d = BigInt(e.denominator);
    if (c * c + s * s !== d * d) throw new RangeError('Dual XX half-angle is not exactly unitary');
    rotations++;
    den = check(den * d);
    const ap = new Map<bigint, C>(),
      tp = new Map<bigint, bigint>();
    for (const [x, a] of amps) {
      charge();
      const k = perm(x);
      aPut(ap, k, { re: check(c * a.re), im: check(c * a.im) });
      aPut(ap, k ^ targetMask, { re: check(s * a.im), im: check(-s * a.re) });
    }
    for (const [x, p] of twirl) {
      charge();
      const k = perm(x);
      pPut(tp, k, check(c * c * p));
      pPut(tp, k ^ targetMask, check(s * s * p));
    }
    amps = ap;
    twirl = tp;
    peak = Math.max(peak, amps.size, twirl.size);
  }
  const den2 = check(den * den),
    masks = [...new Set([...amps.keys(), ...twirl.keys()])].sort((a, b) =>
      a < b ? -1 : a > b ? 1 : 0,
    );
  let aSum = 0n,
    pSum = 0n,
    aZero = 0n,
    pZero = 0n;
  const distribution = masks.map((x) => {
    charge();
    const z = amps.get(x),
      a = z === undefined ? 0n : check(z.re * z.re + z.im * z.im),
      p = twirl.get(x) ?? 0n;
    aSum += a;
    pSum += p;
    if (x === 0n) {
      aZero = a;
      pZero = p;
    }
    return {
      errorMask: x.toString(16),
      coherentProbability: ratio(a, den2),
      independentTwirledProbability: ratio(p, den2),
    };
  });
  if (aSum !== den2 || pSum !== den2)
    throw new Error('Dual coherent probability conservation failed');
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    rotations,
    work,
    peakTerms: peak,
    distribution,
    coherentNonidentityProbability: ratio(den2 - aZero, den2),
    independentTwirledNonidentityProbability: ratio(den2 - pZero, den2),
    scope: 'declared-ideal-cnot-trace-exact-x-rotation-model' as const,
    measuredHardwareRisk: false as const,
  };
}
