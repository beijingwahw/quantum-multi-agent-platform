import {
  rewriteVerifiedCliffordTCircuit,
  type VerifiedCliffordTRewriteRequest,
} from './verified-clifford-t-rewrite.js';
import { selectEquivalentCliffordTCircuit } from './clifford-t-equivalent-selection.js';
export interface CommutingCliffordTRewriteRequest extends VerifiedCliffordTRewriteRequest {
  readonly maxCommutations: number;
}
/** Reorder only provably disjoint supports, then perform local rewrites.
 * The complete original circuit is independently compared with the final
 * candidate, so source reordering is not trusted as a substitute for proof. */
export function rewriteCommutingCliffordTCircuit(r: CommutingCliffordTRewriteRequest) {
  if (
    !Number.isSafeInteger(r.maxCommutations) ||
    r.maxCommutations < 0 ||
    r.maxCommutations > 4096 ||
    !Number.isSafeInteger(r.logicalQubits) ||
    r.logicalQubits < 1 ||
    r.logicalQubits > 3 ||
    !Number.isSafeInteger(r.maxWorkPerCircuit) ||
    r.maxWorkPerCircuit < 1 ||
    !Number.isSafeInteger(r.maxTotalWork) ||
    r.maxTotalWork < 1
  )
    throw new RangeError('Invalid bounded commuting rewrite controls');
  const k = 2 ** r.logicalQubits,
    perVerification = 2 * r.maxWorkPerCircuit + k * k;
  const reservedWork = 2 * perVerification;
  const common = {
    reservedWork,
    scope:
      'disjoint-support-reordering-and-exact-whole-composite-not-global-optimum-or-hardware' as const,
  };
  if (reservedWork > r.maxTotalWork)
    return {
      ...common,
      status: 'rewrite-work-budget-exhausted' as const,
      operations: r.reference,
      commutations: [],
      local: null,
      verification: null,
    };
  const order = r.reference.map((op) => ({ ...op, qubits: [...op.qubits] })),
    commutations: Array<{ leftOperationId: string; rightOperationId: string }> = [];
  // Decrease the number of inversions of minimum support index. Never
  // commute overlapping operations; no inference from gate names needed.
  let changed = true;
  while (changed && commutations.length < r.maxCommutations) {
    changed = false;
    for (let i = 0; i < order.length - 1 && commutations.length < r.maxCommutations; i++) {
      const a = order[i]!,
        b = order[i + 1]!;
      if (a.qubits.length === 0 || b.qubits.length === 0)
        throw new RangeError('Empty symbolic gate support');
      if (
        Math.min(...a.qubits) > Math.min(...b.qubits) &&
        a.qubits.every((x) => !b.qubits.includes(x))
      ) {
        commutations.push({ leftOperationId: a.id, rightOperationId: b.id });
        order[i] = b;
        order[i + 1] = a;
        changed = true;
      }
    }
  }
  const local = rewriteVerifiedCliffordTCircuit({
    ...r,
    reference: order,
    maxTotalWork: perVerification,
  });
  const verification = selectEquivalentCliffordTCircuit({
    ...r,
    candidates: [{ id: 'commuted-and-rewritten', operations: local.operations }],
    maxTotalWork: perVerification,
  });
  const accepted =
    verification.status === 'minimum-symbolic-cost-in-declared-equivalent-family' &&
    verification.selected.id === 'commuted-and-rewritten';
  return {
    ...common,
    status: accepted
      ? ('verified-commutation-and-rewrite' as const)
      : ('no-certified-cost-improvement' as const),
    operations: accepted ? local.operations : r.reference,
    commutations,
    commutationBudgetReached: commutations.length === r.maxCommutations,
    sourceMap: accepted
      ? local.sourceMap
      : r.reference.map((op) => ({ operationId: op.id, sourceOperationIds: [op.id] })),
    local,
    verification,
  };
}
