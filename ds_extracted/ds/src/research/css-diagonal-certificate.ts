/** Exact small-code diagonal logical-action certificate for positive CSS stabilizers. */
export interface CssDiagonalPhaseTerm {
  /** Adds the exponent when every listed qubit is 1; empty support is global phase. */
  readonly qubits: readonly number[];
  readonly exponent: number;
}

export interface CssDiagonalCertificateRequest {
  readonly physicalQubits: number;
  /** Binary row strings, index 0 is physical qubit 0. Independent +1 generators. */
  readonly xChecks: readonly string[];
  readonly zChecks: readonly string[];
  /** Independent representatives of a basis of ker(Z) / span(X). */
  readonly logicalX: readonly string[];
  /** Phases are integer multiples of 2π / modulus. */
  readonly modulus: number;
  readonly phaseTerms: readonly CssDiagonalPhaseTerm[];
  readonly maxBasisStates: number;
  readonly maxPhaseTermChecks: number;
  /** Little-endian logical word order; compared up to a common global phase. */
  readonly expectedLogicalPhases?: readonly number[];
}

export interface CssDiagonalCertificate {
  readonly status: 'certified' | 'not-preserved' | 'logical-target-mismatch' | 'budget-exceeded';
  readonly logicalQubits: number;
  /** True for products of single-qubit diagonal gates and global phase only. */
  readonly singleQubitTransversal: boolean;
  readonly plannedBasisStates: string;
  readonly plannedPhaseTermChecks: string;
  readonly checkedBasisStates: number;
  readonly logicalPhases: readonly number[] | null;
  readonly matchesExpected: boolean | null;
  readonly witness?: {
    readonly logicalIndex: number;
    readonly physicalBasis?: string;
    readonly expectedExponent: number;
    readonly observedExponent: number;
  };
}

function parseRows(rows: readonly string[], n: number, label: string): bigint[] {
  return Array.from(rows, (row) => {
    if (typeof row !== 'string' || row.length !== n || /[^01]/.test(row)) {
      throw new RangeError(`Invalid ${label} binary row`);
    }
    let value = 0n;
    for (let i = 0; i < n; i++) if (row[i] === '1') value |= 1n << BigInt(i);
    return value;
  });
}

function rank(rows: readonly bigint[]): number {
  const pivots = new Map<number, bigint>();
  for (const row of rows) {
    let current = row;
    while (current !== 0n) {
      const bit = current.toString(2).length - 1;
      const known = pivots.get(bit);
      if (known === undefined) {
        pivots.set(bit, current);
        break;
      }
      current ^= known;
    }
  }
  return pivots.size;
}

function oddParity(value: bigint): boolean {
  let odd = false;
  for (let rest = value; rest !== 0n; rest &= rest - 1n) odd = !odd;
  return odd;
}

function span(rows: readonly bigint[]): bigint[] {
  const words = [0n];
  for (const row of rows) {
    const previous = words.length;
    for (let i = 0; i < previous; i++) words.push(words[i]! ^ row);
  }
  return words;
}

function bits(mask: bigint, n: number): string {
  return Array.from({ length: n }, (_, i) => ((mask & (1n << BigInt(i))) === 0n ? '0' : '1')).join(
    '',
  );
}

function residue(value: bigint, modulus: bigint): bigint {
  const r = value % modulus;
  return r < 0n ? r + modulus : r;
}

/**
 * A logical computational CSS basis ket is a uniform superposition of the
 * X-stabilizer coset x+span(X), with x a logical-X combination in ker(Z).
 * A diagonal circuit preserves this ket iff its phase is constant on its coset.
 * Enumerating every coset and basis word proves the stated ideal diagonal action,
 * not code distance, fault propagation, hardware calibration or scalability.
 */
export function certifyCssDiagonalAction(
  request: CssDiagonalCertificateRequest,
): CssDiagonalCertificate {
  const n = request.physicalQubits;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 256 ||
    !Number.isSafeInteger(request.modulus) ||
    request.modulus < 2 ||
    !Number.isSafeInteger(request.maxBasisStates) ||
    request.maxBasisStates < 1 ||
    request.maxBasisStates > 1_048_576 ||
    !Number.isSafeInteger(request.maxPhaseTermChecks) ||
    request.maxPhaseTermChecks < 1 ||
    request.maxPhaseTermChecks > 100_000_000
  ) {
    throw new RangeError('Invalid small CSS certificate dimensions, phase modulus or work budget');
  }
  const x = parseRows(request.xChecks, n, 'X check');
  const z = parseRows(request.zChecks, n, 'Z check');
  const logical = parseRows(request.logicalX, n, 'logical X');
  if (rank(x) !== x.length || rank(z) !== z.length)
    throw new RangeError('CSS checks must be independent nonzero generators');
  if (x.some((a) => z.some((b) => oddParity(a & b))))
    throw new RangeError('CSS X and Z checks must commute');
  const k = n - x.length - z.length;
  if (
    logical.length !== k ||
    rank([...x, ...logical]) !== x.length + k ||
    logical.some((a) => z.some((b) => oddParity(a & b)))
  ) {
    throw new RangeError('logical X representatives must span ker(Z) modulo X checks');
  }
  const modulus = BigInt(request.modulus);
  const terms = Array.from(request.phaseTerms, (term) => {
    if (!Number.isSafeInteger(term.exponent) || new Set(term.qubits).size !== term.qubits.length)
      throw new RangeError('Invalid integer phase term');
    let mask = 0n;
    for (const q of term.qubits) {
      if (!Number.isSafeInteger(q) || q < 0 || q >= n)
        throw new RangeError('Invalid phase term qubit');
      mask |= 1n << BigInt(q);
    }
    return {
      mask,
      exponent: residue(BigInt(term.exponent), modulus),
      supportSize: term.qubits.length,
    };
  });
  const logicalWords = 1n << BigInt(k);
  const expected =
    request.expectedLogicalPhases === undefined
      ? null
      : Array.from(request.expectedLogicalPhases, (value) => {
          if (!Number.isSafeInteger(value))
            throw new RangeError('Expected logical exponent must be a safe integer');
          return residue(BigInt(value), modulus);
        });
  if (expected !== null && BigInt(expected.length) !== logicalWords)
    throw new RangeError('Expected phase table must cover all logical words');
  const basisStates = logicalWords * (1n << BigInt(x.length));
  const phaseChecks = basisStates * BigInt(Math.max(1, terms.length));
  const common = {
    logicalQubits: k,
    singleQubitTransversal: terms.every((term) => term.supportSize <= 1),
    plannedBasisStates: basisStates.toString(),
    plannedPhaseTermChecks: phaseChecks.toString(),
  };
  if (
    basisStates > BigInt(request.maxBasisStates) ||
    phaseChecks > BigInt(request.maxPhaseTermChecks)
  ) {
    return {
      ...common,
      status: 'budget-exceeded',
      checkedBasisStates: 0,
      logicalPhases: null,
      matchesExpected: null,
    };
  }
  const xWords = span(x);
  const basisLogical = span(logical);
  let checkedBasisStates = 0;
  const logicalPhases: bigint[] = [];
  for (const [logicalIndex, representative] of basisLogical.entries()) {
    let reference: bigint | null = null;
    for (const stabilizer of xWords) {
      const word = representative ^ stabilizer;
      let exponent = 0n;
      for (const term of terms) if ((word & term.mask) === term.mask) exponent += term.exponent;
      exponent = residue(exponent, modulus);
      checkedBasisStates++;
      if (reference === null) reference = exponent;
      else if (reference !== exponent) {
        return {
          ...common,
          status: 'not-preserved',
          checkedBasisStates,
          logicalPhases: null,
          matchesExpected: null,
          witness: {
            logicalIndex,
            physicalBasis: bits(word, n),
            expectedExponent: Number(reference),
            observedExponent: Number(exponent),
          },
        };
      }
    }
    logicalPhases.push(reference!);
  }
  const phases = logicalPhases.map((value) => residue(value - logicalPhases[0]!, modulus));
  const output = phases.map(Number);
  if (expected !== null) {
    for (const [logicalIndex, observed] of phases.entries()) {
      const required = residue(expected[logicalIndex]! - expected[0]!, modulus);
      if (required !== observed)
        return {
          ...common,
          status: 'logical-target-mismatch',
          checkedBasisStates,
          logicalPhases: output,
          matchesExpected: false,
          witness: {
            logicalIndex,
            expectedExponent: Number(required),
            observedExponent: Number(observed),
          },
        };
    }
  }
  return {
    ...common,
    status: 'certified',
    checkedBasisStates,
    logicalPhases: output,
    matchesExpected: expected === null ? null : true,
  };
}
