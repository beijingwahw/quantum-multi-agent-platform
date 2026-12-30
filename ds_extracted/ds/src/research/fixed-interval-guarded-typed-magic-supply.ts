import {
  scheduleFixedIntervalGuardedCliffordT,
  type FixedIntervalGuardedCliffordTScheduleRequest,
} from './fixed-interval-guarded-clifford-t-schedule.js';
import { verifyFixedIntervalGuardedCliffordTSchedule } from './fixed-interval-guarded-clifford-t-schedule-replay.js';
import {
  selectMinimumPeriodicMagicFactories,
  type PeriodicMagicSupplyRequest,
} from './periodic-magic-supply.js';
export interface FixedIntervalGuardedTypedFactorySupply extends Omit<
  PeriodicMagicSupplyRequest,
  'contextId' | 'factories' | 'demands'
> {
  readonly maxFactories: number;
}
export interface FixedIntervalGuardedTypedMagicSupplyRequest {
  readonly schedule: FixedIntervalGuardedCliffordTScheduleRequest;
  readonly maxScheduleReplayGates: number;
  readonly tSupply: FixedIntervalGuardedTypedFactorySupply;
  readonly tdgSupply: FixedIntervalGuardedTypedFactorySupply;
  readonly maxFactoryPhysicalQubits: number;
}
/** The exact gate-derived demand retains T and T-dagger identity using
 * independent declared periodic factory pools. No assumption of shared
 * states, physical injection equivalence or postselection success. */
export function selectFixedIntervalGuardedTypedMagicSupply(
  input: FixedIntervalGuardedTypedMagicSupplyRequest,
) {
  const r = structuredClone(input),
    scope =
      'verified-compiled-typed-magic-demands-independent-declared-periodic-factory-pools' as const;
  if (!Number.isSafeInteger(r.maxFactoryPhysicalQubits) || r.maxFactoryPhysicalQubits < 0)
    throw new RangeError('Invalid magic factory footprint cap');
  const p = scheduleFixedIntervalGuardedCliffordT(r.schedule);
  if (p.certificate === null)
    return { status: 'schedule-withheld' as const, scope, certificate: null };
  const verified = verifyFixedIntervalGuardedCliffordTSchedule(
    r.schedule,
    p,
    r.maxScheduleReplayGates,
  );
  if (verified.certificate === null)
    return { status: 'schedule-replay-withheld' as const, scope, certificate: null };
  const c = verified.certificate;
  const pools = (['t', 'tdg'] as const).map((kind) => {
    const config = kind === 't' ? r.tSupply : r.tdgSupply;
    const demands = c.magicDemand
      .filter((x) => x[kind] > 0)
      .map((x) => ({
        id: `${kind}-${x.tick}`,
        releaseTick: x.tick,
        deadlineTick: x.tick,
        states: x[kind],
      }));
    if (!demands.length)
      return {
        kind,
        status: 'no-demand' as const,
        requiredStates: 0,
        selected: null,
        smaller: null,
        factoryPhysicalQubits: '0',
      };
    const requiredStates = demands.reduce((s, x) => s + x.states, 0),
      { maxFactories, ...parameters } = config;
    const supply = selectMinimumPeriodicMagicFactories(
      { ...parameters, contextId: `${c.programDigest}:${kind}`, demands },
      maxFactories,
    );
    return {
      kind,
      status: supply.status,
      requiredStates,
      selected: supply.selected,
      smaller: supply.smaller,
      factoryPhysicalQubits: supply.selected?.factoryPhysicalQubits ?? null,
    };
  });
  if (pools.reduce((s, x) => s + x.requiredStates, 0) !== c.tCount)
    throw new Error('Typed magic pool demanded count mismatch');
  if (pools.some((x) => x.factoryPhysicalQubits === null))
    return {
      status: 'typed-supply-insufficient' as const,
      scope,
      certificate: {
        programDigest: c.programDigest,
        pools,
        totalFactoryPhysicalQubits: null,
        quantumAdvantageClaimAllowed: false as const,
      },
    };
  const total = pools.reduce((s, x) => s + BigInt(x.factoryPhysicalQubits!), 0n);
  return {
    status:
      total <= BigInt(r.maxFactoryPhysicalQubits)
        ? ('minimum-declared-typed-cohorts' as const)
        : ('factory-footprint-cap-exceeded' as const),
    scope,
    certificate: {
      programDigest: c.programDigest,
      pools,
      totalFactoryPhysicalQubits: total.toString(),
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
