/** Conditional restriction of commuting Z-Pauli phases to a declared affine support. */
import { parseBinaryRow, gf2Rank, oddParity, binaryMaskToRow } from './binary-linear.js';
export interface AffineZSupport {
  /** Occupied support x = offset XOR sum_j generators[j] * y_j. Qubit 0 is character 0. */
  readonly offset: string;
  readonly generators: readonly string[];
}

export interface AffineZPhaseTerm {
  readonly id: string;
  /** Binary Z mask, same physical width as offset. */
  readonly zMask: string;
  /** Rotation exp(-i quarterTurns π Z^mask/8); exact period 16. */
  readonly quarterTurns: number;
  /** Only unconditional terms are supported. A control would make global phase relative. */
  readonly control?: null;
}

export interface AffineZPhaseBudget {
  readonly maxSupportStates: number;
  readonly maxParityChecks: number;
}

export interface AffineZPhaseReduction {
  readonly scope: 'declared-affine-support-uncontrolled';
  readonly support: AffineZSupport;
  /** Scalar phase exponent in exp(-i kπ/8), retained even for global-only restrictions. */
  readonly globalQuarterTurns: number;
  readonly terms: ReadonlyArray<{ id: string; freeMask: string; signedQuarterTurns: number }>;
  readonly restrictedRotations: ReadonlyArray<{ freeMask: string; quarterTurns: number }>;
  readonly supportDimension: number;
  readonly plannedSupportStates: string;
  readonly status: 'global-only' | 'non-global' | 'undetermined-budget';
  readonly effectiveGlobalQuarterTurns: number | null;
  readonly witness?: {
    readonly freeWord: string;
    readonly referenceQuarterTurns: number;
    readonly observedQuarterTurns: number;
  };
  readonly checkedSupportStates: number;
}

function mod16(x: number): number {
  return ((x % 16) + 16) % 16;
}

/** This is not a magic monotone nor a stabilizer-state test. It proves equivalent
 * diagonal action only on the supplied support; non-global action can be Clifford.
 * No controlled or noncommuting term may use this certificate. The retained scalar
 * phase is physically relevant if the operation is subsequently placed under control. */
export function reduceAffineZPhases(
  support: AffineZSupport,
  terms: readonly AffineZPhaseTerm[],
  budget: AffineZPhaseBudget,
): AffineZPhaseReduction {
  if (typeof support.offset !== 'string') throw new RangeError('invalid affine offset');
  const width = support.offset.length;
  if (
    !Number.isSafeInteger(width) ||
    width < 1 ||
    width > 256 ||
    !Number.isSafeInteger(budget.maxSupportStates) ||
    budget.maxSupportStates < 1 ||
    budget.maxSupportStates > 1_048_576 ||
    !Number.isSafeInteger(budget.maxParityChecks) ||
    budget.maxParityChecks < 1 ||
    budget.maxParityChecks > 100_000_000
  )
    throw new RangeError('invalid affine support dimensions or work budget');
  const offset = parseBinaryRow(support.offset, width, 'offset');
  const generators = Array.from(support.generators, (row) =>
    parseBinaryRow(row, width, 'generator'),
  );
  if (gf2Rank(generators) !== generators.length)
    throw new RangeError('affine support generators must be independent and nonzero');
  const dimension = generators.length;
  const planned = 1n << BigInt(dimension);
  const ids = new Set<string>();
  const grouped = new Map<bigint, number>();
  let global = 0;
  const restrictions = Array.from(terms, (term) => {
    if (
      typeof term.id !== 'string' ||
      !term.id.trim() ||
      ids.has(term.id) ||
      !Number.isSafeInteger(term.quarterTurns)
    )
      throw new RangeError('invalid or duplicate Z rotation term');
    const control: unknown = term.control;
    if (control !== undefined && control !== null)
      throw new RangeError(
        'controlled phase is outside the unconditional affine support certificate',
      );
    ids.add(term.id);
    const z = parseBinaryRow(term.zMask, width, 'Z');
    let freeMask = 0n;
    generators.forEach((row, j) => {
      if (oddParity(z & row)) freeMask |= 1n << BigInt(j);
    });
    const signedQuarterTurns = mod16(
      oddParity(z & offset) ? -term.quarterTurns : term.quarterTurns,
    );
    if (freeMask === 0n) global = mod16(global + signedQuarterTurns);
    else grouped.set(freeMask, mod16((grouped.get(freeMask) ?? 0) + signedQuarterTurns));
    return { id: term.id, freeMask: binaryMaskToRow(freeMask, dimension), signedQuarterTurns };
  });
  const classes: Array<{ mask: bigint; quarterTurns: number }> = [];
  for (const [mask, raw] of grouped) {
    // exp(-iπ χ)=-1 for either χ=±1, so eight quarter-turns are global.
    const turns = raw % 8;
    global = mod16(global + raw - turns);
    if (turns !== 0) classes.push({ mask, quarterTurns: turns });
  }
  classes.sort((a, b) => (a.mask < b.mask ? -1 : a.mask > b.mask ? 1 : 0));
  const common = {
    scope: 'declared-affine-support-uncontrolled' as const,
    support: { offset: support.offset, generators: [...support.generators] },
    globalQuarterTurns: global,
    terms: restrictions,
    restrictedRotations: classes.map((c) => ({
      freeMask: binaryMaskToRow(c.mask, dimension),
      quarterTurns: c.quarterTurns,
    })),
    supportDimension: dimension,
    plannedSupportStates: planned.toString(),
  };
  if (classes.length === 0)
    return {
      ...common,
      status: 'global-only',
      effectiveGlobalQuarterTurns: global,
      checkedSupportStates: 0,
    };
  if (
    planned > BigInt(budget.maxSupportStates) ||
    planned * BigInt(classes.length) > BigInt(budget.maxParityChecks)
  )
    return {
      ...common,
      status: 'undetermined-budget',
      effectiveGlobalQuarterTurns: null,
      checkedSupportStates: 0,
    };
  let reference = 0;
  for (let y = 0n; y < planned; y++) {
    let exponent = global;
    for (const c of classes)
      exponent = mod16(exponent + (oddParity(c.mask & y) ? -c.quarterTurns : c.quarterTurns));
    if (y === 0n) reference = exponent;
    else if (exponent !== reference)
      return {
        ...common,
        status: 'non-global',
        effectiveGlobalQuarterTurns: null,
        checkedSupportStates: Number(y + 1n),
        witness: {
          freeWord: binaryMaskToRow(y, dimension),
          referenceQuarterTurns: reference,
          observedQuarterTurns: exponent,
        },
      };
  }
  return {
    ...common,
    status: 'global-only',
    effectiveGlobalQuarterTurns: reference,
    checkedSupportStates: Number(planned),
  };
}
