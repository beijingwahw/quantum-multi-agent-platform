import { createHash } from 'node:crypto';
import {
  evaluateObservableCoherentCore,
  type ObservableCoherentCoreRequest,
} from './observable-coherent-core.js';
/** Signed linear observable/Ising energy ledger built from quantity-specific
 * independent coherent-core contractions. Never an assignment feasibility or
 * optimizer proof. */
export interface CoherentCoreEnergyRequest {
  readonly contextId: string;
  readonly program: Omit<
    ObservableCoherentCoreRequest,
    | 'contextId'
    | 'observable'
    | 'maximumObservableErrorNumerator'
    | 'maximumObservableErrorDenominator'
    | 'maxWork'
  >;
  readonly terms: ReadonlyArray<{
    readonly pauli: string;
    readonly coefficientNumerator: number;
    readonly coefficientDenominator: number;
  }>;
  readonly maxTotalWork: number;
  readonly maximumEnergyErrorNumerator: number;
  readonly maximumEnergyErrorDenominator: number;
}
type F = { n: bigint; d: bigint };
const Z: F = { n: 0n, d: 1n };
const isArray = (x: unknown): boolean => Array.isArray(x);
const abs = (a: bigint) => (a < 0n ? -a : a);
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const parse = (a: { numerator: string; denominator: string }): F => ({
  n: BigInt(a.numerator),
  d: BigInt(a.denominator),
});
const s = (a: F) => ({ numerator: a.n.toString(), denominator: a.d.toString() });
const cmp = (a: F, b: F) => a.n * b.d - b.n * a.d;
export function evaluateCoherentCoreEnergy(r: CoherentCoreEnergyRequest) {
  const bits = r.program.maxIntegerBits;
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !Number.isSafeInteger(bits) ||
    bits < 1 ||
    bits > 65536 ||
    !Number.isSafeInteger(r.program.qubits) ||
    r.program.qubits < 1 ||
    r.program.qubits > 128 ||
    !isArray(r.terms) ||
    r.terms.length < 1 ||
    r.terms.length > 1024 ||
    !Number.isSafeInteger(r.maxTotalWork) ||
    r.maxTotalWork < 1 ||
    r.maxTotalWork > 20000000 ||
    !Number.isSafeInteger(r.maximumEnergyErrorNumerator) ||
    r.maximumEnergyErrorNumerator < 0 ||
    !Number.isSafeInteger(r.maximumEnergyErrorDenominator) ||
    r.maximumEnergyErrorDenominator <= 0
  )
    throw new RangeError('Invalid bounded coherent-core energy ledger');
  function f(n: bigint, d = 1n): F {
    if (d <= 0n) throw new RangeError('Invalid energy denominator');
    const g = gcd(n, d);
    const a = { n: n / g, d: d / g };
    if (abs(a.n).toString(2).length > bits || a.d.toString(2).length > bits)
      throw new RangeError('Energy rational budget exceeded');
    return a;
  }
  const add = (a: F, b: F) => f(a.n * b.d + b.n * a.d, a.d * b.d),
    mul = (a: F, b: F) => f(a.n * b.n, a.d * b.d);
  const merged = new Map<string, F>();
  for (const t of r.terms) {
    const raw: unknown = t;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      typeof t.pauli !== 'string' ||
      t.pauli.length !== r.program.qubits ||
      !/^[IXYZ]+$/.test(t.pauli) ||
      !Number.isSafeInteger(t.coefficientNumerator) ||
      !Number.isSafeInteger(t.coefficientDenominator) ||
      t.coefficientDenominator <= 0
    )
      throw new RangeError('Invalid energy observable coefficient');
    const v = add(
      merged.get(t.pauli) ?? Z,
      f(BigInt(t.coefficientNumerator), BigInt(t.coefficientDenominator)),
    );
    if (v.n === 0n) merged.delete(t.pauli);
    else merged.set(t.pauli, v);
  }
  let work = 0,
    estimate = Z,
    lo = Z,
    hi = Z,
    error = Z;
  const terms = [];
  let exact = true;
  const core = new Set<number>();
  for (const [pauli, c] of merged) {
    if (work >= r.maxTotalWork) throw new RangeError('Energy total coherent-core work exhausted');
    const model = evaluateObservableCoherentCore({
      ...r.program,
      contextId: r.contextId,
      observable: pauli,
      maxWork: Math.min(10000000, r.maxTotalWork - work),
      maximumObservableErrorNumerator: 2,
      maximumObservableErrorDenominator: 1,
    });
    work += model.work;
    exact &&= model.exact;
    model.coreQubits.forEach((q) => core.add(q));
    const a = mul(c, parse(model.observableInterval.lower)),
      b = mul(c, parse(model.observableInterval.upper));
    lo = add(lo, cmp(a, b) <= 0n ? a : b);
    hi = add(hi, cmp(a, b) <= 0n ? b : a);
    estimate = add(estimate, mul(c, parse(model.estimate)));
    error = add(error, mul(f(abs(c.n), c.d), parse(model.operatorErrorUpper)));
    terms.push({
      pauli,
      coefficient: s(c),
      modelDigest: model.contextDigest,
      coreQubits: model.coreQubits,
      exact: model.exact,
      estimatedExpectation: model.estimate,
      expectationInterval: model.observableInterval,
    });
  }
  // Even a zero-operator energy requires a valid declared product state/program.
  if (merged.size === 0) {
    work = evaluateObservableCoherentCore({
      ...r.program,
      contextId: r.contextId,
      observable: 'I'.repeat(r.program.qubits),
      maxWork: Math.min(r.maxTotalWork, 10000000),
      maximumObservableErrorNumerator: 0,
      maximumObservableErrorDenominator: 1,
    }).work;
  }
  const budget = f(BigInt(r.maximumEnergyErrorNumerator), BigInt(r.maximumEnergyErrorDenominator));
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          contextId: r.contextId,
          program: r.program,
          merged: [...merged].map(([k, v]) => [k, s(v)]),
          budget: s(budget),
          maxTotalWork: r.maxTotalWork,
        }),
      )
      .digest('hex'),
    exact,
    terms,
    uniqueNonzeroTerms: merged.size,
    totalWork: work,
    unionCoreQubits: [...core].sort((a, b) => a - b),
    estimatedEnergy: s(estimate),
    energyInterval: { lower: s(lo), upper: s(hi) },
    energyErrorUpper: s(error),
    meetsEnergyErrorBudget: cmp(error, budget) <= 0,
    scope: 'declared-digital-linear-observable' as const,
    hardAssignmentFeasibilityProved: false as const,
    quantumAdvantageClaimAllowed: false as const,
  };
}
