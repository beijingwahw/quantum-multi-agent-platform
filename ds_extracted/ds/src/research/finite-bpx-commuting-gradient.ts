import { createHash } from 'node:crypto';
import { boundedComplexRational, type SignedRational } from './bounded-complex-rational.js';
import { certifyExactHermitianPsdFactor } from './exact-hermitian-psd-factor.js';
import { verifyExactHermitianPsdFactor } from './exact-hermitian-psd-factor-replay.js';
export interface FiniteBpxCommutingGradientRequest {
  readonly spatialDimension: number;
  readonly finestLevel: number;
  readonly maxFineEdges: number;
  readonly maxEntryChecks: number;
  readonly maxIntegerBits: number;
}
/** Verify the finite commuting gradient identity D_L J=(1/r) E D_l
 * componentwise in every direction. The squared scale r^(2-d) gives
 * exact rational G G^T even when G has square-root normalization.
 * Independently certify the proposed normalization squared 4 d L by PSD. */
export function certifyFiniteBpxCommutingGradient(input: FiniteBpxCommutingGradientRequest) {
  const r = structuredClone(input),
    d = r.spatialDimension,
    L = r.finestLevel,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    scope = 'finite-BPX-commuting-gradient-Gram-normalization-proof' as const;
  if (
    !safe(d, 1, 4) ||
    !safe(L, 1, 5) ||
    !safe(b, 1, 4096) ||
    !safe(r.maxFineEdges, 1, 64) ||
    !safe(r.maxEntryChecks, 1, 1_000_000)
  )
    throw new RangeError('Invalid bounded BPX gradient proof');
  const n = 2 ** L,
    grid = n - 1,
    edges = d * n * grid ** (d - 1),
    cols = Array.from({ length: L }, (_, i) => (2 ** (i + 1) - 1) ** d),
    entries = edges * cols.reduce((s, x) => s + x, 0);
  if (edges > r.maxFineEdges || entries > r.maxEntryChecks)
    return { status: 'BPX-gradient-entry-budget-withheld' as const, scope, certificate: null };
  const A = boundedComplexRational(b),
    zero = A.f(0n),
    one = A.f(1n),
    ser = (M: ReadonlyArray<readonly SignedRational[]>) =>
      M.map((row) =>
        row.map((x) => ({
          realNumerator: x.n.toString(),
          imaginaryNumerator: '0',
          denominator: x.d.toString(),
        })),
      ),
    enumerate = (sizes: readonly number[], starts: readonly number[]) =>
      Array.from({ length: sizes.reduce((s, x) => s * x, 1) }, (_, i) => {
        let k = i;
        return sizes.map((size, j) => {
          const z = (k % size) + starts[j]!;
          k = Math.floor(k / size);
          return z;
        });
      });
  try {
    const fineEdges = Array.from({ length: d }, (_, axis) =>
        enumerate(
          Array.from({ length: d }, (_, j) => (j === axis ? n : grid)),
          Array.from({ length: d }, (_, j) => (j === axis ? 0 : 1)),
        ).map((x) => ({ axis, x })),
      ).flat(),
      GG = Array.from({ length: edges }, () => Array.from({ length: edges }, () => zero)),
      levels = [];
    for (let l = 1; l <= L; l++) {
      const coarse = 2 ** l - 1,
        ratio = 2 ** (L - l),
        nodes = enumerate(
          Array.from({ length: d }, () => coarse),
          Array.from({ length: d }, () => 1),
        ),
        hat = (i: number, j: number) =>
          A.f(BigInt(Math.max(0, ratio - Math.abs(i - ratio * j))), BigInt(ratio)),
        matrix: SignedRational[][] = [],
        hash = createHash('sha256');
      let nonzero = 0;
      for (const { axis, x } of fineEdges) {
        const row = [];
        for (const node of nodes) {
          let left = one,
            right = one,
            others = one;
          for (let k = 0; k < d; k++) {
            left = A.mul(left, hat(x[k]! + (k === axis ? 1 : 0), node[k]!));
            right = A.mul(right, hat(x[k]!, node[k]!));
            if (k !== axis) others = A.mul(others, hat(x[k]!, node[k]!));
          }
          const gradient = A.sub(left, right),
            e = Math.floor(x[axis]! / ratio),
            sign = Number(node[axis] === e + 1) - Number(node[axis] === e),
            transfer = A.scale(others, BigInt(sign), BigInt(ratio));
          if (gradient.n !== transfer.n || gradient.d !== transfer.d)
            throw new Error('BPX commuting gradient identity invariant');
          if (gradient.n !== 0n) nonzero++;
          row.push(gradient);
          hash.update(gradient.n.toString() + '/' + gradient.d.toString() + ';');
        }
        matrix.push(row);
      }
      const power = (L - l) * (2 - d),
        weight = power >= 0 ? A.f(1n << BigInt(power)) : A.f(1n, 1n << BigInt(-power));
      for (let i = 0; i < edges; i++)
        for (let j = 0; j < edges; j++) {
          const value = matrix[i]!.reduce(
            (sum, x, k) => A.add(sum, A.mul(x, matrix[j]![k]!)),
            zero,
          );
          GG[i]![j] = A.add(GG[i]![j]!, A.mul(weight, value));
        }
      levels.push({
        level: l,
        coarseNodes: nodes.length,
        nonzeroGradientEntries: nonzero,
        unscaledGradientDigest: hash.digest('hex'),
        gradientScaleSquared: { numerator: weight.n.toString(), denominator: weight.d.toString() },
      });
    }
    const normalizationSquared = 4 * d * L,
      slack = GG.map((row, i) =>
        row.map((x, j) => A.sub(i === j ? A.f(BigInt(normalizationSquared)) : zero, x)),
      ),
      req = { matrix: ser(slack), maxIntegerBits: b },
      proof = certifyExactHermitianPsdFactor(req),
      v = verifyExactHermitianPsdFactor(req, proof);
    if (!v.certificate)
      return {
        status: 'BPX-gradient-normalization-proof-withheld' as const,
        scope,
        certificate: null,
      };
    return {
      status: 'certified-finite-BPX-commuting-gradient-normalization' as const,
      scope,
      certificate: {
        fineEdges: edges,
        multilevelColumns: cols.reduce((s, x) => s + x, 0),
        entryChecks: entries,
        levels,
        scaledGradientRowGram: ser(GG),
        normalizationSquaredUpper: normalizationSquared,
        normalizationPsdProof: proof,
        quantumBlockEncodingCircuitConstructed: false as const,
        actualQueriesMeasured: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return { status: 'BPX-gradient-integer-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
