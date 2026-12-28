/** Exact ideal CSS-code isometry for transversal Hadamard followed by a site permutation. */
import { parseBinaryRow, gf2Rank, oddParity, binaryMaskToRow } from './binary-linear.js';
export interface CssLogicalBasis {
  readonly physicalQubits: number;
  readonly xChecks: readonly string[];
  readonly zChecks: readonly string[];
  readonly logicalX: readonly string[];
  readonly logicalZ: readonly string[];
}
export interface CssHadamardPermutationRequest {
  readonly source: CssLogicalBasis;
  readonly target: CssLogicalBasis;
  /** Source physical coordinate i maps to target coordinate sitePermutation[i]. */
  readonly sitePermutation: readonly number[];
  /** Optional desired source logical i -> target logical j Hadamard pairing. */
  readonly expectedLogicalPermutation?: readonly number[];
}
export interface CssHadamardPermutationCertificate {
  readonly status: 'certified' | 'code-mismatch' | 'logical-target-mismatch';
  readonly logicalQubits: number;
  /** Rows are source logical X/Z generators, columns target logical Z/X generators. */
  readonly logicalXToTargetZ: readonly string[] | null;
  readonly logicalZToTargetX: readonly string[] | null;
  readonly matchesExpected: boolean | null;
  readonly mismatch?: 'x-check-image' | 'z-check-image' | 'logical-basis-action';
}
interface ParsedCss {
  readonly n: number;
  readonly k: number;
  readonly x: bigint[];
  readonly z: bigint[];
  readonly lx: bigint[];
  readonly lz: bigint[];
}
function parse(code: CssLogicalBasis): ParsedCss {
  const n = code.physicalQubits;
  if (!Number.isSafeInteger(n) || n < 1 || n > 256)
    throw new RangeError('Invalid CSS physical width');
  const rows = (r: readonly string[], label: string) =>
    Array.from(r, (value) => parseBinaryRow(value, n, label));
  const x = rows(code.xChecks, 'X check'),
    z = rows(code.zChecks, 'Z check'),
    lx = rows(code.logicalX, 'logical X'),
    lz = rows(code.logicalZ, 'logical Z');
  if (
    gf2Rank(x) !== x.length ||
    gf2Rank(z) !== z.length ||
    x.some((a) => z.some((b) => oddParity(a & b)))
  )
    throw new RangeError('CSS stabilizers must be commuting independent checks');
  const k = n - x.length - z.length;
  if (
    lx.length !== k ||
    lz.length !== k ||
    gf2Rank([...x, ...lx]) !== x.length + k ||
    gf2Rank([...z, ...lz]) !== z.length + k ||
    lx.some((a) => z.some((b) => oddParity(a & b))) ||
    lz.some((a) => x.some((b) => oddParity(a & b)))
  )
    throw new RangeError('Invalid complete CSS logical quotient basis');
  for (let i = 0; i < k; i++)
    for (let j = 0; j < k; j++)
      if (oddParity(lx[i]! & lz[j]!) !== (i === j))
        throw new RangeError('CSS logical X/Z basis must be symplectically paired');
  return { n, k, x, z, lx, lz };
}
function requirePermutation(permutation: readonly number[], n: number, label: string): void {
  if (
    permutation.length !== n ||
    new Set(permutation).size !== n ||
    Array.from(permutation).some((v) => !Number.isSafeInteger(v) || v < 0 || v >= n)
  )
    throw new RangeError(`Invalid ${label} permutation`);
}
function permute(mask: bigint, permutation: readonly number[]): bigint {
  let out = 0n;
  for (let i = 0; i < permutation.length; i++)
    if ((mask & (1n << BigInt(i))) !== 0n) out |= 1n << BigInt(permutation[i]!);
  return out;
}
function sameSpan(a: readonly bigint[], b: readonly bigint[]): boolean {
  return a.length === b.length && gf2Rank([...a, ...b]) === a.length;
}
function coordinates(mask: bigint, dual: readonly bigint[]): bigint {
  let word = 0n;
  dual.forEach((basis, j) => {
    if (oddParity(mask & basis)) word |= 1n << BigInt(j);
  });
  return word;
}
/** Maps source +1 CSS stabilizers to target +1 stabilizers under H^tensor n and a
 * site permutation, then computes exact logical quotient coordinates. Does not
 * establish a code-deformation protocol, fault distance, or circuit-level noise. */
export function certifyCssHadamardPermutation(
  request: CssHadamardPermutationRequest,
): CssHadamardPermutationCertificate {
  const source = parse(request.source),
    target = parse(request.target);
  if (source.n !== target.n || source.k !== target.k)
    throw new RangeError(
      'Source and target CSS blocks must have equal physical and logical widths',
    );
  requirePermutation(request.sitePermutation, source.n, 'physical site');
  if (request.expectedLogicalPermutation !== undefined)
    requirePermutation(request.expectedLogicalPermutation, source.k, 'expected logical');
  const common = { logicalQubits: source.k };
  if (
    !sameSpan(
      source.x.map((mask) => permute(mask, request.sitePermutation)),
      target.z,
    )
  )
    return {
      ...common,
      status: 'code-mismatch',
      logicalXToTargetZ: null,
      logicalZToTargetX: null,
      matchesExpected: null,
      mismatch: 'x-check-image',
    };
  if (
    !sameSpan(
      source.z.map((mask) => permute(mask, request.sitePermutation)),
      target.x,
    )
  )
    return {
      ...common,
      status: 'code-mismatch',
      logicalXToTargetZ: null,
      logicalZToTargetX: null,
      matchesExpected: null,
      mismatch: 'z-check-image',
    };
  const mapX = source.lx.map((mask) =>
    coordinates(permute(mask, request.sitePermutation), target.lx),
  );
  const mapZ = source.lz.map((mask) =>
    coordinates(permute(mask, request.sitePermutation), target.lz),
  );
  for (let i = 0; i < source.k; i++)
    for (let j = 0; j < source.k; j++)
      if (oddParity(mapX[i]! & mapZ[j]!) !== (i === j))
        throw new Error('Logical Hadamard symplectic action invariant violated');
  const rows = {
    logicalXToTargetZ: mapX.map((mask) => binaryMaskToRow(mask, source.k)),
    logicalZToTargetX: mapZ.map((mask) => binaryMaskToRow(mask, source.k)),
  };
  if (request.expectedLogicalPermutation) {
    const expected = request.expectedLogicalPermutation.map((j) => 1n << BigInt(j));
    if (mapX.some((v, i) => v !== expected[i]) || mapZ.some((v, i) => v !== expected[i]))
      return {
        ...common,
        ...rows,
        status: 'logical-target-mismatch',
        matchesExpected: false,
        mismatch: 'logical-basis-action',
      };
  }
  return {
    ...common,
    ...rows,
    status: 'certified',
    matchesExpected: request.expectedLogicalPermutation === undefined ? null : true,
  };
}
