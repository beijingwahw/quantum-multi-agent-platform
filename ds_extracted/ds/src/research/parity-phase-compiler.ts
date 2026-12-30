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
