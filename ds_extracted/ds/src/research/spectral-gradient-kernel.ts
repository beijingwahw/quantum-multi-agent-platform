import { createHash } from 'node:crypto';
/** Finite exact spectral-gradient constraint reference (arXiv:2612.40167v1
 * Eq. 6). Integer-scaled gradients and directions are declared exact;
 * no finite noisy experiment, irreducibility, or global spectral theorem
 * is inferred. The true globally preserving generators, when the probes
 * are valid, are contained in this finite-probe kernel. */
export interface SpectralGradientProbe {
  readonly id: string;
  readonly direction: readonly number[];
  /** Any nonzero exact scalar multiple of the true gradient is permitted. */
  readonly gradient: readonly number[];
}
export interface SpectralGradientKernelRequest {
  readonly contextId: string;
  readonly coordinates: readonly string[];
  readonly probes: readonly SpectralGradientProbe[];
  readonly maxWork: number;
  readonly maxIntegerBits: number;
}
const abs = (x: bigint) => (x < 0n ? -x : x);
const isArray = (v: unknown): boolean => Array.isArray(v);
class Budget extends Error {}
export function reconstructSpectralGradientKernel(r: SpectralGradientKernelRequest) {
  const { contextId, coordinates, probes, maxWork, maxIntegerBits } = r;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !isArray(coordinates) ||
    !isArray(probes)
  )
    throw new RangeError('Invalid bounded spectral-gradient context');
  const n = coordinates.length,
    d = n * n;
  if (
    n < 1 ||
    n > 10 ||
    !Array.from(coordinates).every((x) => typeof x === 'string' && !!x.trim()) ||
    new Set(coordinates).size !== n ||
    probes.length < 1 ||
    probes.length > 1024 ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > 20_000_000 ||
    !Number.isSafeInteger(maxIntegerBits) ||
    maxIntegerBits < 1 ||
    maxIntegerBits > 16384
  )
    throw new RangeError('Invalid bounded spectral-gradient model');
  let work = 0;
  const reserve = (count = 1) => {
    if (count > maxWork - work) throw new Budget();
    work += count;
  };
  const bounded = (x: bigint) => {
    if (abs(x).toString(2).length > maxIntegerBits) throw new Budget();
    return x;
  };
  const gcd = (a: bigint, b: bigint) => {
    a = abs(a);
    b = abs(b);
    while (b !== 0n) {
      reserve();
      [a, b] = [b, a % b];
    }
    return a;
  };
  const normalize = (row: bigint[]) => {
    let g = 0n;
    for (const x of row) {
      reserve();
      g = gcd(g, x);
    }
    if (g === 0n) return row;
    const sign = row.find((x) => x !== 0n)! < 0n ? -1n : 1n;
    return row.map((x) => {
      reserve();
      return (sign * x) / g;
    });
  };
  const ids = new Set<string>();
  for (const p of probes) {
    if (
      typeof p.id !== 'string' ||
      !p.id.trim() ||
      ids.has(p.id) ||
      !isArray(p.direction) ||
      !isArray(p.gradient) ||
      p.direction.length !== n ||
      p.gradient.length !== n ||
      !Array.from(p.direction).every(Number.isSafeInteger) ||
      !Array.from(p.gradient).every(Number.isSafeInteger) ||
      !p.direction.some((x) => x !== 0) ||
      !p.gradient.some((x) => x !== 0)
    )
      throw new RangeError('Invalid or duplicate exact spectral probe');
    ids.add(p.id);
  }
  const contextDigest = createHash('sha256')
    .update(
      JSON.stringify([
        contextId,
        coordinates,
        [...probes]
          .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
          .map((p) => [p.id, p.direction, p.gradient]),
      ]),
    )
    .digest('hex');
  try {
    const original = probes.map((p) =>
      p.gradient.flatMap((g) =>
        p.direction.map((x) => {
          reserve();
          return bounded(BigInt(g) * BigInt(x));
        }),
      ),
    );
    const rows = original.map((row) => normalize(row.slice())),
      pivots: number[] = [];
    let rank = 0;
    for (let col = 0; col < d && rank < rows.length; col++) {
      let pivot = rank;
      while (pivot < rows.length && rows[pivot]![col] === 0n) {
        reserve();
        pivot++;
      }
      if (pivot === rows.length) continue;
      [rows[rank], rows[pivot]] = [rows[pivot]!, rows[rank]!];
      const a = rows[rank]!;
      for (let i = 0; i < rows.length; i++)
        if (i !== rank && rows[i]![col] !== 0n) {
          const b = rows[i]!,
            x = a[col]!,
            y = b[col]!;
          rows[i] = normalize(
            b.map((v, j) => {
              reserve();
              return bounded(v * x - a[j]! * y);
            }),
          );
        }
      pivots.push(col);
      rank++;
    }
    const free = Array.from({ length: d }, (_, i) => i).filter((i) => !pivots.includes(i));
    const witnesses: bigint[][] = [];
    for (const f of free) {
      let scale = 1n;
      for (let i = 0; i < rank; i++) {
        const a = abs(rows[i]![pivots[i]!]!);
        scale = bounded((scale / gcd(scale, a)) * a);
      }
      const v = Array.from({ length: d }, () => 0n);
      v[f] = scale;
      for (let i = 0; i < rank; i++) {
        reserve();
        v[pivots[i]!] = bounded(-rows[i]![f]! * (scale / rows[i]![pivots[i]!]!));
      }
      const w = normalize(v);
      for (const row of original) {
        let dot = 0n;
        for (let i = 0; i < d; i++) {
          reserve();
          dot = bounded(dot + row[i]! * w[i]!);
        }
        if (dot !== 0n) throw new Error('Spectral kernel replay failed');
      }
      witnesses.push(w);
    }
    // A finite-probe kernel need not itself be a Lie algebra. Check all
    // basis commutators, including a concrete offending probe if any.
    let violation: null | {
      basisPair: readonly [number, number];
      probeId: string;
      exactResidual: string;
    } = null;
    outer: for (let i = 0; i < witnesses.length; i++)
      for (let j = i + 1; j < witnesses.length; j++) {
        const a = witnesses[i]!,
          b = witnesses[j]!,
          comm: bigint[] = [];
        for (let q = 0; q < n; q++)
          for (let k = 0; k < n; k++) {
            let v = 0n;
            for (let l = 0; l < n; l++) {
              reserve();
              v = bounded(v + a[q * n + l]! * b[l * n + k]! - b[q * n + l]! * a[l * n + k]!);
            }
            comm.push(v);
          }
        for (let p = 0; p < original.length; p++) {
          let dot = 0n;
          for (let k = 0; k < d; k++) {
            reserve();
            dot = bounded(dot + original[p]![k]! * comm[k]!);
          }
          if (dot !== 0n) {
            violation = {
              basisPair: [i, j],
              probeId: probes[p]!.id,
              exactResidual: dot.toString(),
            };
            break outer;
          }
        }
      }
    return {
      status: 'complete' as const,
      contextDigest,
      rank,
      nullity: d - rank,
      integerGenerators: witnesses.map((w) => w.map(String)),
      commutatorClosed: violation === null,
      violation,
      work,
      scope: 'finite-exact-gradient-kernel' as const,
    };
  } catch (error) {
    if (!(error instanceof Budget)) throw error;
    return {
      status: 'budget-exceeded' as const,
      contextDigest,
      rank: null,
      nullity: null,
      integerGenerators: null,
      commutatorClosed: null,
      violation: null,
      work,
      scope: 'finite-exact-gradient-kernel' as const,
    };
  }
}
