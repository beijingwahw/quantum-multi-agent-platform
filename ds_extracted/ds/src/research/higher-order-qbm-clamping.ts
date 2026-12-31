import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
export interface HigherOrderQbmClampingRequest {
  readonly labelQubits: readonly string[];
  readonly hiddenQubits: readonly string[];
  readonly featureValues: ReadonlyArray<{
    readonly id: string;
    readonly numerator: number | string;
    readonly denominator: number | string;
  }>;
  readonly labelBits: ReadonlyArray<0 | 1>;
  readonly maximumOrder: number;
  readonly maximumTerms: number;
  readonly maximumIntegerBits: number;
  /** Signed Hamiltonian coefficients, with any convention-specific
   * order factor already included. Features are classical scalars. */
  readonly terms: ReadonlyArray<{
    readonly id: string;
    readonly coefficient: {
      readonly numerator: number | string;
      readonly denominator: number | string;
    };
    readonly quantumFactors: ReadonlyArray<{
      readonly qubit: string;
      readonly pauli: 'X' | 'Y' | 'Z';
    }>;
    readonly featureIds: readonly string[];
    readonly trainable: boolean;
  }>;
}
/** Exact feature substitution and computational-basis label compression,
 * inspired by arXiv:2612.46871v1 Eqs. (23), (34)-(38). Visible X/Y
 * hyperparameters may exist in the unclamped model but vanish in the
 * projected hidden Hamiltonian; trainable visible X/Y rejected under
 * this Golden-Thompson surrogate contract. */
export function compileHigherOrderQbmClamping(input: HigherOrderQbmClampingRequest) {
  const r = structuredClone(input),
    scope = 'finite-higher-order-QBM-exact-feature-and-label-clamping' as const,
    A = boundedComplexRational(r.maximumIntegerBits),
    qubits = [...r.labelQubits, ...r.hiddenQubits],
    L = r.labelQubits.length,
    N = qubits.length,
    safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi,
    valid = (id: string) => typeof id === 'string' && id.length > 0 && id.length <= 128;
  if (
    !safe(L, 1, 32) ||
    !safe(N, 1, 64) ||
    r.labelBits.length !== L ||
    r.labelBits.some((x) => !Object.is(x, 0) && !Object.is(x, 1)) ||
    new Set(qubits).size !== N ||
    qubits.some((x) => !valid(x)) ||
    !safe(r.maximumOrder, 1, 8) ||
    !safe(r.maximumTerms, 1, 10000) ||
    r.terms.length > 10000 ||
    r.featureValues.length > 1000
  )
    throw new RangeError('Invalid bounded higher-order QBM model');
  if (r.terms.length > r.maximumTerms)
    return { status: 'higher-order-QBM-term-cap-withheld' as const, scope, certificate: null };
  const f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    ids = new Set<string>(),
    featureIds = new Set<string>(),
    qIndex = new Map(qubits.map((q, i) => [q, i]));
  for (const x of r.featureValues) {
    if (!valid(x.id) || featureIds.has(x.id) || qIndex.has(x.id))
      throw new RangeError('Invalid feature ID');
    featureIds.add(x.id);
  }
  for (const t of r.terms) {
    if (
      !valid(t.id) ||
      ids.has(t.id) ||
      t.quantumFactors.length + t.featureIds.length < 1 ||
      t.quantumFactors.length + t.featureIds.length > r.maximumOrder ||
      new Set(t.quantumFactors.map((x) => x.qubit)).size !== t.quantumFactors.length ||
      new Set(t.featureIds).size !== t.featureIds.length ||
      t.featureIds.some((x) => !featureIds.has(x)) ||
      t.quantumFactors.some((x) => !qIndex.has(x.qubit) || !['X', 'Y', 'Z'].includes(x.pauli))
    )
      throw new RangeError('Invalid higher-order QBM term');
    ids.add(t.id);
    if (t.featureIds.length && t.quantumFactors.some((x) => x.pauli !== 'Z'))
      throw new RangeError('Discriminative feature terms require Z interactions');
    if (t.trainable && t.quantumFactors.some((x) => qIndex.get(x.qubit)! < L && x.pauli !== 'Z'))
      throw new RangeError(
        'Visible off-diagonal terms are fixed hyperparameters under surrogate clamping',
      );
  }
  try {
    const features = new Map(r.featureValues.map((x) => [x.id, f(x)])),
      full = new Map<string, SignedRational>(),
      projected = new Map<string, SignedRational>(),
      rows = [];
    const accumulate = (map: Map<string, SignedRational>, word: string, value: SignedRational) =>
      map.set(word, A.add(map.get(word) ?? A.f(0n), value));
    for (const t of r.terms) {
      let value = f(t.coefficient);
      for (const id of t.featureIds) value = A.mul(value, features.get(id)!);
      const word = Array<string>(N).fill('I');
      let vanish = false,
        sign = 1n;
      for (const x of t.quantumFactors) {
        const i = qIndex.get(x.qubit)!;
        word[i] = x.pauli;
        if (i < L) {
          if (x.pauli !== 'Z') vanish = true;
          else if (r.labelBits[i] === 1) sign = -sign;
        }
      }
      const fullWord = word.join(''),
        projectedWord = word.slice(L).join(''),
        clamped = vanish ? A.f(0n) : A.scale(value, sign);
      accumulate(full, fullWord, value);
      if (!vanish) accumulate(projected, projectedWord, clamped);
      rows.push({
        termId: t.id,
        interactionOrder: t.quantumFactors.length + t.featureIds.length,
        effectiveFullCoefficient: serializeSignedRational(value),
        fullWord,
        labelProjection: vanish ? ('vanishes-off-diagonal-label' as const) : ('retained' as const),
        projectedWord: vanish ? null : projectedWord,
        projectedCoefficient: serializeSignedRational(clamped),
        trainable: t.trainable,
      });
    }
    function census(map: Map<string, SignedRational>, n: number) {
      const identity = 'I'.repeat(n),
        offset = map.get(identity) ?? A.f(0n),
        terms = [...map]
          .filter(([key, v]) => key !== identity && v.n !== 0n)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      const l1 = terms.reduce((s, [, a]) => A.add(s, a.n < 0n ? A.neg(a) : a), A.f(0n));
      return {
        systemQubits: n,
        identityOffset: serializeSignedRational(offset),
        nonidentityTerms: terms.map(([word, a]) => ({
          word,
          coefficient: serializeSignedRational(a),
        })),
        shiftedPauliL1Normalization: serializeSignedRational(l1),
        nonidentityTermCount: terms.length,
      };
    }
    return {
      status: 'compiled-higher-order-QBM-clamping' as const,
      scope,
      certificate: {
        full: census(full, N),
        projected: census(projected, N - L),
        termRows: rows,
        featureValuesRequireQuantumRegisters: false as const,
        projectedOperatorIsNotPhysicalPostselectionOfGibbsState: true as const,
        exactLossGradientEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'higher-order-QBM-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
