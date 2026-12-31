import {
  boundedComplexRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
export interface CommonAffineEncodingSynthesisRequest {
  readonly wordCount: number;
  /** One actual common input feature vector per word; words have fixed original order. */
  readonly inputEncoding: ReadonlyArray<readonly GaussianRationalInput[]>;
  /** Each target coordinate is a column; all requested outputs share the input code but may have independent affine maps. */
  readonly targets: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly maxRationalBits: number;
  readonly maxWork: number;
}
/** Certify the exact span of common augmented input features. Every target
 * coordinate receives an actual affine synthesis or a left-annihilator
 * witnessing impossibility for that fixed code. */
export function synthesizeCommonAffineEncoding(input: CommonAffineEncodingSynthesisRequest) {
  const r = structuredClone(input),
    scope = 'finite-common-complex-field-affine-encoding-exact-span-and-target-synthesis' as const;
  const n = r.wordCount,
    m = r.inputEncoding[0]?.length ?? 0,
    t = r.targets[0]?.length ?? 0,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(n, 1, 256) ||
    !safe(m, 1, 32) ||
    !safe(t, 1, 64) ||
    r.inputEncoding.length !== n ||
    r.targets.length !== n ||
    r.inputEncoding.some((x) => x.length !== m) ||
    r.targets.some((x) => x.length !== t) ||
    !safe(r.maxWork, 1, 10000000)
  )
    throw new RangeError('Invalid complete common affine synthesis model');
  const width = m + 1,
    requiredWork = n * width * (n + width + t + 4) + n * width * width + n * t * width;
  if (requiredWork > r.maxWork)
    return {
      status: 'common-affine-synthesis-work-withheld' as const,
      scope,
      requiredWork,
      certificate: null,
    };
  const a = boundedComplexRational(r.maxRationalBits);
  const nonzero = (x: GaussianRational) => x.re.n !== 0n || x.im.n !== 0n;
  const divide = (x: GaussianRational, y: GaussianRational) => {
    const norm = a.norm(y);
    if (norm.n <= 0n) throw new Error('Zero common encoding pivot');
    return a.cscale(a.cmul(x, a.conj(y)), norm.d, norm.n);
  };
  const original = r.inputEncoding.map((row, i) => [
    a.one,
    ...row.map(a.pc),
    ...r.targets[i]!.map(a.pc),
  ]);
  const rows = original.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => (i === j ? a.one : a.zero)),
  ]);
  const pivotColumns: number[] = [],
    pivotRows: number[] = [],
    order = Array.from({ length: n }, (_, i) => i);
  let rank = 0;
  for (let j = 0; j < width && rank < n; j++) {
    const pivot = rows.findIndex((row, i) => i >= rank && nonzero(row[j]!));
    if (pivot < 0) continue;
    [rows[rank], rows[pivot]] = [rows[pivot]!, rows[rank]!];
    [order[rank], order[pivot]] = [order[pivot]!, order[rank]!];
    pivotColumns.push(j);
    pivotRows.push(order[rank]!);
    const v = rows[rank]![j]!;
    rows[rank] = rows[rank]!.map((x) => divide(x, v));
    for (let i = 0; i < n; i++)
      if (i !== rank) {
        const f = rows[i]![j]!;
        if (nonzero(f))
          rows[i] = rows[i]!.map((x, k) => a.cadd(x, a.cscale(a.cmul(f, rows[rank]![k]!), -1n)));
      }
    rank++;
  }
  const sourceBasisCoefficients = Array.from({ length: width }, (_, j) =>
    rows.slice(0, rank).map((row) => a.serialize(row[j]!)),
  );
  const targetProofs = Array.from({ length: t }, (_, j) => {
    const column = width + j,
      bad = rows.findIndex((row, i) => i >= rank && nonzero(row[column]!));
    if (bad >= 0)
      return {
        targetIndex: j,
        status: 'outside-original-affine-span' as const,
        coefficients: null,
        witness: rows[bad]!.slice(width + t).map(a.serialize),
        witnessTargetResidual: a.serialize(rows[bad]![column]!),
      };
    const coefficients = Array.from({ length: width }, () => a.zero);
    for (const [i, col] of pivotColumns.entries()) coefficients[col] = rows[i]![column]!;
    return {
      targetIndex: j,
      status: 'exact-affine-synthesis' as const,
      coefficients: coefficients.map(a.serialize),
      witness: null,
      witnessTargetResidual: null,
    };
  });
  return {
    status: 'certified-common-affine-encoding-synthesis' as const,
    scope,
    requiredWork,
    certificate: {
      sourceRank: rank,
      pivotColumns,
      pivotRows,
      sourceBasisCoefficients,
      targetProofs,
      allTargetsSynthesizable: targetProofs.every((x) => x.coefficients !== null),
      completeWordCubeParityFamilyRequiredAugmentedRank: Number.isInteger(Math.log2(n)) ? n : null,
      physicalNetworkRealizabilityEstablished: false as const,
      quantumStateErrorBoundEstablished: false as const,
    },
  };
}
