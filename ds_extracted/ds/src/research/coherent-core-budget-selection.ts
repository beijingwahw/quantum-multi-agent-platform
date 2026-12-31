import { createHash } from 'node:crypto';
import {
  evaluateObservableCoherentCore,
  type ObservableCoherentCoreRequest,
} from './observable-coherent-core.js';
/** Finite budget selection atop actual observable-specific contractions.
 * Exact weighted error minimization over declared per-observable term caps;
 * analysis/probe work is reported separately from selected replay work. */
export interface CoherentCoreBudgetRequest {
  readonly contextId: string;
  readonly program: Omit<
    ObservableCoherentCoreRequest,
    | 'contextId'
    | 'observable'
    | 'maxTerms'
    | 'maxWork'
    | 'maximumObservableErrorNumerator'
    | 'maximumObservableErrorDenominator'
  >;
  readonly terms: ReadonlyArray<{
    readonly pauli: string;
    readonly coefficientNumerator: number;
    readonly coefficientDenominator: number;
  }>;
  readonly termCaps: readonly number[];
  readonly maxReplayWork: number;
  readonly maxAnalysisWork: number;
  readonly maxDpStates: number;
  readonly maxDpTransitions: number;
  readonly maximumEnergyErrorNumerator: number;
  readonly maximumEnergyErrorDenominator: number;
}
type F = { n: bigint; d: bigint };
const Z: F = { n: 0n, d: 1n };
const abs = (n: bigint) => (n < 0n ? -n : n);
const pos = (n: number) => Number.isSafeInteger(n) && n > 0;
const isArray = (x: unknown): boolean => Array.isArray(x);
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const s = (v: F) => ({ numerator: v.n.toString(), denominator: v.d.toString() });
const from = (x: { numerator: string; denominator: string }): F => ({
  n: BigInt(x.numerator),
  d: BigInt(x.denominator),
});
const cmp = (a: F, b: F) => a.n * b.d - b.n * a.d;
interface Choice {
  cap: number;
  work: number;
  error: F;
  estimate: F;
  lower: F;
  upper: F;
  exact: boolean;
}
interface Candidate {
  pauli: string;
  coefficient: F;
  choices: Choice[];
}
export function selectCoherentCoreBudget(r: CoherentCoreBudgetRequest) {
  const bits = r.program.maxIntegerBits;
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !pos(bits) ||
    bits > 65536 ||
    !pos(r.program.qubits) ||
    r.program.qubits > 128 ||
    !isArray(r.terms) ||
    r.terms.length < 1 ||
    r.terms.length > 64 ||
    !isArray(r.termCaps) ||
    r.termCaps.length < 1 ||
    r.termCaps.length > 16 ||
    !Array.from(r.termCaps).every((v) => pos(v) && v <= 100000) ||
    new Set(r.termCaps).size !== r.termCaps.length ||
    !pos(r.maxReplayWork) ||
    r.maxReplayWork > 20000000 ||
    !pos(r.maxAnalysisWork) ||
    r.maxAnalysisWork > 50000000 ||
    !pos(r.maxDpStates) ||
    r.maxDpStates > 100000 ||
    !pos(r.maxDpTransitions) ||
    r.maxDpTransitions > 10000000 ||
    !Number.isSafeInteger(r.maximumEnergyErrorNumerator) ||
    r.maximumEnergyErrorNumerator < 0 ||
    !pos(r.maximumEnergyErrorDenominator)
  )
    throw new RangeError('Invalid bounded coherent-core allocation');
  function f(n: bigint, d = 1n): F {
    if (d <= 0n) throw new RangeError('Invalid energy denominator');
    const g = gcd(n, d),
      v = { n: n / g, d: d / g };
    if (abs(v.n).toString(2).length > bits || v.d.toString(2).length > bits)
      throw new RangeError('Core budget rational work exceeded');
    return v;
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
      !pos(t.coefficientDenominator)
    )
      throw new RangeError('Invalid core allocation term');
    const w = add(
      merged.get(t.pauli) ?? Z,
      f(BigInt(t.coefficientNumerator), BigInt(t.coefficientDenominator)),
    );
    if (w.n === 0n) merged.delete(t.pauli);
    else merged.set(t.pauli, w);
  }
  const caps = Array.from(r.termCaps).sort((a, b) => a - b),
    budget = f(BigInt(r.maximumEnergyErrorNumerator), BigInt(r.maximumEnergyErrorDenominator));
  let analysisWork = 0,
    transitions = 0,
    dpPeak = 1;
  const candidates: Candidate[] = [];
  for (const [pauli, w] of merged) {
    const choices: Choice[] = [];
    for (const cap of caps) {
      if (analysisWork >= r.maxAnalysisWork)
        throw new RangeError('Core candidate analysis budget exhausted');
      const a = evaluateObservableCoherentCore({
        ...r.program,
        contextId: r.contextId,
        observable: pauli,
        maxTerms: cap,
        maxWork: Math.min(10000000, r.maxAnalysisWork - analysisWork),
        maximumObservableErrorNumerator: 2,
        maximumObservableErrorDenominator: 1,
      });
      analysisWork += a.work;
      const l = mul(w, from(a.observableInterval.lower)),
        u = mul(w, from(a.observableInterval.upper));
      choices.push({
        cap,
        work: a.work,
        error: mul(f(abs(w.n), w.d), from(a.operatorErrorUpper)),
        estimate: mul(w, from(a.estimate)),
        lower: cmp(l, u) <= 0n ? l : u,
        upper: cmp(l, u) <= 0n ? u : l,
        exact: a.exact,
      });
    }
    candidates.push({ pauli, coefficient: w, choices });
  }
  if (candidates.length === 0)
    analysisWork = evaluateObservableCoherentCore({
      ...r.program,
      contextId: r.contextId,
      observable: 'I'.repeat(r.program.qubits),
      maxTerms: 1,
      maxWork: Math.min(10000000, r.maxAnalysisWork),
      maximumObservableErrorNumerator: 0,
      maximumObservableErrorDenominator: 1,
    }).work;
  interface State {
    error: F;
    chosen: Choice[];
  }
  let dp = new Map<number, State>([[0, { error: Z, chosen: [] }]]);
  for (const c of candidates) {
    const next = new Map<number, State>();
    for (const [used, a] of dp)
      for (const choice of c.choices) {
        if (transitions === r.maxDpTransitions)
          throw new RangeError('Core budget allocation transitions exhausted');
        transitions++;
        const work = used + choice.work;
        if (work > r.maxReplayWork) continue;
        const error = add(a.error, choice.error),
          old = next.get(work);
        if (old === undefined || cmp(error, old.error) < 0n) {
          if (old === undefined && next.size === r.maxDpStates)
            throw new RangeError('Core budget allocation state cap exhausted');
          next.set(work, { error, chosen: [...a.chosen, choice] });
        }
      }
    dpPeak = Math.max(dpPeak, next.size);
    // More work with no lower certified error is safely dominated.
    dp = new Map();
    let best: F | null = null;
    for (const [w, a] of [...next].sort((a, b) => a[0] - b[0]))
      if (best === null || cmp(a.error, best) < 0n) {
        dp.set(w, a);
        best = a.error;
      }
  }
  let chosenWork: number | null = null,
    chosen: State | null = null;
  for (const [w, a] of dp)
    if (chosen === null || cmp(a.error, chosen.error) < 0n) {
      chosen = a;
      chosenWork = w;
    }
  const digest = createHash('sha256')
    .update(
      JSON.stringify({
        contextId: r.contextId,
        program: r.program,
        terms: [...merged].map(([k, v]) => [k, s(v)]),
        caps,
        maxReplayWork: r.maxReplayWork,
        budget: s(budget),
      }),
    )
    .digest('hex');
  const candidateEvidence = candidates.map((c) => ({
    pauli: c.pauli,
    coefficient: s(c.coefficient),
    choices: c.choices.map((a) => ({ cap: a.cap, work: a.work, weightedError: s(a.error) })),
  }));
  return {
    contextDigest: digest,
    status:
      chosen === null
        ? ('no-feasible-declared-choice' as const)
        : ('optimal-on-declared-cap-grid' as const),
    candidateAnalysisWork: analysisWork,
    selectedReplayWork: chosenWork,
    dpTransitions: transitions,
    peakDpStates: dpPeak,
    candidateEvidence,
    selected:
      chosen === null
        ? null
        : chosen.chosen.map((a, i) => ({
            pauli: candidates[i]!.pauli,
            cap: a.cap,
            work: a.work,
            weightedError: s(a.error),
          })),
    selectedErrorUpper: chosen === null ? null : s(chosen.error),
    energyInterval:
      chosen === null
        ? null
        : {
            lower: s(chosen.chosen.reduce((a, b) => add(a, b.lower), Z)),
            upper: s(chosen.chosen.reduce((a, b) => add(a, b.upper), Z)),
          },
    estimatedEnergy:
      chosen === null ? null : s(chosen.chosen.reduce((a, b) => add(a, b.estimate), Z)),
    meetsEnergyErrorBudget: chosen !== null && cmp(chosen.error, budget) <= 0,
    scope: 'finite-declared-cap-grid-not-end-to-end-speedup' as const,
  };
}
