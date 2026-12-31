import { createHash } from 'node:crypto';
import { boundedComplexRational, type SignedRational } from './bounded-complex-rational.js';
import { verifyExactHermitianPsdFactor } from './exact-hermitian-psd-factor-replay.js';
import type {
  FiniteBpxCommutingGradientRequest,
  certifyFiniteBpxCommutingGradient,
} from './finite-bpx-commuting-gradient.js';
export type FiniteBpxCommutingGradientReport = ReturnType<typeof certifyFiniteBpxCommutingGradient>;
/** Independently reconstruct the finite directional gradient using successive
 * linear interpolation and coarse edge transfer, then verify the exact
 * scaled row Gram and normalization PSD certificate. */
export function verifyFiniteBpxCommutingGradient(
  input: FiniteBpxCommutingGradientRequest,
  claimed: FiniteBpxCommutingGradientReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    d = r.spatialDimension,
    L = r.finestLevel,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(d, 1, 4) ||
    !safe(L, 1, 5) ||
    !safe(b, 1, 4096) ||
    !safe(r.maxFineEdges, 1, 64) ||
    !safe(r.maxEntryChecks, 1, 1_000_000)
  )
    throw new RangeError('Invalid bounded BPX gradient replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    n = 2 ** L,
    grid = n - 1,
    edges = d * n * grid ** (d - 1),
    columns = Array.from({ length: L }, (_, i) => (2 ** (i + 1) - 1) ** d).reduce(
      (s, x) => s + x,
      0,
    ),
    checks = edges * columns,
    A = boundedComplexRational(b),
    zero = A.f(0n),
    one = A.f(1n),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    ser = (M: ReadonlyArray<readonly SignedRational[]>) =>
      M.map((row) =>
        row.map((x) => ({
          realNumerator: x.n.toString(),
          imaginaryNumerator: '0',
          denominator: x.d.toString(),
        })),
      );
  if (
    edges > r.maxFineEdges ||
    checks > r.maxEntryChecks ||
    c.fineEdges !== edges ||
    c.multilevelColumns !== columns ||
    c.entryChecks !== checks ||
    c.levels.length !== L
  )
    return mismatch('complete gradient population differs');
  try {
    const GG = Array.from({ length: edges }, () => Array.from({ length: edges }, () => zero));
    const vectors = (sizes: readonly number[], offsets: readonly number[]) =>
      Array.from({ length: sizes.reduce((s, x) => s * x, 1) }, (_, k) =>
        sizes.map(
          (s, i) =>
            (Math.floor(k / sizes.slice(0, i).reduce((a, b) => a * b, 1)) % s) + offsets[i]!,
        ),
      );
    for (let l = 1; l <= L; l++) {
      const coarse = 2 ** l - 1,
        ratio = 2 ** (L - l),
        nodes = vectors(
          Array.from({ length: d }, () => coarse),
          Array.from({ length: d }, () => 1),
        );
      // Include explicit zero boundary rows during recursive prolongation.
      let J = Array.from({ length: coarse + 2 }, (_, i) =>
        Array.from({ length: coarse }, (_, j) => (i === j + 1 ? one : zero)),
      );
      for (let t = l; t < L; t++) {
        const old = J;
        J = Array.from({ length: 2 * (old.length - 1) + 1 }, (_, i) =>
          Array.from({ length: coarse }, (_, j) =>
            i % 2 === 0
              ? old[i / 2]![j]!
              : A.scale(A.add(old[(i - 1) / 2]![j]!, old[(i + 1) / 2]![j]!), 1n, 2n),
          ),
        );
      }
      const rows: SignedRational[][] = [],
        hash = createHash('sha256');
      let nonzero = 0;
      for (let axis = 0; axis < d; axis++) {
        const fine = vectors(
          Array.from({ length: d }, (_, j) => (j === axis ? n : grid)),
          Array.from({ length: d }, (_, j) => (j === axis ? 0 : 1)),
        );
        for (const x of fine) {
          const row = [];
          for (const node of nodes) {
            const coarseEdge = Math.floor(x[axis]! / ratio),
              difference =
                Number(node[axis] === coarseEdge + 1) - Number(node[axis] === coarseEdge);
            let v = A.f(BigInt(difference), BigInt(ratio)),
              directUp = one,
              directDown = one;
            for (let k = 0; k < d; k++) {
              if (k !== axis) v = A.mul(v, J[x[k]!]![node[k]! - 1]!);
              directUp = A.mul(directUp, J[x[k]! + Number(k === axis)]![node[k]! - 1]!);
              directDown = A.mul(directDown, J[x[k]!]![node[k]! - 1]!);
            }
            const expected = A.sub(directUp, directDown);
            if (v.n !== expected.n || v.d !== expected.d)
              return mismatch('coarse transfer and fine gradient disagree');
            if (v.n !== 0n) nonzero++;
            row.push(v);
            hash.update(v.n.toString() + '/' + v.d.toString() + ';');
          }
          rows.push(row);
        }
      }
      const exponent = (L - l) * (2 - d),
        weight = exponent >= 0 ? A.f(1n << BigInt(exponent)) : A.f(1n, 1n << BigInt(-exponent));
      if (
        JSON.stringify(c.levels[l - 1]) !==
        JSON.stringify({
          level: l,
          coarseNodes: nodes.length,
          nonzeroGradientEntries: nonzero,
          unscaledGradientDigest: hash.digest('hex'),
          gradientScaleSquared: {
            numerator: weight.n.toString(),
            denominator: weight.d.toString(),
          },
        })
      )
        return mismatch('level gradient identity population differs');
      for (let k = 0; k < nodes.length; k++)
        for (let i = 0; i < edges; i++)
          if (rows[i]![k]!.n !== 0n)
            for (let j = 0; j < edges; j++)
              GG[i]![j] = A.add(GG[i]![j]!, A.mul(weight, A.mul(rows[i]![k]!, rows[j]![k]!)));
    }
    const cap = 4 * d * L,
      slack = GG.map((row, i) => row.map((x, j) => A.sub(i === j ? A.f(BigInt(cap)) : zero, x)));
    if (
      c.normalizationSquaredUpper !== cap ||
      JSON.stringify(c.scaledGradientRowGram) !== JSON.stringify(ser(GG)) ||
      !verifyExactHermitianPsdFactor(
        { matrix: ser(slack), maxIntegerBits: b },
        c.normalizationPsdProof,
      ).certificate ||
      !Object.is(c.quantumBlockEncodingCircuitConstructed, false) ||
      !Object.is(c.actualQueriesMeasured, false)
    )
      return mismatch('scaled gradient Gram or exact normalization proof differs');
    return {
      status: 'verified-finite-BPX-commuting-gradient-normalization' as const,
      certificate: {
        fineEdges: edges,
        multilevelColumns: columns,
        entryChecks: checks,
        normalizationSquaredUpper: cap,
        actualQueriesMeasured: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return { status: 'BPX-gradient-replay-integer-budget-exhausted' as const, certificate: null };
    throw e;
  }
}
