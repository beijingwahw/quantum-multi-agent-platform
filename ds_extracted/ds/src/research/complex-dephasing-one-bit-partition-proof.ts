import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
  type SignedRational,
} from './bounded-complex-rational.js';
import { certifyExactHermitianPsdFactor } from './exact-hermitian-psd-factor.js';
import { verifyExactHermitianPsdFactor } from './exact-hermitian-psd-factor-replay.js';
import {
  certifyComplexDephasingSdp,
  type ComplexDephasingSdpCertificateRequest,
} from './complex-dephasing-sdp-certificate.js';
import { verifyComplexDephasingSdp } from './complex-dephasing-sdp-certificate-replay.js';
export interface ComplexDephasingOneBitPartitionProofRequest {
  readonly labels: ReadonlyArray<{
    readonly id: string;
    readonly weightedCorrelation: ReadonlyArray<readonly GaussianRationalInput[]>;
  }>;
  /** Masks put label zero in cell zero (unlabeled partitions); 0 is one cell. */
  readonly candidates: ReadonlyArray<{
    readonly mask: number;
    readonly cells: ReadonlyArray<{
      readonly primalCorrelation: ComplexDephasingSdpCertificateRequest['primalCorrelation'];
      readonly dualDiagonal: ComplexDephasingSdpCertificateRequest['dualDiagonal'];
    }>;
  }>;
  readonly maxPartitions: number;
  readonly maxIntegerBits: number;
}
/** Complete finite one-bit communication partition proof using complex
 * cell SDP primal/dual witnesses. Independent exact replays yield a valid
 * lower/upper envelope on every partition and certify the global optimum
 * only when the best feasible lower touches the complete upper envelope. */
export function certifyComplexDephasingOneBitPartition(
  input: ComplexDephasingOneBitPartitionProofRequest,
) {
  const r = structuredClone(input),
    m = r.labels.length,
    d = r.labels[0]?.weightedCorrelation.length ?? 0,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(m, 1, 10) ||
    !safe(d, 2, 16) ||
    (d & (d - 1)) !== 0 ||
    !safe(b, 1, 4096) ||
    !safe(r.maxPartitions, 1, 512) ||
    new Set(r.labels.map((x) => x.id)).size !== m ||
    r.labels.some(
      (x) =>
        typeof x.id !== 'string' ||
        !x.id.trim() ||
        x.weightedCorrelation.length !== d ||
        x.weightedCorrelation.some((row) => row.length !== d),
    )
  )
    throw new RangeError('Invalid bounded dephasing partition proof');
  const scope = 'complete-finite-one-bit-complex-dephasing-partition-primal-dual-envelope' as const,
    required = 2 ** (m - 1);
  if (required > r.maxPartitions)
    return {
      status: 'complex-dephasing-partition-budget-exhausted' as const,
      scope,
      certificate: null,
    };
  const A = boundedComplexRational(b),
    f = (v: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: v.numerator, imaginaryNumerator: '0', denominator: v.denominator }).re,
    cmp = (a: SignedRational, x: SignedRational) => a.n * x.d - x.n * a.d,
    eq = (a: ReturnType<typeof A.pc>, x: ReturnType<typeof A.pc>) =>
      a.re.n === x.re.n && a.re.d === x.re.d && a.im.n === x.im.n && a.im.d === x.im.d;
  try {
    const matrices = r.labels.map((x) => x.weightedCorrelation.map((row) => row.map(A.pc))),
      labelProofs = [],
      one = A.f(1n);
    let q = A.f(0n);
    for (const [i, M] of matrices.entries()) {
      const w = M[0]![0]!;
      if (w.im.n !== 0n || w.re.n < 0n || w.re.n > w.re.d || M.some((row, j) => !eq(row[j]!, w)))
        return { status: 'partition-label-weight-invalid' as const, scope, certificate: null };
      const req = { matrix: r.labels[i]!.weightedCorrelation, maxIntegerBits: b },
        proof = certifyExactHermitianPsdFactor(req),
        replay = verifyExactHermitianPsdFactor(req, proof);
      if (!replay.certificate)
        return { status: 'partition-label-PSD-proof-withheld' as const, scope, certificate: null };
      labelProofs.push(proof);
      q = A.add(q, w.re);
    }
    if (cmp(q, one) !== 0n)
      return {
        status: 'partition-label-weights-not-normalized' as const,
        scope,
        certificate: null,
      };
    const map = new Map(r.candidates.map((x) => [x.mask, x]));
    if (map.size !== required || r.candidates.length !== required)
      return {
        status: 'partition-candidate-proof-menu-incomplete' as const,
        scope,
        certificate: null,
      };
    const rows = [];
    let bestLower: SignedRational | null = null,
      globalUpper: SignedRational | null = null,
      bestMask: number | null = null;
    for (let k = 0; k < required; k++) {
      const mask = 2 * k,
        menu = map.get(mask),
        cells = mask === 0 ? 1 : 2;
      if (menu?.cells.length !== cells)
        return {
          status: 'partition-candidate-proof-menu-incomplete' as const,
          scope,
          certificate: null,
        };
      const proofRows = [];
      let lo = A.f(0n),
        hi = A.f(0n);
      for (let j = 0; j < cells; j++) {
        const ids = Array.from({ length: m }, (_, i) => i).filter((i) => ((mask >> i) & 1) === j),
          group = Array.from({ length: d }, (_, a) =>
            Array.from({ length: d }, (_, z) =>
              ids.reduce((s, i) => A.cadd(s, matrices[i]![a]![z]!), A.zero),
            ),
          ),
          opt = menu.cells[j]!,
          req = {
            weightedCorrelation: group.map((row) => row.map(A.serialize)),
            primalCorrelation: opt.primalCorrelation,
            dualDiagonal: opt.dualDiagonal,
            maxIntegerBits: b,
          },
          proof = certifyComplexDephasingSdp(req),
          replay = verifyComplexDephasingSdp(req, proof);
        if (!replay.certificate)
          return { status: 'partition-cell-SDP-proof-withheld' as const, scope, certificate: null };
        lo = A.add(lo, f(replay.certificate.primalFidelity));
        hi = A.add(hi, f(replay.certificate.dualFidelityUpperBound));
        proofRows.push({ labelIds: ids.map((i) => r.labels[i]!.id), proof });
      }
      if (bestLower === null || cmp(lo, bestLower) > 0n) {
        bestLower = lo;
        bestMask = mask;
      }
      if (globalUpper === null || cmp(hi, globalUpper) > 0n) globalUpper = hi;
      rows.push({
        mask,
        cells: proofRows,
        lower: serializeSignedRational(lo),
        upper: serializeSignedRational(hi),
      });
    }
    if (
      bestLower === null ||
      globalUpper === null ||
      bestMask === null ||
      cmp(bestLower, globalUpper) > 0n
    )
      throw new Error('Complete partition envelope invariant');
    const exact = cmp(bestLower, globalUpper) === 0n;
    return {
      status: exact
        ? ('certified-optimal-complex-dephasing-one-bit-partition' as const)
        : ('certified-complex-dephasing-one-bit-partition-bracket' as const),
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(JSON.stringify([r, labelProofs, rows, bestMask]))
          .digest('hex'),
        labels: m,
        partitionCount: required,
        labelProofs,
        rows,
        selectedMask: bestMask,
        bestFidelityLowerBound: serializeSignedRational(bestLower),
        globalFidelityUpperBound: serializeSignedRational(globalUpper),
        exactGlobalOptimum: exact ? serializeSignedRational(bestLower) : null,
        completeOneBitPartitionOptimalityEstablished: exact,
        hardwareRecoveryExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return { status: 'partition-integer-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
