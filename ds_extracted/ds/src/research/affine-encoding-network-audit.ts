import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
import {
  certifyAffineEncodingWalshObstruction,
  type AffineEncodingWalshObstructionRequest,
} from './affine-encoding-walsh-obstruction.js';
import { verifyAffineEncodingWalshObstruction } from './affine-encoding-walsh-obstruction-replay.js';
export interface AffineEncodingNetworkAuditRequest {
  readonly target: AffineEncodingWalshObstructionRequest;
  readonly inputEncoding: ReadonlyArray<readonly GaussianRationalInput[]>;
  /** Fixed complex field map (output rows, input columns), no postselection or nonlinear readout. */
  readonly matrix: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly offset: readonly GaussianRationalInput[];
  readonly maximumAggregateWork: number;
  readonly maximumIndependentWork: number;
}
export function auditAffineEncodingNetwork(input: AffineEncodingNetworkAuditRequest) {
  const r = structuredClone(input),
    scope =
      'declared-complete-classical-field-affine-network-source-degree-and-target-error-audit' as const;
  const t = r.target,
    n = 2 ** t.inputBits,
    d = t.targets[0]?.length ?? 0,
    m = r.inputEncoding[0]?.length ?? 0;
  const safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
  if (
    !safe(t.inputBits, 1, 12) ||
    !safe(m, 1, 32) ||
    !safe(d, 1, 32) ||
    r.inputEncoding.length !== n ||
    r.inputEncoding.some((x) => x.length !== m) ||
    r.matrix.length !== d ||
    r.matrix.some((x) => x.length !== m) ||
    r.offset.length !== d ||
    !safe(r.maximumAggregateWork, 1, 10000000) ||
    !safe(r.maximumIndependentWork, 1, 100000000)
  )
    throw new RangeError('Invalid declared fixed affine network audit');
  const baseWork = n * (m + d) * (2 * t.inputBits + 8),
    actualWork = n * d * (m + 4),
    requiredWork = baseWork + actualWork;
  const requiredIndependentWork = (2 * n * n + 8 * n) * (d + m);
  if (requiredWork > r.maximumAggregateWork || requiredIndependentWork > r.maximumIndependentWork)
    return { status: 'aggregate-affine-audit-work-withheld' as const, scope, certificate: null };
  const source = { ...t, targets: r.inputEncoding },
    sourceProof = certifyAffineEncodingWalshObstruction(source),
    targetProof = certifyAffineEncodingWalshObstruction(t);
  const sourceReplay = verifyAffineEncodingWalshObstruction(
      source,
      sourceProof,
      r.maximumIndependentWork,
    ),
    targetReplay = verifyAffineEncodingWalshObstruction(t, targetProof, r.maximumIndependentWork);
  if (!sourceReplay.certificate || !targetReplay.certificate)
    return { status: 'source-or-target-Walsh-proof-withheld' as const, scope, certificate: null };
  if (!sourceReplay.certificate.exactTargetInDegreeClass)
    return { status: 'declared-input-encoding-degree-violated' as const, scope, certificate: null };
  const a = boundedComplexRational(t.maxRationalBits),
    matrix = r.matrix.map((row) => row.map(a.pc)),
    offset = r.offset.map(a.pc),
    target = t.targets.map((row) => row.map(a.pc));
  const outputs = r.inputEncoding.map((row) => {
    const x = row.map(a.pc);
    return matrix.map((line, j) =>
      line.reduce((sum, v, k) => a.cadd(sum, a.cmul(v, x[k]!)), offset[j]!),
    );
  });
  const perWord = outputs.map((row, i) =>
    a.normV(row.map((v, j) => a.cadd(v, a.cscale(target[i]![j]!, -1n)))),
  );
  const mean = a.scale(perWord.reduce(a.add, a.f(0n)), 1n, BigInt(n)),
    worst = perWord.reduce((x, y) => (a.sub(x, y).n >= 0n ? x : y), a.f(0n));
  const lower = targetReplay.certificate.minimumUniformMeanSquaredError,
    bound = a.f(BigInt(lower.numerator), BigInt(lower.denominator));
  if (a.sub(mean, bound).n < 0n)
    throw new Error('Declared affine network contradicts exact degree obstruction');
  return {
    status: 'audited-declared-affine-network' as const,
    scope,
    certificate: {
      sourceProof,
      targetProof,
      sourceReplay,
      targetReplay,
      outputs: outputs.map((row) => row.map(a.serialize)),
      perWordSquaredErrors: perWord.map(serializeSignedRational),
      uniformMeanSquaredError: serializeSignedRational(mean),
      worstCaseSquaredError: serializeSignedRational(worst),
      minimumDegreeClassMeanSquaredError: lower,
      excessOverDegreeClassOptimum: serializeSignedRational(a.sub(mean, bound)),
      requiredWork,
      requiredIndependentWork,
      physicalNetworkRealizabilityEstablished: false as const,
      quantumStateErrorBoundEstablished: false as const,
    },
  };
}
