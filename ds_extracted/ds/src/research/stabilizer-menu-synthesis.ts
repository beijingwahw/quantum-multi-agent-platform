import { createHash } from 'node:crypto';
import {
  buildStabilizerMeasurementSubgroup,
  exactWalshTransform,
  type StabilizerMeasurementMenuRequest,
} from './stabilizer-measurement-menu.js';
import type { StabilizerDiagonalPlanRequest } from './stabilizer-diagonal-plan.js';
export interface StabilizerMenuSynthesisRequest extends Omit<
  StabilizerMeasurementMenuRequest,
  'epsilon'
> {
  readonly maxSearchNodes: number;
  readonly candidateId: string;
}
const safe = (v: number) => Number.isSafeInteger(v) && v >= 0;
const id = (v: string) => typeof v === 'string' && v.trim().length > 0;
const count = (v: bigint) => {
  let n = 0;
  while (v) {
    v &= v - 1n;
    n++;
  }
  return n;
};
/** Exact bounded minimum setting cover within the declared stabilizer menu.
 * Convert its independently verified subgroup memberships into actual
 * integer diagonal tables, one owner per target Pauli term. A greedy
 * baseline remains feasible if enumeration exhausts its budget. This is
 * a setting-count objective, NOT the minimum variance/circuit-cost problem. */
export function synthesizeStabilizerMenuCandidate(r: StabilizerMenuSynthesisRequest) {
  const n = r.qubits;
  if (
    !safe(n) ||
    n < 1 ||
    n > 12 ||
    r.observable.length < 1 ||
    r.observable.length > 4096 ||
    r.settings.length > 64 ||
    r.settings.length * n * 2 ** n > 2_000_000 ||
    !safe(r.maxSearchNodes) ||
    r.maxSearchNodes < 1 ||
    r.maxSearchNodes > 1_000_000 ||
    !id(r.candidateId)
  )
    throw new RangeError('Invalid bounded stabilizer menu synthesis');
  const I = 'I'.repeat(n),
    seen = new Set<string>();
  let scalarOffset = 0;
  const terms: Array<{ pauli: string; coefficient: number }> = [];
  for (const t of r.observable) {
    if (
      typeof t.pauli !== 'string' ||
      t.pauli.length !== n ||
      /[^IXYZ]/.test(t.pauli) ||
      !Number.isSafeInteger(t.coefficient) ||
      seen.has(t.pauli)
    )
      throw new RangeError('Invalid or duplicate synthesis observable');
    seen.add(t.pauli);
    if (t.pauli === I) scalarOffset = t.coefficient;
    else if (t.coefficient !== 0) terms.push({ pauli: t.pauli, coefficient: t.coefficient });
  }
  const full = (1n << BigInt(terms.length)) - 1n,
    ids = new Set<string>();
  const bases = [...r.settings]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((s) => {
      if (!id(s.id) || ids.has(s.id))
        throw new RangeError('Invalid or duplicate synthesis setting');
      ids.add(s.id);
      const subgroup = buildStabilizerMeasurementSubgroup(n, s.generators);
      const membership = new Map(subgroup.map((v, i) => [v.word, { index: i, sign: v.sign }]));
      let cover = 0n;
      for (const [i, t] of terms.entries()) if (membership.has(t.pauli)) cover |= 1n << BigInt(i);
      return { ...s, membership, cover };
    });
  const union = bases.reduce((a, b) => a | b.cover, 0n);
  const modelDigest = createHash('sha256').update(JSON.stringify(r)).digest('hex');
  if (union !== full)
    return {
      modelDigest,
      status: 'infeasible-declared-menu' as const,
      missingTerms: terms.filter((_, i) => (union & (1n << BigInt(i))) === 0n).map((t) => t.pauli),
      lowerBound: null,
      selectedCount: null,
      greedyCount: null,
      searchNodes: 0,
      candidate: null,
    };
  const greedy: number[] = [];
  let covered = 0n;
  while (covered !== full) {
    let pick = -1,
      best = 0;
    for (const [i, b] of bases.entries()) {
      const added = count(b.cover & ~covered);
      if (added > best) {
        best = added;
        pick = i;
      }
    }
    if (pick < 0) throw new Error('Feasible cover lost in greedy synthesis');
    greedy.push(pick);
    covered |= bases[pick]!.cover;
  }
  const maxCover = Math.max(0, ...bases.map((b) => count(b.cover)));
  let lower = terms.length === 0 ? 0 : Math.ceil(terms.length / maxCover);
  let selected = [...greedy],
    nodes = 0,
    exhausted = false,
    proven = lower === greedy.length;
  const workExhausted = () => exhausted;
  const suffix = Array.from({ length: bases.length + 1 }, () => 0n);
  for (let i = bases.length - 1; i >= 0; i--) suffix[i] = suffix[i + 1]! | bases[i]!.cover;
  function search(k: number, start: number, chosen: number[], mask: bigint): number[] | null {
    if (nodes >= r.maxSearchNodes) {
      exhausted = true;
      return null;
    }
    nodes++;
    if (mask === full) return [...chosen];
    if (
      chosen.length === k ||
      bases.length - start < k - chosen.length ||
      (mask | suffix[start]!) !== full
    )
      return null;
    for (let i = start; i <= bases.length - (k - chosen.length); i++) {
      const next = mask | bases[i]!.cover;
      if (next === mask) continue;
      chosen.push(i);
      const found = search(k, i + 1, chosen, next);
      chosen.pop();
      if (found) return found;
      if (exhausted) return null;
    }
    return null;
  }
  if (!proven)
    for (let k = lower; k < greedy.length; k++) {
      const found = search(k, 0, [], 0n);
      if (found) {
        selected = found;
        lower = k;
        proven = true;
        break;
      }
      if (workExhausted()) break;
      lower = k + 1;
      if (lower === greedy.length) proven = true;
    }
  const candidateSettings: Array<
    StabilizerDiagonalPlanRequest['candidates'][number]['settings'][number]
  > = [];
  const assigned = new Set<string>();
  for (const i of selected) {
    const b = bases[i]!,
      coeff = new Array<bigint>(2 ** n).fill(0n);
    for (const t of terms) {
      const m = b.membership.get(t.pauli);
      if (!m || assigned.has(t.pauli)) continue;
      coeff[m.index] = BigInt(t.coefficient) * m.sign;
      assigned.add(t.pauli);
    }
    const diag = exactWalshTransform(coeff);
    if (
      diag.some((v) => v > BigInt(Number.MAX_SAFE_INTEGER) || v < -BigInt(Number.MAX_SAFE_INTEGER))
    )
      throw new RangeError('Synthesized diagonal coefficient exceeds safe integer range');
    candidateSettings.push({
      id: b.id,
      generators: [...b.generators],
      diagonalValues: diag.map(Number),
    });
  }
  if (assigned.size !== terms.length)
    throw new Error('Synthesized cover omitted an observable term');
  return {
    modelDigest,
    status: proven
      ? ('exact-minimum-setting-cover' as const)
      : ('bounded-feasible-setting-cover' as const),
    missingTerms: [],
    lowerBound: lower,
    selectedCount: selected.length,
    greedyCount: greedy.length,
    searchNodes: nodes,
    candidate: { id: r.candidateId, scalarOffset, settings: candidateSettings },
  };
}
