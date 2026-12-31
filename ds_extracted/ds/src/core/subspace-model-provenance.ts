import { createHash } from 'node:crypto';
import { endianness } from 'node:os';
import type { SubspaceModel } from './subspace-optimizer.js';

/** Digest the actual canonical basis and evidence, including exact-cost ranks.
 * Length prefixes avoid concatenation ambiguity. Arrays are encoded little
 * endian; on common LE hosts hash the live view without copying. */
export function subspaceModelDigest(m: SubspaceModel): string {
  const h = createHash('sha256').update('subspace-canonical-model-v1\n');
  const field = (x: string) => {
    h.update(String(Buffer.byteLength(x)) + ':');
    h.update(x);
  };
  const metadata = JSON.stringify({
    m: m.m,
    n: m.n,
    dimension: m.dimension,
    mixer: m.mixerHamiltonian ?? 'adjacency',
    ...(m.mixerTopology === undefined ? {} : { mixerTopology: m.mixerTopology }),
    optimum: m.optimalWelfare,
    taskIds: m.problem.taskIds,
    agentIds: m.problem.agentIds,
    weights: m.problem.weights,
    ineligible: m.problem.ineligible,
    couplings: Array.from(m.problem.couplings),
    penaltyOneHot: m.problem.penaltyOneHot,
    penaltyCapacity: m.problem.penaltyCapacity,
    exact: m.exactCenteredCost !== undefined,
  });
  field(metadata);
  const raw = (a: Int32Array | Float64Array) => {
    field(a instanceof Int32Array ? 'i32' : 'f64');
    field(String(a.length));
    if (endianness() === 'LE') h.update(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
    else {
      const b = Buffer.allocUnsafe(a.byteLength);
      if (a instanceof Int32Array) for (let i = 0; i < a.length; i++) b.writeInt32LE(a[i]!, i * 4);
      else for (let i = 0; i < a.length; i++) b.writeDoubleLE(a[i]!, i * 8);
      h.update(b);
    }
  };
  raw(m.energies);
  raw(m.assignmentAt);
  field(String(m.mixers.length));
  for (const g of m.mixers) {
    field(g.label);
    raw(g.order);
    raw(g.runs);
  }
  const exact = m.exactCenteredCost;
  if (exact) {
    raw(exact.normalized);
    raw(exact.rank);
    if (
      typeof exact.minimumEnergyUnits !== 'bigint' ||
      typeof exact.maximumEnergyUnits !== 'bigint'
    )
      throw new TypeError('Invalid exact energy extrema type');
    field(exact.minimumEnergyUnits.toString());
    field(exact.maximumEnergyUnits.toString());
    field(String(exact.phaseResolutionCollisions));
    field(String(exact.energyUnits.length));
    for (let start = 0; start < exact.energyUnits.length; start += 256) {
      const units = exact.energyUnits.slice(start, start + 256);
      if (units.some((v) => typeof v !== 'bigint'))
        throw new TypeError('Invalid exact energy unit type');
      field(units.map((v) => v.toString()).join(','));
    }
  }
  return h.digest('hex');
}
