import {
  boundedComplexRational,
  type GaussianRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyComplexDephasingSdp } from './complex-dephasing-sdp-certificate-replay.js';
import type {
  ComplexDephasingSdpWitnessSearchRequest,
  searchComplexDephasingSdpWitnesses,
} from './complex-dephasing-sdp-witness-search.js';

export type ComplexDephasingSdpWitnessSearchReport = ReturnType<
  typeof searchComplexDephasingSdpWitnesses
>;

/** Replay the admitted SDP and independently enumerate the declared primal
 * candidate prefix using upper-triangle objectives. Dual search telemetry is
 * bounded but not a transcript: optimality follows only from the verified
 * final feasible dual and its zero primal-dual gap, not that telemetry. */
export function verifyComplexDephasingSdpWitnessSearch(
  input: ComplexDephasingSdpWitnessSearchRequest,
  claimed: ComplexDephasingSdpWitnessSearchReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    d = r.weightedCorrelation.length,
    b = r.maxIntegerBits;
  const safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(d, 2, 8) ||
    (d & (d - 1)) !== 0 ||
    !safe(b, 1, 4096) ||
    r.weightedCorrelation.some((row) => row.length !== d) ||
    !safe(r.dyadicDualBits, 0, 24) ||
    !safe(r.maxPrimalPhaseAssignments, 1, 65536) ||
    !safe(r.maxDualPsdChecks, 1, 10000)
  )
    throw new RangeError('Invalid bounded dephasing witness search replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    req = c.sdpRequest,
    A = boundedComplexRational(b),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    same = (x: GaussianRational, y: GaussianRational) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    required = 4 ** (d - 1),
    count = Math.min(required, r.maxPrimalPhaseAssignments);
  try {
    if (
      req.maxIntegerBits !== b ||
      JSON.stringify(req.weightedCorrelation) !== JSON.stringify(r.weightedCorrelation) ||
      c.phaseAssignmentsEvaluated !== count ||
      c.phaseMenuComplete !== (count === required) ||
      !safe(c.dualPsdChecks, 1, r.maxDualPsdChecks) ||
      typeof c.dualSearchBudgetExhausted !== 'boolean' ||
      (c.dualSearchBudgetExhausted && c.dualPsdChecks !== r.maxDualPsdChecks) ||
      !Object.is(c.hardwareRecoveryExecuted, false)
    )
      return mismatch('input or bounded telemetry differs');
    const replay = verifyComplexDephasingSdp(req, c.sdpProof);
    if (
      !replay.certificate ||
      JSON.stringify(replay) !== JSON.stringify(c.independentReplay) ||
      JSON.stringify(c.exactOptimum) !== JSON.stringify(replay.certificate.exactOptimum) ||
      c.unrestrictedOptimumEstablished !==
        replay.certificate.unrestrictedCellRecoveryOptimalityEstablished ||
      p.status !==
        (replay.certificate.exactOptimum
          ? 'certified-searched-complex-dephasing-SDP-optimum'
          : 'certified-searched-complex-dephasing-SDP-bracket')
    )
      return mismatch('final SDP admission or scope differs');
    const B = r.weightedCorrelation.map((row) => row.map(A.pc)),
      q = B[0]![0]!.re,
      X = req.primalCorrelation.map((row) => row.map(A.pc)),
      grid = 1n << BigInt(r.dyadicDualBits);
    const dyadic = req.dualDiagonal.every((y) => {
      const a = A.pc({
        realNumerator: y.numerator,
        imaginaryNumerator: 0,
        denominator: y.denominator,
      }).re;
      return a.n >= 0n && (a.n * grid) % a.d === 0n;
    });
    if (!dyadic) return mismatch('dual not on declared nonnegative dyadic grid');
    const objective = (matrix: ReadonlyArray<readonly GaussianRational[]>) => {
      let sum = A.scale(q, BigInt(d));
      for (let i = 0; i < d; i++)
        for (let j = i + 1; j < d; j++)
          sum = A.add(sum, A.scale(A.cmul(B[i]![j]!, A.conj(matrix[i]![j]!)).re, 2n));
      return sum;
    };
    let expected = Array.from({ length: d }, (_, i) =>
        Array.from({ length: d }, (_, j) => (i === j ? A.one : A.zero)),
      ),
      best = objective(expected),
      method = 'identity';
    function consider(matrix: GaussianRational[][], label: string) {
      const value = objective(matrix);
      if (cmp(value, best) > 0n) {
        best = value;
        expected = matrix;
        method = label;
      }
    }
    if (q.n > 0n)
      consider(
        B.map((row) => row.map((x) => A.cscale(x, q.d, q.n))),
        'normalized-input-correlation',
      );
    const iv = A.pc({ realNumerator: 0, imaginaryNumerator: 1, denominator: 1 }),
      phases = [A.one, iv, A.cscale(A.one, -1n), A.conj(iv)];
    // Base-four digit arithmetic independently reconstructs each phase prefix.
    for (let k = 0; k < count; k++) {
      const v = Array.from(
        { length: d },
        (_, j) => phases[j === 0 ? 0 : Math.floor(k / 4 ** (j - 1)) % 4]!,
      );
      consider(
        v.map((a) => v.map((z) => A.cmul(a, A.conj(z)))),
        'quadrature-phase-menu',
      );
    }
    if (
      c.selectedPrimalMethod !== method ||
      X.some((row, i) => row.some((x, j) => !same(x, expected[i]![j]!)))
    )
      return mismatch('primal candidate prefix winner differs');
    return {
      status: 'verified-complex-dephasing-SDP-search-admission' as const,
      certificate: {
        phaseAssignmentsIndependentlyReplayed: count,
        phaseMenuComplete: count === required,
        selectedPrimalMethod: method,
        exactOptimum: replay.certificate.exactOptimum,
        primalFidelity: replay.certificate.primalFidelity,
        dualFidelityUpperBound: replay.certificate.dualFidelityUpperBound,
        dualSearchTraceIndependentlyReplayed: false as const,
        unrestrictedCellRecoveryOptimalityEstablished:
          replay.certificate.unrestrictedCellRecoveryOptimalityEstablished,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'dephasing-search-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
