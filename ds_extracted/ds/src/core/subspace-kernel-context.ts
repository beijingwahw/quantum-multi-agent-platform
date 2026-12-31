import { QuantumEngineError } from '../utils/errors.js';
import { validateAnnealOptions } from './solver-common.js';

interface FiberPartition {
  readonly order: Int32Array;
  readonly runs: Int32Array;
}

/** Validate the complete compact partition before the first amplitude write.
 * O(dim + runs), invoked once at an evolution boundary, never inside the
 * trusted per-layer or per-step kernel. */
export function validateFiberGroup(
  dim: number,
  group: FiberPartition,
  beta: number,
  laplacian: boolean,
): void {
  if (!Number.isFinite(beta)) throw new QuantumEngineError('Invalid fiber mixer phase');
  if (group.order.length !== dim || group.runs.length % 2 !== 0)
    throw new QuantumEngineError('Invalid fiber partition dimensions');
  const seen = new Uint8Array(dim);
  for (const index of group.order) {
    if (index < 0 || index >= dim || seen[index])
      throw new QuantumEngineError('Invalid fiber state permutation');
    seen[index] = 1;
  }
  let end = 0;
  for (let r = 0; r < group.runs.length; r += 2) {
    const start = group.runs[r]!,
      next = group.runs[r + 1]!;
    if (start < end || next <= start || next > dim)
      throw new QuantumEngineError('Invalid fiber interval partition');
    const k = next - start;
    if (!Number.isFinite(beta * (laplacian ? k : k - 1)))
      throw new QuantumEngineError('Fiber mixer phase overflow');
    end = next;
  }
}

export function validateSubspaceAnnealingContext(
  model: {
    readonly dimension: number;
    readonly mixers: readonly FiberPartition[];
    readonly mixerHamiltonian?: 'adjacency' | 'laplacian';
  },
  energies: Float64Array,
  tau: number,
  steps: number,
): void {
  validateAnnealOptions(tau, steps);
  const dim = model.dimension;
  if (!Number.isSafeInteger(dim) || dim < 1 || dim > 2 ** 30 || energies.length !== dim)
    throw new QuantumEngineError('Invalid annealing spectrum dimension');
  const dt = tau / steps,
    increment = dt / steps;
  if (!(increment > 0)) throw new QuantumEngineError('Annealing recurrent phase time underflow');
  for (const e of energies)
    if (!Number.isFinite(e) || !Number.isFinite(e * dt))
      throw new QuantumEngineError('Annealing spectrum phase overflow or nonfinite value');
  const maxBeta = (1 - 1 / steps) * dt;
  for (const group of model.mixers)
    validateFiberGroup(dim, group, maxBeta, model.mixerHamiltonian === 'laplacian');
}

/** Copy the exact live views, not their potentially oversized backing buffers.
 * Preserve SAB ownership for parallel dispatch. As with other typed-array
 * APIs, callers must not concurrently mutate a SAB from another thread
 * during the synchronous snapshot itself. */
export function snapshotFiberGroups<G extends FiberPartition>(groups: readonly G[]): G[] {
  function copy(source: Int32Array): Int32Array {
    if (typeof SharedArrayBuffer === 'function' && source.buffer instanceof SharedArrayBuffer) {
      const own = new Int32Array(new SharedArrayBuffer(source.byteLength));
      own.set(source);
      return own;
    }
    return source.slice();
  }
  return groups.map((group) => ({ ...group, order: copy(group.order), runs: copy(group.runs) }));
}
