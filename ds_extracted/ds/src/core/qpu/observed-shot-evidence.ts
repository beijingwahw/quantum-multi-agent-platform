import { BackendError } from '../../utils/errors.js';
import type { QpuSampleSet } from './quantum-backend.js';

/** Shot counts are evidence, not a default or an estimate of missing rows. */
export function validateObservedShotCounts(samples: QpuSampleSet, scope: string): number {
  if (!Array.isArray(samples.spins) || !Array.isArray(samples.occurrences))
    throw new BackendError(`${scope}: malformed sample histogram`);
  if (samples.spins.length === 0)
    throw new BackendError(`${scope}: returned 0 samples (0 spins); no frequency evidence`);
  if (samples.spins.length !== samples.occurrences.length)
    throw new BackendError(
      `${scope}: ${samples.spins.length} spins vs ${samples.occurrences.length} occurrences; mismatched count arrays`,
    );
  let total = 0;
  for (const [i, count] of samples.occurrences.entries()) {
    if (!Number.isSafeInteger(count) || count < 0)
      throw new BackendError(
        `${scope}: sample ${i} has a non-finite or negative occurrence count (${count}); counts must be nonnegative safe integers`,
      );
    total += count;
    if (!Number.isSafeInteger(total))
      throw new BackendError(`${scope}: total occurrences exceed safe integer range`);
  }
  if (total === 0)
    throw new BackendError(`${scope}: zero total occurrences; no frequency evidence`);
  return total;
}

/** Sparse rows and non-binary symbols are malformed observations, never +1 by implication. */
export function isObservedSpinRow(spins: unknown, nqubits: number): spins is number[] {
  if (!Array.isArray(spins) || spins.length !== nqubits) return false;
  for (let i = 0; i < nqubits; i++) if (spins[i] !== -1 && spins[i] !== 1) return false;
  return true;
}
