import {
  boundedComplexRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
import {
  certifyExactPassiveMidpoint,
  type ExactPassiveMidpointRequest,
} from './exact-passive-midpoint.js';

export interface ExactPassiveMidpointLedgerRequest {
  /** Each step may have a different Hermitian transport and loss factor. */
  readonly steps: ReadonlyArray<Omit<ExactPassiveMidpointRequest, 'maxRationalBits' | 'maxWork'>>;
  readonly maxRationalBits: number;
  readonly maxWork: number;
}

/** Compose all-input finite passive maps in time order and independently
 * verify the cumulative loss ledger on the initial input space. */
export function certifyExactPassiveMidpointLedger(r: ExactPassiveMidpointLedgerRequest) {
  const d = r.steps[0]?.transport.length ?? 0;
  if (
    d < 1 ||
    d > 16 ||
    r.steps.length < 1 ||
    r.steps.length > 64 ||
    r.steps.some((s) => s.transport.length !== d) ||
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 10000000
  )
    throw new RangeError('Invalid bounded passive midpoint ledger');
  const a = boundedComplexRational(r.maxRationalBits);
  const scope =
    'exact-piecewise-midpoint-loss-ledger-not-continuous-simulation-or-query-advantage' as const;
  const requiredWork = r.steps.reduce(
    (sum, s) => sum + 15 * d * d * d + 6 * s.dissipationFactor.length * d * d + 12 * d * d,
    2 * d * d * d,
  );
  if (requiredWork > r.maxWork)
    return { status: 'work-budget-exhausted' as const, requiredWork, scope, certificate: null };
  type Matrix = GaussianRational[][];
  const ident: Matrix = Array.from({ length: d }, (_, i) =>
    Array.from({ length: d }, (_, j) => (i === j ? a.one : a.zero)),
  );
  const zeroMatrix = ident.map((row) => row.map(() => a.zero));
  const dagger = (x: Matrix) =>
    Array.from({ length: x[0]!.length }, (_, i) => x.map((row) => a.conj(row[i]!)));
  const mul = (x: Matrix, y: Matrix) =>
    x.map((row) =>
      y[0]!.map((_, j) => row.reduce((sum, v, i) => a.cadd(sum, a.cmul(v, y[i]![j]!)), a.zero)),
    );
  const parse = (x: ReadonlyArray<readonly GaussianRationalInput[]>) =>
    x.map((row) => row.map(a.pc));
  const serialize = (x: Matrix) => x.map((row) => row.map(a.serialize));
  let product = ident,
    total = zeroMatrix;
  const stepProofs: Array<ReturnType<typeof certifyExactPassiveMidpoint>> = [];
  const losses: Array<{
    lossMap: ReturnType<typeof serialize>;
    lossWeight: { numerator: string; denominator: string };
  }> = [];
  for (const step of r.steps) {
    const result = certifyExactPassiveMidpoint({
      ...step,
      maxRationalBits: r.maxRationalBits,
      maxWork: r.maxWork,
    });
    if (result.certificate === null)
      throw new Error('Ledger work bound must cover each individual step');
    stepProofs.push(result);
    const pass = result.certificate,
      loss = mul(parse(pass.lossMap), product);
    const gram = loss.length === 0 ? zeroMatrix : mul(dagger(loss), loss);
    const w = a.f(BigInt(pass.lossWeight.numerator), BigInt(pass.lossWeight.denominator));
    total = total.map((row, i) => row.map((v, j) => a.cadd(v, a.cscale(gram[i]![j]!, w.n, w.d))));
    losses.push({ lossMap: serialize(loss), lossWeight: pass.lossWeight });
    product = mul(parse(pass.propagator), product);
  }
  const finalGram = mul(dagger(product), product);
  if (
    !total.every((row, i) =>
      row.every((v, j) => {
        const sum = a.cadd(v, finalGram[i]![j]!),
          target = ident[i]![j]!;
        return a.sub(sum.re, target.re).n === 0n && a.sub(sum.im, target.im).n === 0n;
      }),
    )
  )
    throw new Error('Passive ledger telescoping Gram replay mismatch');
  return {
    status: 'certified' as const,
    requiredWork,
    scope,
    certificate: {
      propagator: serialize(product),
      stepProofs,
      losses,
      totalLossGram: serialize(total),
      allInputEnergyLedgerVerified: true as const,
    },
  };
}
