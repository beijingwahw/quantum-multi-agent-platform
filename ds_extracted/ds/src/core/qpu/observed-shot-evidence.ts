import { BackendError } from '../../utils/errors.js';
import type { QpuSampleSet } from './quantum-backend.js';

/** Shot counts are evidence, not a default or an estimate of missing rows. */
export function validateObservedShotCounts(
  samples: QpuSampleSet,
  scope: string,
  nqubits?: number,
): number {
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
  // All statistical consumers use the same provenance and rejection checks,
  // not just the primary assignment path. Metadata cannot change the actual
  // raw-read denominator or turn hybrid/injected evidence into hardware.
  if (typeof samples.realHardware !== 'boolean')
    throw new BackendError(`${scope}: invalid backend hardware declaration`);
  const origin = samples.executionOrigin;
  if (
    origin !== undefined &&
    (![
      'local-simulated',
      'injected-transport',
      'structured-provider-declared',
      'remote-hybrid-unattributed',
      'custom-gateway-unattributed',
      'legacy-adapter',
    ].includes(origin) ||
      (origin === 'structured-provider-declared') !== samples.realHardware)
  )
    throw new BackendError(
      `${scope}: explicit execution provenance contradicts hardware declaration`,
    );
  const program = samples.programmingEvidence,
    embedding = samples.embeddingEvidence;
  if (
    program !== undefined &&
    (typeof program.rangeDigest !== 'string' ||
      !/^[a-f0-9]{64}$/.test(program.rangeDigest) ||
      !Number.isSafeInteger(program.downscaleExponent) ||
      program.downscaleExponent < 0 ||
      program.downscaleExponent > 1074 ||
      !Array.isArray(program.providerReportedEnergies) ||
      program.providerReportedEnergies.length !== samples.spins.length ||
      Array.from(program.providerReportedEnergies).some((v) => !Number.isFinite(v)))
  )
    throw new BackendError(`${scope}: malformed programmed-energy evidence`);
  if (
    embedding !== undefined &&
    (typeof embedding.modelDigest !== 'string' ||
      !/^[a-f0-9]{64}$/.test(embedding.modelDigest) ||
      !Number.isSafeInteger(embedding.physicalQubits) ||
      embedding.physicalQubits < (nqubits ?? 1) ||
      !Number.isSafeInteger(embedding.brokenChainOccurrences) ||
      embedding.brokenChainOccurrences < 0 ||
      embedding.brokenChainOccurrences !==
        samples.spins.reduce(
          (sum, row, i) =>
            sum + (Array.isArray(row) && row.length === 0 ? samples.occurrences[i]! : 0),
          0,
        ))
  )
    throw new BackendError(`${scope}: malformed or miscounted minor-embedding evidence`);
  return total;
}

/** Sparse rows and non-binary symbols are malformed observations, never +1 by implication. */
export function isObservedSpinRow(spins: unknown, nqubits: number): spins is number[] {
  if (!Array.isArray(spins) || spins.length !== nqubits) return false;
  for (let i = 0; i < nqubits; i++) if (spins[i] !== -1 && spins[i] !== 1) return false;
  return true;
}
