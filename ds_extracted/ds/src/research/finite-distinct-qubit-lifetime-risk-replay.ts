import { createHash } from 'node:crypto';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
import { verifyFiniteBlockCollapseUnionBudget } from './finite-block-collapse-union-budget-replay.js';
import type {
  certifyFiniteDistinctQubitLifetimeRisk,
  FiniteDistinctQubitLifetimeRiskRequest,
} from './finite-distinct-qubit-lifetime-risk.js';
export type FiniteDistinctQubitLifetimeRiskReport = ReturnType<
  typeof certifyFiniteDistinctQubitLifetimeRisk
>;
/** Independently reconstruct lifetime marginal upper bounds using direct
 * products or a common-denominator union, then replay the distinct-qubit
 * circuit collapse certificate. */
export function verifyFiniteDistinctQubitLifetimeRisk(
  input: FiniteDistinctQubitLifetimeRiskRequest,
  claimed: FiniteDistinctQubitLifetimeRiskReport,
  maxSubsetsPerBlock: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.logicalQubits,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 128) ||
    !safe(b, 1, 4096) ||
    !safe(r.windows.length, 1, 64) ||
    !safe(maxSubsetsPerBlock, 1, 65536) ||
    !['independent-exposure-events', 'arbitrary-dependence'].includes(r.temporalDependence) ||
    new Set(r.windows.map((w) => w.id)).size !== r.windows.length ||
    r.windows.some(
      (w) =>
        typeof w.id !== 'string' ||
        !w.id.trim() ||
        w.gateIdleFailureUpperBounds.length !== n ||
        w.precedingTransitionFailureUpperBounds.length !== n,
    )
  )
    throw new RangeError('Invalid lifetime replay request');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    f = (x: { numerator: string; denominator: string }) =>
      parseExactProbabilityFraction(x.numerator, x.denominator, b),
    gcd = (a: bigint, d: bigint) => {
      while (d !== 0n) {
        const t = a % d;
        a = d;
        d = t;
      }
      return a;
    },
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  try {
    const lifetime = [];
    for (let i = 0; i < n; i++) {
      const exposures = r.windows.flatMap((w) => [
        f(w.gateIdleFailureUpperBounds[i]!),
        f(w.precedingTransitionFailureUpperBounds[i]!),
      ]);
      let num: bigint, den: bigint;
      if (r.temporalDependence === 'independent-exposure-events') {
        den = exposures.reduce((d, x) => d * x.q, 1n);
        const survival = exposures.reduce((s, x) => s * (x.q - x.p), 1n);
        num = den - survival;
      } else {
        den = exposures.reduce((d, x) => (d / gcd(d, x.q)) * x.q, 1n);
        num = exposures.reduce((s, x) => s + x.p * (den / x.q), 0n);
        if (num >= den) {
          num = 1n;
          den = 1n;
        }
      }
      lifetime.push(serializeExactProbability(exactProbability(num, den, b)));
    }
    if (JSON.stringify(c.lifetimeFailureUpperBounds) !== JSON.stringify(lifetime))
      return mismatch('lifetime marginal vector mismatch');
    const union = verifyFiniteBlockCollapseUnionBudget(
      {
        qubitFailureUpperBounds: lifetime,
        blocks: r.blocks,
        circuitCollapseThreshold: r.circuitCollapseThreshold,
        circuitRiskBudget: r.circuitRiskBudget,
        maxIntegerBits: b,
      },
      c.collapseProof,
      maxSubsetsPerBlock,
    );
    if (!union.certificate)
      return { status: 'lifetime-collapse-union-replay-withheld' as const, certificate: null };
    const digest = createHash('sha256')
      .update(JSON.stringify([r, lifetime, union.certificate.modelDigest]))
      .digest('hex');
    if (
      JSON.stringify([
        c.modelDigest,
        c.distinctLogicalQubits,
        c.admitted,
        c.temporalDependence,
        c.arbitraryCrossQubitDependenceCovered,
        c.hardwareModelEstablished,
      ]) !==
      JSON.stringify([digest, n, union.certificate.admitted, r.temporalDependence, true, false])
    )
      return mismatch('lifetime identity, dependence scope or admission differs');
    return {
      status: 'verified-finite-distinct-qubit-lifetime-risk' as const,
      certificate: {
        modelDigest: digest,
        lifetimeFailureUpperBounds: lifetime,
        admitted: union.certificate.admitted,
        temporalDependence: r.temporalDependence,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('budget exceeded'))
      return { status: 'lifetime-replay-integer-budget-exhausted' as const, certificate: null };
    throw e;
  }
}
