/** k-interaction-angle QAOA parameterization for hypergraph costs. */
export interface InteractionTerm {
  readonly order: number;
  readonly coefficient: number;
  readonly id?: string;
}
export interface GroupedInteractionAngles {
  readonly orders: readonly number[];
  readonly angles: readonly number[];
  readonly termToGroup: readonly number[];
}
export function groupInteractionAngles(
  terms: readonly InteractionTerm[],
  anglesByOrder: ReadonlyMap<number, number> = new Map(),
): GroupedInteractionAngles {
  const orders = [...new Set(terms.map((term) => term.order))].sort((a, b) => a - b);
  if (orders.some((order) => !Number.isInteger(order) || order < 1))
    throw new RangeError('interaction order must be a positive integer');
  const index = new Map(orders.map((order, i) => [order, i]));
  const angles = orders.map((order) => anglesByOrder.get(order) ?? 0);
  return { orders, angles, termToGroup: terms.map((term) => index.get(term.order)!) };
}
export function expandGroupedAngles(
  grouped: GroupedInteractionAngles,
  terms: readonly InteractionTerm[],
): number[] {
  if (terms.length !== grouped.termToGroup.length)
    throw new RangeError('term/group length mismatch');
  return grouped.termToGroup.map((group) => {
    const angle = grouped.angles[group];
    if (angle === undefined) throw new RangeError(`missing angle group ${group}`);
    return angle;
  });
}
