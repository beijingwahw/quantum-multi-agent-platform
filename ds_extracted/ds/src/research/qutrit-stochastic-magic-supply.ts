import { createHash } from 'node:crypto';
import {
  certifyQutritCssEncodedMagicInjection,
  type QutritCssEncodedMagicInjectionRequest,
} from './qutrit-css-encoded-magic-injection.js';
import {
  certifyPrimeCssLogicalBasis,
  type PrimeCssLogicalCode,
} from './prime-css-logical-certificate.js';
import {
  evaluateProbabilisticMagicSupply,
  type ProbabilisticMagicSupplyRequest,
} from './probabilistic-magic-supply.js';
export interface QutritStochasticMagicSupplyRequest extends Omit<
  ProbabilisticMagicSupplyRequest,
  'factories' | 'demands'
> {
  readonly injection: QutritCssEncodedMagicInjectionRequest;
  readonly factoryResourceCode: PrimeCssLogicalCode;
  readonly factoryPhaseExponents: readonly number[];
  readonly physicalQutritsPerFactory: number;
  readonly maximumFactories: number;
  readonly maxTotalTransitions: number;
  readonly demands: ReadonlyArray<{
    readonly id: string;
    readonly releaseTick: number;
    readonly deadlineTick: number;
  }>;
}
/** Select minimum finite typed qutrit factory cohort by complete exact
 * independent-acceptance deadline probability, not mean throughput. */
export function selectQutritStochasticMagicSupply(input: QutritStochasticMagicSupplyRequest) {
  const r = structuredClone(input);
  const safe = (v: number, hi: number) => Number.isSafeInteger(v) && v >= 1 && v <= hi;
  if (
    !safe(r.maximumFactories, 32) ||
    !safe(r.physicalQutritsPerFactory, 1000000) ||
    !safe(r.maxTotalTransitions, 10000000) ||
    r.factoryPhaseExponents.length !== 3 ||
    Array.from(r.factoryPhaseExponents).some((v) => !Number.isInteger(v) || v < 0 || v >= 9)
  )
    throw new RangeError('Invalid bounded typed qutrit stochastic magic supply');
  const scope =
    'minimum-declared-independent-acceptance-typed-qutrit-magic-cohort-not-physical-factory-design' as const;
  const injection = certifyQutritCssEncodedMagicInjection(r.injection);
  if (injection.certificate === null)
    return { status: 'injection-proof-withheld' as const, scope, certificate: null };
  const code = certifyPrimeCssLogicalBasis(r.factoryResourceCode);
  const normalize = (row: readonly number[]) => row.map((v) => (((v - row[0]!) % 9) + 9) % 9);
  if (
    code.digest !== injection.certificate.resourceCodeDigest ||
    normalize(r.factoryPhaseExponents).some(
      (v, i) => v !== normalize(r.injection.resourcePhaseExponents)[i],
    )
  )
    return { status: 'resource-type-mismatch' as const, scope, certificate: null };
  if (r.physicalQutritsPerFactory < code.physicalQudits)
    throw new RangeError(
      'Declared factory qutrit capacity is smaller than one encoded resource output',
    );
  let work = 0;
  const candidates = [];
  for (let factories = 1; factories <= r.maximumFactories; factories++) {
    if (work === r.maxTotalTransitions)
      return { status: 'proof-budget-exhausted' as const, scope, certificate: null };
    let e: ReturnType<typeof evaluateProbabilisticMagicSupply>;
    try {
      e = evaluateProbabilisticMagicSupply({
        ...r,
        factories,
        demands: r.demands.map((d) => ({ ...d, states: 1 })),
        maxTransitions: Math.min(r.maxTransitions, r.maxTotalTransitions - work),
      });
    } catch (error) {
      if (error instanceof RangeError && /budget|bound exceeded/.test(error.message))
        return { status: 'proof-budget-exhausted' as const, scope, certificate: null };
      throw error;
    }
    work += e.dpTransitions;
    const row = {
      factories,
      physicalQutrits: (BigInt(factories) * BigInt(r.physicalQutritsPerFactory)).toString(),
      probabilityAllDeadlines: e.probabilityAllDeadlines,
      eligible: e.eligible,
      modelDigest: e.modelDigest,
      attempts: e.totalFactoryAttempts,
    };
    candidates.push(row);
    if (e.eligible)
      return {
        status: 'certified-minimum-cohort' as const,
        scope,
        certificate: {
          injectionDigest: injection.certificate.injectionDigest,
          typedDemandDigest: createHash('sha256')
            .update(
              JSON.stringify([
                injection.certificate.injectionDigest,
                code.digest,
                normalize(r.factoryPhaseExponents),
                r.demands,
              ]),
            )
            .digest('hex'),
          selected: row,
          candidates,
          work,
          idealAcceptedOutputAssumed: true as const,
          empiricalHardwareClaimAllowed: false as const,
        },
      };
  }
  return {
    status: 'no-feasible-declared-cohort' as const,
    scope,
    certificate: {
      injectionDigest: injection.certificate.injectionDigest,
      typedDemandDigest: createHash('sha256')
        .update(
          JSON.stringify([
            injection.certificate.injectionDigest,
            code.digest,
            normalize(r.factoryPhaseExponents),
            r.demands,
          ]),
        )
        .digest('hex'),
      selected: null,
      candidates,
      work,
      idealAcceptedOutputAssumed: true as const,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
