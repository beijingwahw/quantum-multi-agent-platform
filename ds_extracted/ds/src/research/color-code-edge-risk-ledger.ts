import type { ColorCodeMovableTreeCandidate } from './color-code-movable-tree-menu.js';
export interface ColorCodeEdgeRiskBound {
  readonly edge: readonly [string, string];
  /** Upper event probability in units of the declared risk denominator. */
  readonly xxUpperUnits: number;
  readonly zzUpperUnits: number;
}
/** A complete declared per-edge/per-parity event upper-bound ledger.
 * Sum all measurement event upper bounds using Boole's union bound;
 * cross-event independence is not required. Shared tree extensions charge
 * both XX and ZZ, as distinct phase measurements. */
export function buildColorCodeEdgeRiskLedger(
  edges: ReadonlyArray<readonly [string, string]>,
  risk: readonly ColorCodeEdgeRiskBound[],
  denominator: number,
) {
  if (
    !Number.isSafeInteger(denominator) ||
    denominator < 1 ||
    denominator > 1_000_000_000 ||
    risk.length !== edges.length
  )
    throw new RangeError('Invalid complete edge risk ledger');
  const key = (a: string, b: string) => JSON.stringify(a < b ? [a, b] : [b, a]),
    known = new Set(edges.map(([a, b]) => key(a, b))),
    map = new Map<string, ColorCodeEdgeRiskBound>();
  const safe = (x: number) => Number.isSafeInteger(x) && x >= 0 && x <= denominator;
  if (known.size !== edges.length) throw new RangeError('Duplicate risk graph edge');
  for (const row of risk) {
    const k = key(row.edge[0], row.edge[1]);
    if (!known.has(k) || map.has(k) || !safe(row.xxUpperUnits) || !safe(row.zzUpperUnits))
      throw new RangeError('Invalid per-edge risk bound');
    map.set(k, row);
  }
  const charge = (path: readonly string[], parity: 'XX' | 'ZZ') => {
    let total = 0;
    for (let i = 1; i < path.length; i++) {
      const row = map.get(key(path[i - 1]!, path[i]!));
      if (!row) throw new RangeError('Risk path edge absent');
      total += parity === 'XX' ? row.xxUpperUnits : row.zzUpperUnits;
    }
    if (!Number.isSafeInteger(total))
      throw new RangeError('Edge risk arithmetic exceeded safe budget');
    return total;
  };
  return {
    riskDenominator: denominator,
    riskUnits(g: ColorCodeMovableTreeCandidate) {
      const control = charge(g.controlPath, 'ZZ'),
        target = charge(g.targetPath, 'XX');
      return {
        controlZZUpperUnits: control,
        targetXXUpperUnits: target,
        totalUpperUnits: control + target,
      };
    },
  };
}
