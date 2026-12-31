import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
export interface HybridLinkServiceOutcome {
  readonly issuedAttempts: number;
  readonly weight: string;
  readonly lossNumerator: string;
  readonly lossDenominator: string;
}
export interface HybridLinkServiceAction {
  readonly id: string;
  readonly retryCap: number | null;
  readonly reservation: number;
  readonly outcomes: readonly HybridLinkServiceOutcome[];
}
export interface FiniteHybridLinkServiceRequest {
  readonly horizon: number;
  readonly capacity: number;
  readonly initialBalance: number;
  readonly workloads: ReadonlyArray<{
    readonly id: string;
    readonly weight: string;
    readonly actions: readonly HybridLinkServiceAction[];
  }>;
  readonly grants: ReadonlyArray<{ readonly amount: number; readonly weight: string }>;
  readonly accounting: 'booked' | 'settled';
  readonly allowedRetryCaps: readonly number[];
  readonly maxRationalBits: number;
  readonly maximumWork: number;
  /** Restricts only the observed initial arrival; future service remains unchanged. */
  readonly entryConstraint?: { readonly workloadId: string; readonly maximumReservation: number };
}
type Metric = { loss: SignedRational; attempts: SignedRational; reserved: SignedRational };
const valid = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
const identifier = (s: string) => typeof s === 'string' && s.length > 0 && s.length <= 128;
const cmp = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d;
/** Exact finite stochastic admission and inventory policy with full
 * reservation in both contracts, but actual issued debits in settled mode.
 * Exogenous IID request and grant menus; no QPU or fitted score claim. */
export function optimizeFiniteHybridLinkService(input: FiniteHybridLinkServiceRequest) {
  const r = structuredClone(input),
    scope =
      'finite-declared-hybrid-link-service-exact-expected-loss-under-booked-or-issued-attempt-settlement' as const;
  if (
    !valid(r.horizon, 1, 32) ||
    !valid(r.capacity, 0, 8192) ||
    !valid(r.initialBalance, 0, r.capacity) ||
    !valid(r.maxRationalBits, 1, 4096) ||
    !valid(r.maximumWork, 1, 10000000) ||
    !['booked', 'settled'].includes(r.accounting) ||
    r.workloads.length < 1 ||
    r.workloads.length > 64 ||
    r.grants.length < 1 ||
    r.grants.length > 64 ||
    r.allowedRetryCaps.length > 16 ||
    new Set(r.allowedRetryCaps).size !== r.allowedRetryCaps.length ||
    r.allowedRetryCaps.some((x) => !valid(x, 1, 64))
  )
    throw new RangeError('Invalid finite service bounds');
  if (
    r.entryConstraint !== undefined &&
    (!valid(r.entryConstraint.maximumReservation, 0, r.capacity) ||
      !r.workloads.some((w) => w.id === r.entryConstraint?.workloadId))
  )
    throw new RangeError('Invalid observed entry constraint');
  const ar = boundedComplexRational(r.maxRationalBits),
    integer = (s: string) => {
      if (
        typeof s !== 'string' ||
        !/^\d+$/.test(s) ||
        s.length > Math.ceil(r.maxRationalBits / 3) + 2
      )
        throw new RangeError('Invalid bounded integer');
      const a = BigInt(s);
      ar.f(a);
      return a;
    },
    zero = ar.f(0n);
  const add = (x: Metric, y: Metric): Metric => ({
    loss: ar.add(x.loss, y.loss),
    attempts: ar.add(x.attempts, y.attempts),
    reserved: ar.add(x.reserved, y.reserved),
  });
  const scale = (x: Metric, w: SignedRational): Metric => ({
    loss: ar.mul(x.loss, w),
    attempts: ar.mul(x.attempts, w),
    reserved: ar.mul(x.reserved, w),
  });
  const empty = () => ({ loss: zero, attempts: zero, reserved: zero });
  const weightSum = (v: ReadonlyArray<{ readonly weight: string }>) =>
    v.reduce((s, x) => s + integer(x.weight), 0n);
  const normalize = (weight: string, total: bigint) => {
    if (total <= 0n) throw new RangeError('Zero probability mass');
    return ar.f(integer(weight), total);
  };
  const workloadTotal = weightSum(r.workloads),
    grantTotal = weightSum(r.grants);
  if (
    !r.grants.every((x) => valid(x.amount, 0, r.capacity)) ||
    new Set(r.grants.map((x) => x.amount)).size !== r.grants.length ||
    new Set(r.workloads.map((x) => x.id)).size !== r.workloads.length
  )
    throw new RangeError('Invalid grant or workload identity');
  const grants = r.grants.map((g) => ({ amount: g.amount, p: normalize(g.weight, grantTotal) }));
  const workloads = r.workloads.map((w) => {
    if (
      !identifier(w.id) ||
      w.actions.length < 1 ||
      w.actions.length > 128 ||
      new Set(w.actions.map((x) => x.id)).size !== w.actions.length
    )
      throw new RangeError('Invalid workload action menu');
    const actions = w.actions
      .map((a) => {
        if (
          !identifier(a.id) ||
          !valid(a.reservation, 0, r.capacity) ||
          !(a.retryCap === null || valid(a.retryCap, 1, 64)) ||
          (a.retryCap === null) !== (a.reservation === 0) ||
          a.outcomes.length < 1 ||
          a.outcomes.length > 4096
        )
          throw new RangeError('Invalid action reservation or retry cap');
        const total = weightSum(a.outcomes);
        const outcomes = a.outcomes.map((o) => {
          const num = integer(o.lossNumerator),
            den = integer(o.lossDenominator);
          if (!valid(o.issuedAttempts, 0, a.reservation) || den <= 0n)
            throw new RangeError('Invalid outcome debit or loss');
          const loss = ar.f(num, den);
          return { issued: o.issuedAttempts, p: normalize(o.weight, total), loss };
        });
        return { ...a, outcomes };
      })
      .filter((a) => a.retryCap === null || r.allowedRetryCaps.includes(a.retryCap))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    if (!actions.some((a) => a.reservation === 0))
      throw new RangeError('Every workload needs a zero-reservation feasible fallback');
    return { id: w.id, p: normalize(w.weight, workloadTotal), actions };
  });
  const prev0 = Array.from({ length: r.capacity + 1 }, empty);
  let observedEntry: {
    workloadId: string;
    actionId: string;
    value: {
      loss: ReturnType<typeof serializeSignedRational>;
      attempts: ReturnType<typeof serializeSignedRational>;
      reserved: ReturnType<typeof serializeSignedRational>;
    };
  } | null = null;
  let prev = prev0,
    work = 0;
  const decisions: Array<{
      remaining: number;
      balance: number;
      workloadId: string;
      actionId: string;
    }> = [],
    layers: Array<
      Array<{
        loss: ReturnType<typeof serializeSignedRational>;
        attempts: ReturnType<typeof serializeSignedRational>;
        reserved: ReturnType<typeof serializeSignedRational>;
      }>
    > = [];
  const shown = (x: Metric) => ({
    loss: serializeSignedRational(x.loss),
    attempts: serializeSignedRational(x.attempts),
    reserved: serializeSignedRational(x.reserved),
  });
  layers.push(prev.map(shown));
  // Guard explicit decision storage independently of transition count.
  if (r.horizon * (r.capacity + 1) * workloads.length > r.maximumWork)
    return { status: 'hybrid-service-work-withheld' as const, scope, certificate: null };
  for (let t = 1; t <= r.horizon; t++) {
    const next: Metric[] = [];
    for (let b = 0; b <= r.capacity; b++) {
      let mean = empty();
      for (const w of workloads) {
        const entry =
          r.entryConstraint !== undefined &&
          t === r.horizon &&
          b === r.initialBalance &&
          w.id === r.entryConstraint.workloadId;
        let best: Metric | undefined,
          bestId = '';
        for (const a of w.actions) {
          if (a.reservation > b || (entry && a.reservation > r.entryConstraint.maximumReservation))
            continue;
          let value = empty();
          for (const o of a.outcomes) {
            if (o.p.n === 0n) continue;
            const debit = r.accounting === 'booked' ? a.reservation : o.issued;
            const immediate: Metric = {
              loss: o.loss,
              attempts: ar.f(BigInt(o.issued)),
              reserved: ar.f(BigInt(a.reservation)),
            };
            for (const g of grants) {
              if (++work > r.maximumWork)
                return {
                  status: 'hybrid-service-work-withheld' as const,
                  scope,
                  certificate: null,
                };
              if (g.p.n === 0n) continue;
              const b1 = Math.min(r.capacity, b - debit + g.amount);
              value = add(value, scale(add(immediate, prev[b1]!), ar.mul(o.p, g.p)));
            }
          }
          if (
            best === undefined ||
            cmp(value.loss, best.loss) < 0n ||
            (cmp(value.loss, best.loss) === 0n && cmp(value.attempts, best.attempts) < 0n)
          ) {
            best = value;
            bestId = a.id;
          }
        }
        if (!best) throw new Error('No feasible fallback');
        if (entry) observedEntry = { workloadId: w.id, actionId: bestId, value: shown(best) };
        decisions.push({ remaining: t, balance: b, workloadId: w.id, actionId: bestId });
        mean = add(mean, scale(best, w.p));
      }
      next.push(mean);
    }
    prev = next;
    layers.push(next.map(shown));
  }
  const payload = {
    objective: 'expected-total-loss-then-actual-issued-attempts-then-lexical-action-id' as const,
    fullReservationRequiredForAdmission: true as const,
    accounting: r.accounting,
    initial: shown(prev[r.initialBalance]!),
    valueLayers: layers,
    decisions,
    observedEntry,
    work,
    declaredExogenousIndependentRequestAndGrantMenus: true as const,
    physicalOutcomeCalibrationEstablished: false as const,
  };
  return {
    status: 'certified-finite-hybrid-link-service-policy' as const,
    scope,
    certificate: {
      ...payload,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex'),
    },
  };
}
