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
  selectMinimumPeriodicMagicFactories,
  type evaluatePeriodicMagicSupply,
} from './periodic-magic-supply.js';
export interface QutritEncodedMagicSupplyRequest {
  readonly contextId: string;
  readonly injection: QutritCssEncodedMagicInjectionRequest;
  readonly factoryResourceCode: PrimeCssLogicalCode;
  readonly factoryPhaseExponents: readonly number[];
  readonly physicalQutritsPerFactory: number;
  readonly firstReleaseTick: number;
  readonly periodTicks: number;
  readonly bufferCapacity: number;
  readonly initialStored: number;
  readonly maximumFactories: number;
  /** One ideal typed logical magic state per certified injection event. */
  readonly demands: ReadonlyArray<{
    readonly id: string;
    readonly releaseTick: number;
    readonly deadlineTick: number;
  }>;
}
/** Bind exact qutrit injection demand to a declared homogeneous periodic
 * logical state supply of the same actual code and phase type. Reuse FIFO
 * count arithmetic without confusing physical qutrits and qubits. */
export function selectQutritEncodedMagicSupply(input: QutritEncodedMagicSupplyRequest) {
  const r = structuredClone(input);
  if (
    !Number.isSafeInteger(r.physicalQutritsPerFactory) ||
    r.physicalQutritsPerFactory < 1 ||
    r.physicalQutritsPerFactory > 1000000 ||
    r.demands.length < 1 ||
    r.demands.length > 100000 ||
    r.factoryPhaseExponents.length !== 3 ||
    Array.from(r.factoryPhaseExponents).some((v) => !Number.isInteger(v) || v < 0 || v >= 9)
  )
    throw new RangeError('Invalid typed qutrit encoded magic supply');
  const scope =
    'declared-periodic-typed-logical-qutrit-magic-state-supply-not-physical-factory-design' as const;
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
  // The common FIFO evaluator's internal physical-unit coefficient is one;
  // physical qutrit resources are calculated independently with correct units.
  const model = {
    contextId: r.contextId,
    firstReleaseTick: r.firstReleaseTick,
    periodTicks: r.periodTicks,
    bufferCapacity: r.bufferCapacity,
    initialStored: r.initialStored,
    physicalQubitsPerFactory: 1,
    demands: r.demands.map((d) => ({ ...d, states: 1 })),
  };
  const selection = selectMinimumPeriodicMagicFactories(model, r.maximumFactories);
  function typed(row: ReturnType<typeof evaluatePeriodicMagicSupply> | null) {
    if (row === null) return null;
    const physical = BigInt(row.factories) * BigInt(r.physicalQutritsPerFactory);
    return {
      factories: row.factories,
      eligible: row.eligible,
      demands: row.demands,
      producedStates: row.producedStates,
      consumedStates: row.consumedStates,
      discardedStates: row.discardedStates,
      finalStored: row.finalStored,
      peakStored: row.peakStored,
      lastCompletionTick: row.lastCompletionTick,
      factoryPhysicalQutrits: physical.toString(),
      factoryQutritTicks: (physical * BigInt(row.lastCompletionTick)).toString(),
    };
  }
  return {
    status: selection.status,
    scope,
    certificate: {
      injectionDigest: injection.certificate.injectionDigest,
      resourceCodeDigest: code.digest,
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
      storagePhysicalQutritCapacity: (
        BigInt(r.bufferCapacity) * BigInt(code.physicalQudits)
      ).toString(),
      maximum: typed(selection.maximum),
      selected: typed(selection.selected),
      smaller: typed(selection.smaller),
      probes: selection.probes,
      idealFactoryOutputAssumed: true as const,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
