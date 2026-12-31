/** Exact diagonal Clifford+T parity-phase compilation. The bounded
 * compute/phase/uncompute schedule shares CNOT parity updates within
 * one target wire; all phases are integer powers of exp(i*pi/4). */
export interface ParityPhaseTerm {
  readonly qubits: readonly number[];
  readonly exponent: number;
}
export interface ParityPhaseRequest {
  readonly qubitCount: number;
  readonly terms: readonly ParityPhaseTerm[];
  readonly maxGates: number;
}
export type ParityPhaseGate =
  | { readonly type: 'cx'; readonly control: number; readonly target: number }
  | { readonly type: 'phase'; readonly target: number; readonly exponent: number };
const mod8 = (x: number) => ((x % 8) + 8) % 8;
function normalize(r: ParityPhaseRequest) {
  if (
    !Number.isSafeInteger(r.qubitCount) ||
    r.qubitCount < 1 ||
    r.qubitCount > 32 ||
    r.terms.length > 2048 ||
    !Number.isSafeInteger(r.maxGates) ||
    r.maxGates < 0 ||
    r.maxGates > 100000
  )
    throw new RangeError('Invalid bounded parity phase compiler request');
  const result = new Map<bigint, number>();
  for (const t of r.terms) {
    if (
      t.qubits.length < 1 ||
      t.qubits.length > r.qubitCount ||
      new Set(t.qubits).size !== t.qubits.length ||
      Array.from(t.qubits).some((q) => !Number.isInteger(q) || q < 0 || q >= r.qubitCount) ||
      !Number.isSafeInteger(t.exponent) ||
      Math.abs(t.exponent) > 1_000_000
    )
      throw new RangeError('Invalid parity phase term');
    const mask = t.qubits.reduce((m, q) => m | (1n << BigInt(q)), 0n);
    result.set(mask, mod8((result.get(mask) ?? 0) + t.exponent));
  }
  for (const [mask, e] of result) if (e === 0) result.delete(mask);
  return result;
}
const pop = (x: bigint) => {
  let n = 0;
  while (x) {
    x &= x - 1n;
    n++;
  }
  return n;
};
/** Replay symbolic GF(2) wire parities and mod-8 phases independently
 * of the compiler's chosen target/scheduling order. Exact identity
 * of the phase polynomial is sufficient for diagonal unitary equality. */
export function verifyParityPhaseCircuit(r: ParityPhaseRequest, gates: readonly ParityPhaseGate[]) {
  const expected = normalize(r);
  if (gates.length > r.maxGates) return false;
  const wire = Array.from({ length: r.qubitCount }, (_, i) => 1n << BigInt(i));
  const observed = new Map<bigint, number>();
  const valid = (q: number) => Number.isInteger(q) && q >= 0 && q < r.qubitCount;
  for (const g of gates) {
    if (!valid(g.target) || !['cx', 'phase'].includes(g.type)) return false;
    if (g.type === 'cx') {
      if (!valid(g.control) || g.control === g.target) return false;
      wire[g.target] = wire[g.target]! ^ wire[g.control]!;
    } else {
      if (!Number.isInteger(g.exponent) || g.exponent < 1 || g.exponent > 7) return false;
      const m = wire[g.target]!;
      observed.set(m, mod8((observed.get(m) ?? 0) + g.exponent));
    }
  }
  if (wire.some((m, i) => m !== 1n << BigInt(i))) return false;
  for (const [m, e] of observed) if (e !== (expected.get(m) ?? 0)) return false;
  for (const [m, e] of expected) if (e !== (observed.get(m) ?? 0)) return false;
  return true;
}
export function compileParityPhaseCircuit(r: ParityPhaseRequest) {
  const terms = normalize(r);
  const groups = new Map<number, Array<{ support: bigint; exponent: number }>>();
  let originalCnot = 0,
    originalT = 0;
  for (const t of r.terms) {
    if (mod8(t.exponent) === 0) continue;
    originalCnot += 2 * (t.qubits.length - 1);
    originalT += mod8(t.exponent) % 2;
  }
  let reducedNaiveCnot = 0,
    optimizedT = 0;
  for (const [mask, exponent] of terms) {
    let target = 0;
    while ((mask & (1n << BigInt(target))) === 0n) target++;
    const support = mask ^ (1n << BigInt(target));
    const list = groups.get(target) ?? [];
    list.push({ support, exponent });
    groups.set(target, list);
    reducedNaiveCnot += 2 * pop(support);
    optimizedT += exponent % 2;
  }
  const gates: ParityPhaseGate[] = [];
  function append(g: ParityPhaseGate) {
    if (gates.length === r.maxGates) throw new RangeError('Parity phase gate budget exceeded');
    gates.push(g);
  }
  let optimizedCnot = 0;
  for (const [target, list] of groups) {
    let current = 0n;
    function update(next: bigint) {
      const delta = current ^ next;
      for (let q = 0; q < r.qubitCount; q++)
        if ((delta & (1n << BigInt(q))) !== 0n) {
          append({ type: 'cx', control: q, target });
          optimizedCnot++;
        }
      current = next;
    }
    // Nearest parity in Hamming distance; each group's transitions form a
    // closed walk so they can never exceed separate compute/uncompute cost.
    const pending = [...list];
    while (pending.length) {
      let best = 0,
        cost = pop(current ^ pending[0]!.support);
      for (let i = 1; i < pending.length; i++) {
        const v = pop(current ^ pending[i]!.support);
        if (v < cost || (v === cost && pending[i]!.support < pending[best]!.support)) {
          best = i;
          cost = v;
        }
      }
      const next = pending.splice(best, 1)[0]!;
      update(next.support);
      append({ type: 'phase', target, exponent: next.exponent });
    }
    update(0n);
  }
  if (
    optimizedCnot > reducedNaiveCnot ||
    optimizedT > originalT ||
    !verifyParityPhaseCircuit(r, gates)
  )
    throw new Error('Parity phase compilation violated exact symbolic replay or cost invariant');
  return {
    gates,
    originalCnot,
    originalT,
    reducedNaiveCnot,
    optimizedCnot,
    optimizedT,
    originalTerms: r.terms.length,
    reducedTerms: terms.size,
    scope: 'exact-logical-parity-phase-circuit-no-routing-or-calibrated-cost' as const,
  };
}

/** Four-wire instance of the punctured Reed-Muller T-count theorem
 * (arXiv:1601.07363v2): the binary null mask code is repetition RM(0,4)*.
 * All 15 nonzero parities sum to zero modulo eight, so complementing
 * every coefficient parity is an exactly equivalent alternative.
 * Keep both costs; the lower T count need not minimize CNOTs. */
export function optimizeFourQubitParityTCount(r: ParityPhaseRequest) {
  if (r.qubitCount !== 4)
    throw new RangeError('Exact four-qubit T-count optimizer requires four wires');
  const coefficients = normalize(r);
  const baseline = compileParityPhaseCircuit(r);
  const shifted: ParityPhaseTerm[] = [];
  for (let mask = 1; mask < 16; mask++) {
    const exponent = mod8((coefficients.get(BigInt(mask)) ?? 0) - 1);
    if (exponent !== 0)
      shifted.push({
        qubits: Array.from({ length: 4 }, (_, q) => q).filter((q) => mask & (1 << q)),
        exponent,
      });
  }
  const odd = baseline.optimizedT;
  const minimumOddT = Math.min(odd, 15 - odd);
  // Independently compare complete phase functions for all sixteen inputs.
  for (let x = 0; x < 16; x++) {
    let a = 0,
      b = 0;
    for (const [m, e] of coefficients) a += e * (pop(m & BigInt(x)) % 2);
    for (const t of shifted) b += t.exponent * t.qubits.reduce((v, q) => v ^ ((x >> q) & 1), 0);
    if (mod8(a) !== mod8(b)) throw new Error('Four-wire null parity replay failed');
  }
  if (odd <= 15 - odd)
    return {
      baseline,
      tOptimized: baseline,
      changed: false,
      minimumOddT,
      scope: 'exact-four-wire-ancilla-free-CNOT-T-phase-model-not-global-circuit-optimum' as const,
    };
  const optimized = compileParityPhaseCircuit({ ...r, terms: shifted });
  if (optimized.optimizedT !== minimumOddT)
    throw new Error('Four-wire Reed-Muller T-count mismatch');
  return {
    baseline,
    tOptimized: optimized,
    changed: true,
    minimumOddT,
    scope: 'exact-four-wire-ancilla-free-CNOT-T-phase-model-not-global-circuit-optimum' as const,
  };
}

/** Five-wire version of Amy–Mosca RM(1,5)* exact T minimization.
 * Every constant or linear Boolean generator on parity masks has
 * an integer zero-polynomial lift (sum of its parities is a multiple
 * of eight for all 32 inputs). Enumerate all 64 affine codewords. */
export function optimizeFiveQubitParityTCount(r: ParityPhaseRequest) {
  if (r.qubitCount !== 5)
    throw new RangeError('Exact five-qubit T-count optimizer requires five wires');
  const coefficients = normalize(r),
    baseline = compileParityPhaseCircuit(r);
  let minimumOddT = Infinity,
    bestWord = 0;
  const candidates: Array<{ word: number; terms: ParityPhaseTerm[] }> = [];
  for (let word = 0; word < 64; word++) {
    const terms: ParityPhaseTerm[] = [];
    let odd = 0;
    for (let mask = 1; mask < 32; mask++) {
      // Lift a binary affine sum as an integer sum of the generators.
      let shift = (word >> 5) & 1;
      for (let axis = 0; axis < 5; axis++) if (word & (1 << axis) && mask & (1 << axis)) shift++;
      const exponent = mod8((coefficients.get(BigInt(mask)) ?? 0) - shift);
      if (exponent !== 0)
        terms.push({
          qubits: Array.from({ length: 5 }, (_, q) => q).filter((q) => mask & (1 << q)),
          exponent,
        });
      odd += exponent % 2;
    }
    if (odd < minimumOddT) {
      minimumOddT = odd;
      candidates.length = 0;
    }
    if (odd === minimumOddT) candidates.push({ word, terms });
  }
  let best: ReturnType<typeof compileParityPhaseCircuit> | null = null;
  for (const c of candidates) {
    let compiled;
    try {
      compiled = compileParityPhaseCircuit({ ...r, terms: c.terms });
    } catch (e) {
      if (e instanceof RangeError && e.message.includes('gate budget')) continue;
      throw e;
    }
    if (!best || compiled.optimizedCnot < best.optimizedCnot) {
      best = compiled;
      bestWord = c.word;
    }
  }
  if (!best) throw new RangeError('Five-wire minimum-T candidate exceeds declared gate budget');
  // Replay complete phase functions independently of the raw polynomial.
  for (let x = 0; x < 32; x++) {
    const expected = mod8(
      [...coefficients].reduce((a, [m, e]) => a + e * (pop(m & BigInt(x)) % 2), 0),
    );
    let state = x,
      phase = 0;
    for (const g of best.gates) {
      if (g.type === 'cx') state ^= ((state >> g.control) & 1) << g.target;
      else phase = mod8(phase + g.exponent * ((state >> g.target) & 1));
    }
    if (state !== x || phase !== expected)
      throw new Error('Five-wire Reed-Muller candidate failed basis replay');
  }
  return {
    baseline,
    tOptimized: best,
    minimumOddT,
    selectedAffineWord: bestWord,
    candidatesExamined: 64,
    scope: 'exact-five-wire-ancilla-free-CNOT-T-phase-model-not-global-circuit-optimum' as const,
  };
}
