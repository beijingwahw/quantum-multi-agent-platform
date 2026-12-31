import {
  boundedComplexRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
import { verifyExactPassiveMidpoint } from './exact-passive-midpoint-replay.js';
import type {
  ExactPassiveMidpointLedgerRequest,
  certifyExactPassiveMidpointLedger,
} from './exact-passive-midpoint-ledger.js';
export type ExactPassiveMidpointLedgerReport = ReturnType<typeof certifyExactPassiveMidpointLedger>;
/** Replay original per-step residual certificates, propagate each initial
 * basis column independently, and reconstruct the entire cumulative loss
 * Gram from the actual original chronological loss maps. */
export function verifyExactPassiveMidpointLedger(
  r: ExactPassiveMidpointLedgerRequest,
  e: ExactPassiveMidpointLedgerReport,
) {
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  try {
    const d = r.steps[0]?.transport.length ?? 0;
    if (
      d < 1 ||
      d > 16 ||
      r.steps.length < 1 ||
      r.steps.length > 64 ||
      r.steps.some((x) => x.transport.length !== d) ||
      !Number.isSafeInteger(r.maxWork) ||
      r.maxWork < 1 ||
      r.maxWork > 10000000
    )
      return mismatch('Invalid original passive midpoint ledger bounds');
    const work = r.steps.reduce(
      (s, x) => s + 15 * d * d * d + 6 * x.dissipationFactor.length * d * d + 12 * d * d,
      2 * d * d * d,
    );
    if (
      e.requiredWork !== work ||
      !Object.is(
        e.scope,
        'exact-piecewise-midpoint-loss-ledger-not-continuous-simulation-or-query-advantage',
      )
    )
      return mismatch('Original passive ledger work or scope differs');
    if (work > r.maxWork) {
      if (e.status !== 'work-budget-exhausted' || !Object.is(e.certificate, null))
        return mismatch('Original passive ledger work refusal differs');
      return { status: 'verified-passive-ledger-work-withheld' as const, certificate: null };
    }
    if (e.status !== 'certified' || Object.is(e.certificate, null))
      return mismatch('Original passive ledger proof withheld');
    const c = e.certificate,
      a = boundedComplexRational(r.maxRationalBits);
    if (c.stepProofs.length !== r.steps.length || c.losses.length !== r.steps.length)
      return mismatch('Incomplete original midpoint step evidence population');
    const parse = (m: ReadonlyArray<readonly GaussianRationalInput[]>) =>
      m.map((row) => row.map(a.pc));
    const eq = (x: GaussianRational, y: GaussianRational) =>
        a.sub(x.re, y.re).n === 0n && a.sub(x.im, y.im).n === 0n,
      sum = (n: number, f: (i: number) => GaussianRational) => {
        let s = a.zero;
        for (let i = 0; i < n; i++) s = a.cadd(s, f(i));
        return s;
      };
    // Store columns, not row-major cumulative matrix: each basis vector is
    // propagated independently through the original chronological maps.
    let columns = Array.from({ length: d }, (_, i) =>
      Array.from({ length: d }, (_, j) => (i === j ? a.one : a.zero)),
    );
    const allLoss: Array<{ columns: GaussianRational[][]; weight: { n: bigint; d: bigint } }> = [];
    for (let i = 0; i < r.steps.length; i++) {
      const step = r.steps[i]!,
        proof = c.stepProofs[i]!;
      const verified = verifyExactPassiveMidpoint(
        { ...step, maxRationalBits: r.maxRationalBits, maxWork: r.maxWork },
        proof,
      );
      if (!verified.certificate || !proof.certificate)
        return mismatch('Original passive step residual proof withheld');
      const stepProof = proof.certificate,
        P = parse(stepProof.propagator),
        L = parse(stepProof.lossMap);
      const lossColumns = columns.map((col) =>
        L.map((row) => sum(d, (j) => a.cmul(row[j]!, col[j]!))),
      );
      const serialized = Array.from({ length: L.length }, (_, row) =>
        lossColumns.map((col) => a.serialize(col[row]!)),
      );
      if (
        JSON.stringify(c.losses[i]!.lossMap) !== JSON.stringify(serialized) ||
        JSON.stringify(c.losses[i]!.lossWeight) !== JSON.stringify(stepProof.lossWeight)
      )
        return mismatch('Original cumulative loss map or weight differs');
      allLoss.push({
        columns: lossColumns,
        weight: a.f(
          BigInt(stepProof.lossWeight.numerator),
          BigInt(stepProof.lossWeight.denominator),
        ),
      });
      columns = columns.map((col) => P.map((row) => sum(d, (j) => a.cmul(row[j]!, col[j]!))));
    }
    const propagator = Array.from({ length: d }, (_, i) =>
      columns.map((col) => a.serialize(col[i]!)),
    );
    if (
      JSON.stringify(c.propagator) !== JSON.stringify(propagator) ||
      c.totalLossGram.length !== d ||
      c.totalLossGram.some((row) => row.length !== d)
    )
      return mismatch('Original final map or cumulative loss dimensions differ');
    for (let i = 0; i < d; i++)
      for (let j = 0; j < d; j++) {
        const total = allLoss.reduce(
          (s, x) =>
            a.cadd(
              s,
              a.cscale(
                sum(x.columns[i]!.length, (z) =>
                  a.cmul(a.conj(x.columns[i]![z]!), x.columns[j]![z]!),
                ),
                x.weight.n,
                x.weight.d,
              ),
            ),
          a.zero,
        );
        const final = sum(d, (z) => a.cmul(a.conj(columns[i]![z]!), columns[j]![z]!));
        if (
          !eq(total, a.pc(c.totalLossGram[i]![j]!)) ||
          !eq(a.cadd(total, final), i === j ? a.one : a.zero)
        )
          return mismatch('Original cumulative all-input Gram conservation differs');
      }
    if (!Object.is(c.allInputEnergyLedgerVerified, true))
      return mismatch('Original all-input ledger scope differs');
    return {
      status: 'verified-exact-passive-midpoint-ledger' as const,
      certificate: {
        allInputEnergyLedgerVerified: true as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
