/**
 * qLDPC / surface code catalog for fault-tolerance resource estimation.
 *
 * Every entry carries its published source; thresholds are circuit-level
 * pseudo-thresholds used as estimation inputs, not precision claims.
 */

import { FtQaoaError, requireThat } from "../core/errors.js";

export interface CodeSpec {
  readonly id: string;
  readonly family: "surface" | "gross";
  /** Data physical qubits n. */
  readonly n: number;
  /** Logical qubits k. */
  readonly k: number;
  /** Code distance d. */
  readonly d: number;
  /** Syndrome ancilla qubits per code block. */
  readonly ancilla: number;
  /** Syndrome bits extracted per round per block (independent checks). */
  readonly checks: number;
  /** Circuit-level pseudo-threshold (estimation input, see source). */
  readonly threshold: number;
  readonly source: string;
}

/**
 * Rotated surface code [[d^2, 1, d]].
 * Threshold default 0.6% reflects commonly cited circuit-level values
 * (Fowler et al., Phys. Rev. A 86, 032324 (2012) and follow-ups).
 */
export function surfaceCode(d: number, threshold = 0.006): CodeSpec {
  if (!Number.isSafeInteger(d) || d < 2 || !Number.isSafeInteger(d * d)) {
    throw new FtQaoaError("CODE_DISTANCE_INVALID", `surface distance must be an integer >= 2, got ${d}`);
  }
  requireThat(Number.isFinite(threshold) && threshold > 0 && threshold <= 1, "CODE_THRESHOLD_INVALID", "code threshold must be in (0, 1]");
  return {
    id: `surface-d${d}`,
    family: "surface",
    n: d * d,
    k: 1,
    d,
    ancilla: d * d - 1,
    checks: d * d - 1,
    threshold,
    source: "Fowler et al., Phys. Rev. A 86, 032324 (2012)",
  };
}

/**
 * IBM "gross" bivariate bicycle code [[144, 12, 12]]: 144 data qubits,
 * weight-6 stabilizers, 144 syndrome ancillas (288 qubits per block),
 * BP+OSD circuit-level pseudo-threshold reported in the 0.6-0.8% range.
 */
export function grossCode(threshold = 0.007): CodeSpec {
  requireThat(Number.isFinite(threshold) && threshold > 0 && threshold <= 1, "CODE_THRESHOLD_INVALID", "code threshold must be in (0, 1]");
  return {
    id: "gross-bb-144-12-12",
    family: "gross",
    n: 144,
    k: 12,
    d: 12,
    ancilla: 144,
    checks: 144,
    threshold,
    source: "Bravyi et al., Nature 627, 778-783 (2024); arXiv:2308.07915",
  };
}

/** Validate declared resource dimensions before any count or error arithmetic. */
export function requireCodeSpec(code: CodeSpec): void {
  requireThat(
    [code.n, code.k, code.d].every(v => Number.isSafeInteger(v) && v >= 1)
      && code.k <= code.n && code.d <= code.n
      && [code.ancilla, code.checks].every(v => Number.isSafeInteger(v) && v >= 0),
    "CODE_DIMENSIONS_INVALID", "code dimensions must be safe nonnegative integers with 1 <= k,d <= n",
  );
  requireThat(Number.isFinite(code.threshold) && code.threshold > 0 && code.threshold <= 1,
    "CODE_THRESHOLD_INVALID", "code threshold must be in (0, 1]");
}

/** Number of code blocks needed to hold `logicalQubits` logical qubits. */
export function blocksFor(logicalQubits: number, code: CodeSpec): number {
  requireThat(
    Number.isSafeInteger(logicalQubits) && logicalQubits >= 1,
    "LOGICAL_QUBITS_INVALID",
    `logical qubit count must be an integer >= 1 (0 blocks would silently zero every resource), got ${logicalQubits}`,
  );
  requireCodeSpec(code);
  return Number((BigInt(logicalQubits) + BigInt(code.k) - 1n) / BigInt(code.k));
}

export interface LogicalErrorModel {
  /** Prefactor A in eps_L = A * (p/p_th)^{floor(d/2)+1} per syndrome round. */
  readonly amplitude: number;
}

export const DEFAULT_LOGICAL_ERROR_MODEL: LogicalErrorModel = { amplitude: 0.1 };

/**
 * Heuristic logical error per syndrome round:
 *   eps_L = A * (p_phys / p_th)^{floor(d/2)+1}.
 *
 * This is the standard below-threshold power-law suppression shape; A and the
 * exponent are estimation inputs, deliberately exposed (not hidden constants).
 */
export function logicalErrorPerRound(
  code: CodeSpec,
  pPhys: number,
  model: LogicalErrorModel = DEFAULT_LOGICAL_ERROR_MODEL,
): number {
  requireCodeSpec(code);
  requireThat(Number.isFinite(pPhys) && pPhys >= 0 && pPhys <= 1
    && Number.isFinite(model.amplitude) && model.amplitude >= 0 && model.amplitude <= 1,
    "LOGICAL_ERROR_INPUT_INVALID", "physical error probability and model amplitude must be in [0, 1]");
  const exponent = Math.floor(code.d / 2) + 1;
  const score = model.amplitude * Math.pow(pPhys / code.threshold, exponent);
  requireThat(Number.isFinite(score) && score >= 0, "RESOURCE_NUMERIC_RANGE", "logical error model score exceeds finite range");
  return score;
}

/** Total physical qubits (data + ancilla) for a given block count. */
export function physicalQubits(blocks: number, code: CodeSpec): number {
  requireCodeSpec(code);
  requireThat(Number.isSafeInteger(blocks) && blocks >= 0, "CODE_BLOCKS_INVALID", "block count must be a safe nonnegative integer");
  const total = BigInt(blocks) * (BigInt(code.n) + BigInt(code.ancilla));
  requireThat(total <= BigInt(Number.MAX_SAFE_INTEGER), "RESOURCE_COUNT_OVERFLOW", "physical qubit count exceeds safe integer range");
  return Number(total);
}
