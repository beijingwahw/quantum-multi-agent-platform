import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
  type GaussianRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { certifyExactHermitianPsdFactor } from './exact-hermitian-psd-factor.js';
import { verifyExactHermitianPsdFactor } from './exact-hermitian-psd-factor-replay.js';
import { certifyComplexDephasingSdp } from './complex-dephasing-sdp-certificate.js';
import { verifyComplexDephasingSdp } from './complex-dephasing-sdp-certificate-replay.js';
export interface ComplexDephasingSdpWitnessSearchRequest {
  readonly weightedCorrelation: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly dyadicDualBits: number;
  readonly maxPrimalPhaseAssignments: number;
  readonly maxDualPsdChecks: number;
  readonly maxIntegerBits: number;
}
/** Produce exact feasible SDP witnesses without a numerical solver.
 * Compare identity, normalized input Gram and all budgeted quadrature
 * phase vectors. Start a diagonally dominant dual, tighten connected
 * component and individual coordinates on a dyadic grid, accepting
 * each replacement only after exact PSD replay. Optimality requires
 * a zero independently verified primal-dual gap. */
export function searchComplexDephasingSdpWitnesses(input: ComplexDephasingSdpWitnessSearchRequest) {
  const r = structuredClone(input),
    d = r.weightedCorrelation.length,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(d, 2, 8) ||
    (d & (d - 1)) !== 0 ||
    !safe(b, 1, 4096) ||
    r.weightedCorrelation.some((row) => row.length !== d) ||
    !safe(r.dyadicDualBits, 0, 24) ||
    !safe(r.maxPrimalPhaseAssignments, 1, 65536) ||
    !safe(r.maxDualPsdChecks, 1, 10000)
  )
    throw new RangeError('Invalid bounded dephasing witness search');
  const scope = 'finite-complex-dephasing-SDP-witness-search-exact-admission' as const,
    A = boundedComplexRational(b),
    eq = (x: GaussianRational, y: GaussianRational) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    zero = (x: GaussianRational) => x.re.n === 0n && x.im.n === 0n,
    unit = 1n << BigInt(r.dyadicDualBits),
    ser = (M: ReadonlyArray<readonly GaussianRational[]>) => M.map((row) => row.map(A.serialize));
  try {
    const B = r.weightedCorrelation.map((row) => row.map(A.pc)),
      q = B[0]![0]!,
      Breq = { matrix: r.weightedCorrelation, maxIntegerBits: b },
      Bproof = certifyExactHermitianPsdFactor(Breq);
    if (
      !verifyExactHermitianPsdFactor(Breq, Bproof).certificate ||
      q.im.n !== 0n ||
      q.re.n < 0n ||
      q.re.n > q.re.d ||
      B.some((row, i) => !eq(row[i]!, q))
    )
      return { status: 'dephasing-search-input-PSD-withheld' as const, scope, certificate: null };
    const value = (X: ReadonlyArray<readonly GaussianRational[]>) =>
        B.reduce(
          (z, row, i) => row.reduce((s, x, j) => A.add(s, A.cmul(x, X[j]![i]!).re), z),
          A.f(0n),
        ),
      I = Array.from({ length: d }, (_, i) =>
        Array.from({ length: d }, (_, j) => (i === j ? A.one : A.zero)),
      );
    let best = I,
      bestValue = value(I),
      bestMethod = 'identity';
    if (q.re.n > 0n) {
      const X = B.map((row) => row.map((v) => A.cscale(v, q.re.d, q.re.n))),
        v = value(X);
      if (cmp(v, bestValue) > 0n) {
        best = X;
        bestValue = v;
        bestMethod = 'normalized-input-correlation';
      }
    }
    const phases = [
        A.one,
        A.pc({ realNumerator: 0, imaginaryNumerator: 1, denominator: 1 }),
        A.cscale(A.one, -1n),
        A.pc({ realNumerator: 0, imaginaryNumerator: -1, denominator: 1 }),
      ],
      required = 4 ** (d - 1),
      count = Math.min(required, r.maxPrimalPhaseAssignments);
    for (let i = 0; i < count; i++) {
      let k = i;
      const v = Array.from({ length: d }, (_, j) => {
          if (j === 0) return phases[0]!;
          const x = phases[k % 4]!;
          k = Math.floor(k / 4);
          return x;
        }),
        X = v.map((a) => v.map((x) => A.cmul(a, A.conj(x)))),
        obj = value(X);
      if (cmp(obj, bestValue) > 0n) {
        best = X;
        bestValue = obj;
        bestMethod = 'quadrature-phase-menu';
      }
    }
    function ceilMagnitude(x: GaussianRational) {
      const n = A.norm(x),
        target = n.n * unit * unit;
      let lo = 0n,
        hi = 1n;
      while (hi * hi * n.d < target) hi *= 2n;
      while (lo < hi) {
        const mid = (lo + hi) >> 1n;
        if (mid * mid * n.d >= target) hi = mid;
        else lo = mid + 1n;
      }
      return lo;
    }
    let dual = B.map((row) => row.reduce((s, x) => s + ceilMagnitude(x), 0n)),
      checks = 0,
      exhausted = false;
    function valid(y: readonly bigint[]) {
      if (checks === r.maxDualPsdChecks) {
        exhausted = true;
        return false;
      }
      checks++;
      const slack = B.map((row, i) =>
          row.map((x, j) =>
            A.cadd(A.cscale(x, -1n), i === j ? A.cscale(A.one, y[i]!, unit) : A.zero),
          ),
        ),
        req = { matrix: ser(slack), maxIntegerBits: b },
        p = certifyExactHermitianPsdFactor(req);
      return verifyExactHermitianPsdFactor(req, p).certificate !== null;
    }
    if (!valid(dual))
      return {
        status: 'dephasing-search-initial-dual-withheld' as const,
        scope,
        certificate: null,
      };
    const visited = new Set<number>(),
      groups: number[][] = [];
    for (let i = 0; i < d; i++) {
      if (visited.has(i)) continue;
      visited.add(i);
      const group = [i];
      for (const j of group)
        for (let k = 0; k < d; k++)
          if (!zero(B[j]![k]!) && !visited.has(k)) {
            visited.add(k);
            group.push(k);
          }
      groups.push(group);
    }
    for (const j of Array.from({ length: d }, (_, i) => i)) groups.push([j]);
    // One component pass and one coordinate pass. Every accepted trial is verified.
    for (const group of groups) {
      if (Object.is(exhausted, true)) break;
      const limit = group.reduce((s, i) => (dual[i]! < s ? dual[i]! : s), dual[group[0]!]!);
      let lo = 0n,
        hi = limit;
      while (lo < hi) {
        const mid = (lo + hi + 1n) >> 1n,
          trial = dual.map((x, i) => (group.includes(i) ? x - mid : x));
        if (valid(trial)) lo = mid;
        else hi = mid - 1n;
        if (Object.is(exhausted, true)) break;
      }
      dual = dual.map((x, i) => (group.includes(i) ? x - lo : x));
    }
    const req = {
        weightedCorrelation: r.weightedCorrelation,
        primalCorrelation: ser(best),
        dualDiagonal: dual.map((x) => serializeSignedRational(A.f(x, unit))),
        maxIntegerBits: b,
      },
      proof = certifyComplexDephasingSdp(req),
      replay = verifyComplexDephasingSdp(req, proof);
    if (!replay.certificate)
      return {
        status: 'dephasing-search-final-witness-replay-withheld' as const,
        scope,
        certificate: null,
      };
    return {
      status: replay.certificate.exactOptimum
        ? ('certified-searched-complex-dephasing-SDP-optimum' as const)
        : ('certified-searched-complex-dephasing-SDP-bracket' as const),
      scope,
      certificate: {
        selectedPrimalMethod: bestMethod,
        phaseAssignmentsEvaluated: count,
        phaseMenuComplete: count === required,
        dualPsdChecks: checks,
        dualSearchBudgetExhausted: exhausted,
        sdpRequest: req,
        sdpProof: proof,
        independentReplay: replay,
        exactOptimum: replay.certificate.exactOptimum,
        unrestrictedOptimumEstablished:
          replay.certificate.unrestrictedCellRecoveryOptimalityEstablished,
        hardwareRecoveryExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'dephasing-witness-search-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
