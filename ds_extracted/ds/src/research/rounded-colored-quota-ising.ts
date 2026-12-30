import { createHash } from 'node:crypto';
import { exactBinary64Units, roundExactBinary64Units } from '../utils/exact-binary64.js';
import {
  compileExactColoredQuotaQubo,
  type ExactColoredQuotaQuboRequest,
} from './exact-colored-quota-qubo.js';

/** Convert exact x=(1-z)/2 polynomial to rounded Ising coefficients, then
 * prove all exact symbolic hard and welfare orderings needed to preserve
 * the original strict-feasible optimum survive the combined rounding error. */
export function certifyRoundedColoredQuotaIsing(input: ExactColoredQuotaQuboRequest) {
  const r = structuredClone(input),
    symbolic = compileExactColoredQuotaQubo(r);
  const scope =
    'rounded-binary64-ising-coefficient-proof-not-hardware-calibration-or-execution' as const;
  if (symbolic.model === null) return { status: symbolic.status, scope, model: null, proof: null };
  const model = symbolic.model,
    certificate = symbolic.proof;
  // Exact Ising numerators use common exponent -1076 (four times the QUBO units).
  let exactOffset = 4n * BigInt(model.offsetNumerator);
  const exactH = model.linearNumerators.map((x) => {
    const v = BigInt(x);
    exactOffset += 2n * v;
    return -2n * v;
  });
  const exactJ = model.quadratic.map((e) => {
    const v = BigInt(e.numerator);
    exactOffset += v;
    exactH[e.left]! -= v;
    exactH[e.right]! -= v;
    return { left: e.left, right: e.right, exact: v };
  });
  const offset = roundExactBinary64Units(exactOffset, 4n),
    h = exactH.map((v) => roundExactBinary64Units(v, 4n)),
    j = exactJ.map((e) => ({ ...e, rounded: roundExactBinary64Units(e.exact, 4n) }));
  if (offset === null || h.some((v) => v === null) || j.some((e) => e.rounded === null))
    return { status: 'rounded-coefficient-overflow' as const, scope, model: null, proof: null };
  const abs = (v: bigint) => (v < 0n ? -v : v);
  const sumError =
    h.reduce<bigint>((s, v, i) => s + abs(4n * exactBinary64Units(v!) - exactH[i]!), 0n) +
    j.reduce((s, e) => s + abs(4n * exactBinary64Units(e.rounded!) - e.exact), 0n);
  const pairError = 2n * sumError;
  let gcd = 0n;
  for (const v of [...r.problem.weights.flat(), ...r.problem.couplings.values()]) {
    let x = abs(exactBinary64Units(v));
    while (x !== 0n) [gcd, x] = [x, gcd % x];
  }
  const hardGap = 4n * BigInt(certificate.infeasibleMinusEveryFeasibleEnergyLowerNumerator),
    distinctGap = 4n * gcd;
  const hardSafe = pairError < hardGap,
    objectiveSafe = gcd === 0n || pairError < distinctGap;
  const proof = {
    exponent2: -1076 as const,
    exactOptimumWelfareNumerator: certificate.exactStrictOptimumWelfareNumerator,
    exactOptimumWitnessBits: [...certificate.optimumWitnessBits],
    pairwiseRoundingErrorUpperNumerator: pairError.toString(),
    strictConstraintGapLowerNumerator: hardGap.toString(),
    distinctWelfareGapLowerNumerator: gcd === 0n ? null : distinctGap.toString(),
    offsetRoundingErrorNumerator: (4n * exactBinary64Units(offset) - exactOffset).toString(),
    hardFeasibilityPreserved: hardSafe,
    exactWelfareOptimalityPreserved: hardSafe && objectiveSafe,
    quantumAdvantageClaimAllowed: false as const,
  };
  if (!hardSafe || !objectiveSafe)
    return { status: 'rounding-order-not-certified' as const, scope, model: null, proof };
  const spins = certificate.optimumWitnessBits.map((x) => 1 - 2 * x);
  const exactWitnessEnergy =
    exactH.reduce((s, v, i) => s + v * BigInt(spins[i]!), exactOffset) +
    exactJ.reduce((s, e) => s + e.exact * BigInt(spins[e.left]! * spins[e.right]!), 0n);
  if (exactWitnessEnergy !== 4n * BigInt(certificate.exactOptimumEnergyNumerator))
    throw new Error('Exact symbolic quota Ising transform witness mismatch');
  const core = {
    sourceQuboDigest: model.digest,
    offset,
    h: h.map((v) => v!),
    j: j.map((e) => ({ left: e.left, right: e.right, value: e.rounded! })),
    variables: model.variables,
    baseVariables: model.baseVariables,
    slack: model.slack,
  };
  const digest = createHash('sha256')
    .update(JSON.stringify({ basis: 'rounded-colored-quota-ising-v1', core }))
    .digest('hex');
  return { status: 'certified' as const, scope, model: { digest, ...core }, proof };
}
