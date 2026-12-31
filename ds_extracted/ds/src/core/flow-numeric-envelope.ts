import { MechanismError } from '../utils/errors.js';
/** Conservative supported numeric domain; keep ample binary64 headroom in
 * path, capacity and objective totals. This is not a proof of SPFA convergence
 * or a replacement for an exact optimality witness. Typical scheduling units
 * are many orders of magnitude below this bound. */
const HEADROOM = 2 ** 1020;
export function validateFlowNodeCount(n: number): void {
  if (!Number.isSafeInteger(n) || n < 0 || n > 1_000_000)
    throw new MechanismError('Flow node count must be a bounded nonnegative safe integer');
}
export function validateFlowEndpoint(n: number, i: number): void {
  if (!Number.isSafeInteger(i) || i < 0 || i >= n)
    throw new MechanismError('Flow node out of range: ' + String(i));
}
export class FlowNumericEnvelope {
  private edgeCount = 0;
  private maxCapacity = 0;
  private maxCost = 0;
  private maxCapacityCost = 0;
  private readonly nodes: number;
  constructor(nodes: number) {
    this.nodes = nodes;
  }
  /** Validate all known bounds before either residual arc is appended. */
  include(capacity: number, cost: number): void {
    if (!Number.isFinite(capacity) || capacity < 0)
      throw new MechanismError('Flow cap must be finite and nonnegative');
    if (!Number.isFinite(cost)) throw new MechanismError('Flow cost must be finite');
    const e = this.edgeCount + 1,
      c = Math.max(this.maxCapacity, capacity),
      w = Math.max(this.maxCost, Math.abs(cost)),
      p = Math.max(this.maxCapacityCost, capacity * Math.abs(cost));
    // Every original capacity and cost-capacity contribution fits the same
    // conservative aggregate bound. The path guard also prices up to n+2
    // passes over both directions of every original edge for BF initialization.
    if (c > HEADROOM / e || p > HEADROOM / e || w > HEADROOM / (this.nodes + 2) / (2 * e))
      throw new MechanismError(
        'Flow input exceeds conservative finite aggregate arithmetic envelope',
      );
    this.edgeCount = e;
    this.maxCapacity = c;
    this.maxCost = w;
    this.maxCapacityCost = p;
  }
}
