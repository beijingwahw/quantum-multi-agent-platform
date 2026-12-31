import { createHash } from 'node:crypto';
import type {
  FiniteHybridLinkServiceRequest,
  optimizeFiniteHybridLinkService,
} from './finite-hybrid-link-service-plan.js';
type Result = ReturnType<typeof optimizeFiniteHybridLinkService>;
type F = readonly [bigint, bigint];
type Triple = readonly [F, F, F];
const z: F = [0n, 1n];
const gcd = (x: bigint, y: bigint): bigint => {
  x = x < 0n ? -x : x;
  while (y !== 0n) {
    const q = x % y;
    x = y;
    y = q;
  }
  return x;
};
function frac(n: bigint, d: bigint): F {
  if (d <= 0n) throw new RangeError('Nonpositive denominator');
  const g = gcd(n, d);
  return [n / g, d / g];
}
const plus = (x: F, y: F) => frac(x[0] * y[1] + y[0] * x[1], x[1] * y[1]);
const mul = (x: F, y: F) => frac(x[0] * y[0], x[1] * y[1]);
const comp = (x: F, y: F) => x[0] * y[1] - y[0] * x[1];
const tripleAdd = (x: Triple, y: Triple): Triple => [
  plus(x[0], y[0]),
  plus(x[1], y[1]),
  plus(x[2], y[2]),
];
const scaled = (x: Triple, p: F): Triple => [mul(x[0], p), mul(x[1], p), mul(x[2], p)];
const zeros: Triple = [z, z, z];
const same = (x: Triple, y: Triple) => x.every((a, i) => comp(a, y[i]!) === 0n);
/** Independently checks all Bellman inequalities, the chosen tie rule and
 * layer averages using a separate BigInt rational implementation. */
export function verifyFiniteHybridLinkService(input: FiniteHybridLinkServiceRequest, p: Result) {
  const r = structuredClone(input),
    c = p.certificate,
    fail = (reason: string) => ({ status: 'proof-mismatch' as const, reason, certificate: null });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const valid = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
    const id = (s: string) => typeof s === 'string' && s.length > 0 && s.length <= 128;
    if (
      !Object.is(p.status, 'certified-finite-hybrid-link-service-policy') ||
      !Object.is(
        p.scope,
        'finite-declared-hybrid-link-service-exact-expected-loss-under-booked-or-issued-attempt-settlement',
      ) ||
      !Object.is(
        c.objective,
        'expected-total-loss-then-actual-issued-attempts-then-lexical-action-id',
      ) ||
      !Object.is(c.fullReservationRequiredForAdmission, true) ||
      !Object.is(c.declaredExogenousIndependentRequestAndGrantMenus, true) ||
      !Object.is(c.physicalOutcomeCalibrationEstablished, false) ||
      c.accounting !== r.accounting ||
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
      return fail('scope or declared bounds');
    if (
      c.valueLayers.length !== r.horizon + 1 ||
      c.decisions.length !== r.horizon * (r.capacity + 1) * r.workloads.length ||
      c.decisions.length > r.maximumWork ||
      c.valueLayers.some((x) => x.length !== r.capacity + 1)
    )
      return fail('layer or decision population mismatch');
    if (
      r.entryConstraint !== undefined &&
      (!valid(r.entryConstraint.maximumReservation, 0, r.capacity) ||
        !r.workloads.some((w) => w.id === r.entryConstraint?.workloadId))
    )
      return fail('invalid observed entry constraint');
    const integer = (s: string) => {
      if (
        typeof s !== 'string' ||
        !/^\d+$/.test(s) ||
        s.length > Math.ceil(r.maxRationalBits / 3) + 2
      )
        throw new RangeError('Invalid integer');
      const v = BigInt(s);
      if (v.toString(2).length > r.maxRationalBits) throw new RangeError('Integer exceeds cap');
      return v;
    };
    const parse = (f: { numerator: string; denominator: string }): F => {
      const n = integer(f.numerator),
        d = integer(f.denominator),
        x = frac(n, d);
      if (String(x[0]) !== f.numerator || String(x[1]) !== f.denominator)
        throw new Error('Noncanonical fraction');
      return x;
    };
    const metric = (x: typeof c.initial): Triple => [
      parse(x.loss),
      parse(x.attempts),
      parse(x.reserved),
    ];
    const weightSum = (xs: ReadonlyArray<{ weight: string }>) =>
      xs.reduce((a, x) => a + integer(x.weight), 0n);
    const wt = weightSum(r.workloads),
      gt = weightSum(r.grants);
    if (
      wt <= 0n ||
      gt <= 0n ||
      new Set(r.grants.map((x) => x.amount)).size !== r.grants.length ||
      r.grants.some((x) => !valid(x.amount, 0, r.capacity)) ||
      new Set(r.workloads.map((x) => x.id)).size !== r.workloads.length
    )
      return fail('invalid arrival/grant law');
    const actions = r.workloads.map((w) => {
      if (
        !id(w.id) ||
        w.actions.length < 1 ||
        w.actions.length > 128 ||
        new Set(w.actions.map((x) => x.id)).size !== w.actions.length
      )
        throw new Error('invalid workload identity');
      const all = w.actions
        .map((a) => {
          if (
            !id(a.id) ||
            !valid(a.reservation, 0, r.capacity) ||
            !(a.retryCap === null || valid(a.retryCap, 1, 64)) ||
            (a.retryCap === null) !== (a.reservation === 0) ||
            a.outcomes.length < 1 ||
            a.outcomes.length > 4096
          )
            throw new Error('invalid action');
          const ot = weightSum(a.outcomes);
          if (ot <= 0n) throw new Error('zero outcome mass');
          const law = a.outcomes.map((o) => {
            if (!valid(o.issuedAttempts, 0, a.reservation)) throw new Error('invalid actual debit');
            return {
              debit: o.issuedAttempts,
              p: frac(integer(o.weight), ot),
              loss: frac(integer(o.lossNumerator), integer(o.lossDenominator)),
            };
          });
          return { ...a, law };
        })
        .filter((a) => a.retryCap === null || r.allowedRetryCaps.includes(a.retryCap));
      if (!all.some((a) => a.reservation === 0)) throw new Error('fallback absent');
      return all;
    });
    const layers = c.valueLayers.map((row) => row.map(metric));
    if (layers[0]!.some((x) => !same(x, zeros))) return fail('nonzero terminal layer');
    let count = 0,
      index = 0,
      observed = false;
    for (let t = 1; t <= r.horizon; t++)
      for (let b = 0; b <= r.capacity; b++) {
        let average = zeros;
        for (let i = 0; i < r.workloads.length; i++) {
          const w = r.workloads[i]!,
            row = c.decisions[index++]!;
          const entry =
            r.entryConstraint !== undefined &&
            t === r.horizon &&
            b === r.initialBalance &&
            w.id === r.entryConstraint.workloadId;
          if (row.remaining !== t || row.balance !== b || row.workloadId !== w.id)
            return fail('decision census mismatch');
          let best: Triple | undefined,
            bestId = '';
          for (const a of actions[i]!) {
            if (
              a.reservation > b ||
              (entry && a.reservation > r.entryConstraint.maximumReservation)
            )
              continue;
            let val = zeros;
            for (const o of a.law) {
              if (o.p[0] === 0n) continue;
              // Factor immediate mean out of grant expectation.
              let continuation = zeros;
              for (const g of r.grants) {
                if (++count > r.maximumWork) return fail('work cap exceeded');
                const debit = r.accounting === 'booked' ? a.reservation : o.debit;
                continuation = tripleAdd(
                  continuation,
                  scaled(
                    layers[t - 1]![Math.min(r.capacity, b - debit + g.amount)]!,
                    frac(integer(g.weight), gt),
                  ),
                );
              }
              const immediate: Triple = [
                o.loss,
                [BigInt(o.debit), 1n],
                [BigInt(a.reservation), 1n],
              ];
              val = tripleAdd(val, scaled(tripleAdd(continuation, immediate), o.p));
            }
            if (
              best === undefined ||
              comp(val[0], best[0]) < 0n ||
              (comp(val[0], best[0]) === 0n &&
                (comp(val[1], best[1]) < 0n || (comp(val[1], best[1]) === 0n && a.id < bestId)))
            ) {
              best = val;
              bestId = a.id;
            }
          }
          if (!best || row.actionId !== bestId) return fail('Bellman minimizing action mismatch');
          if (entry) {
            observed = true;
            if (
              c.observedEntry?.workloadId !== w.id ||
              c.observedEntry.actionId !== bestId ||
              !same(metric(c.observedEntry.value), best)
            )
              return fail('observed entry value mismatch');
          }
          average = tripleAdd(average, scaled(best, frac(integer(w.weight), wt)));
        }
        if (!same(average, layers[t]![b]!)) return fail('Bellman layer mean mismatch');
      }
    if (observed !== (c.observedEntry !== null) || (r.entryConstraint !== undefined && !observed))
      return fail('observed entry census mismatch');
    if (c.work !== count || !same(metric(c.initial), layers[r.horizon]![r.initialBalance]!))
      return fail('initial value or work mismatch');
    const { artifactDigest, ...payload } = c;
    if (
      createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex') !== artifactDigest
    )
      return fail('digest mismatch');
    return {
      status: 'verified-finite-hybrid-link-service-policy' as const,
      certificate: {
        artifactDigest,
        verifiedDecisionCount: index,
        independentBellmanInequalities: true as const,
      },
    };
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'invalid proof');
  }
}
