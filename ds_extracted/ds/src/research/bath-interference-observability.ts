import { createHash } from 'node:crypto';

/** Finite real symmetric hopping model; all entries and shifts share one positive denominator.
 * Tests the exact transfer-resolvent obstruction of arXiv:2612.41205v1, not noisy spectral inversion. */
export interface BathInterferenceRequest {
  readonly contextId: string;
  readonly hoppingNumerators: ReadonlyArray<readonly number[]>;
  readonly denominator: number;
  readonly source: number;
  readonly upperArm: number;
  readonly lowerArm: number;
  readonly candidateGates: ReadonlyArray<{
    readonly site: number;
    readonly shiftNumerator: number;
  }>;
  readonly maxIntegerBits: number;
  /** Maximum charged multiply-adds across baseline and gated powers. */
  readonly maxMultiplyAdds: number;
}

interface LeadingMoment {
  readonly order: number;
  readonly numerator: string;
  readonly denominator: string;
}

const isArray = (x: unknown): boolean => Array.isArray(x);
const abs = (x: bigint) => (x < 0n ? -x : x);

export function certifyBathInterferenceObservability(r: BathInterferenceRequest) {
  const {
    contextId,
    hoppingNumerators: input,
    denominator,
    source,
    upperArm: u,
    lowerArm: d,
    candidateGates,
    maxIntegerBits,
    maxMultiplyAdds,
  } = r;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !isArray(input) ||
    input.length < 3 ||
    input.length > 32 ||
    !Number.isSafeInteger(denominator) ||
    denominator <= 0 ||
    !Number.isSafeInteger(maxIntegerBits) ||
    maxIntegerBits < 1 ||
    maxIntegerBits > 4096 ||
    !Number.isSafeInteger(maxMultiplyAdds) ||
    maxMultiplyAdds < 1 ||
    maxMultiplyAdds > 10_000_000 ||
    !isArray(candidateGates) ||
    candidateGates.length > 64
  )
    throw new RangeError('Invalid bounded hopping model');
  const n = input.length,
    site = (i: number) => Number.isSafeInteger(i) && i >= 0 && i < n;
  if (![source, u, d].every(site) || new Set([source, u, d]).size !== 3)
    throw new RangeError('Invalid source and arm identities');
  const check = (x: bigint) => {
    if (abs(x).toString(2).length > maxIntegerBits)
      throw new RangeError('Hopping integer budget exceeded');
    return x;
  };
  const matrix = Array.from(input, (row) => {
    if (!isArray(row) || row.length !== n || !Array.from(row).every(Number.isSafeInteger))
      throw new RangeError('Hopping matrix must be square with safe integer entries');
    return Array.from(row, (x) => check(BigInt(x)));
  });
  for (let i = 0; i < n; i++)
    for (let j = 0; j < i; j++)
      if (matrix[i]![j] !== matrix[j]![i])
        throw new RangeError('Hopping matrix must be real symmetric');
  const gates = Array.from(candidateGates, (g) => {
    const raw: unknown = g;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !site(g.site) ||
      !Number.isSafeInteger(g.shiftNumerator)
    )
      throw new RangeError('Invalid static gate');
    return { site: g.site, shiftNumerator: g.shiftNumerator };
  }).sort((a, b) => a.site - b.site || a.shiftNumerator - b.shiftNumerator);
  if (new Set(gates.map((g) => `${g.site}:${g.shiftNumerator}`)).size !== gates.length)
    throw new RangeError('Duplicate static gate candidate');
  const plannedMultiplyAdds = (1 + gates.length) * 2 * (n - 1) * n * n;
  if (plannedMultiplyAdds > maxMultiplyAdds)
    throw new RangeError('Hopping multiply-add budget exceeded');
  const scale = BigInt(denominator);
  const powers = (m: bigint[][], initial: number) => {
    let v: bigint[] = Array.from({ length: n }, (_, i) => (i === initial ? 1n : 0n)),
      powerDen = 1n;
    const first: Array<LeadingMoment | null> = Array.from({ length: n }, () => null);
    for (let k = 0; k < n; k++) {
      for (let i = 0; i < n; i++)
        if (first[i] === null && v[i] !== 0n)
          first[i] = { order: k, numerator: v[i]!.toString(), denominator: powerDen.toString() };
      if (k === n - 1) break;
      powerDen = check(powerDen * scale);
      v = m.map((row) => row.reduce((sum, x, j) => check(sum + check(x * v[j]!)), 0n));
    }
    return first;
  };
  const summarize = (m: bigint[][]) => {
    const up = powers(m, u),
      down = powers(m, d);
    const sourceToUpper = up[source] ?? null,
      sourceToLower = down[source] ?? null,
      interarm = up[d] ?? null;
    const sourceReachesBoth = sourceToUpper !== null && sourceToLower !== null;
    const sourceAdjacentBoth = m[source]![u] !== 0n && m[source]![d] !== 0n;
    return {
      up,
      down,
      sourceToUpper,
      sourceToLower,
      interarm,
      sourceReachesBoth,
      sourceAdjacentBoth,
      structuralBlindnessCertified: sourceReachesBoth && interarm === null,
      realHarmonicCompleteSpectrumCriterionApplies: sourceAdjacentBoth && interarm !== null,
    };
  };
  const bare = summarize(matrix);
  const { up, down, ...baseline } = bare;
  const candidates = gates.map((g) => {
    const gated = matrix.map((row) => row.slice());
    gated[g.site]![g.site] = check(gated[g.site]![g.site]! + BigInt(g.shiftNumerator));
    const actual = summarize(gated);
    const predictedRestoration =
      baseline.interarm === null
        ? g.shiftNumerator !== 0 && up[g.site] !== null && down[g.site] !== null
        : null;
    if (predictedRestoration !== null && predictedRestoration !== (actual.interarm !== null))
      throw new Error('Rank-one transfer identity inconsistent with replay');
    return {
      ...g,
      predictedRestoration,
      sourceToUpper: actual.sourceToUpper,
      sourceToLower: actual.sourceToLower,
      interarm: actual.interarm,
      sourceReachesBoth: actual.sourceReachesBoth,
      sourceAdjacentBoth: actual.sourceAdjacentBoth,
      structuralBlindnessCertified: actual.structuralBlindnessCertified,
      realHarmonicCompleteSpectrumCriterionApplies:
        actual.realHarmonicCompleteSpectrumCriterionApplies,
    };
  });
  return {
    contextDigest: createHash('sha256')
      .update(JSON.stringify({ contextId, input, denominator, source, u, d, gates }))
      .digest('hex'),
    dimension: n,
    plannedMultiplyAdds,
    maximumMomentOrder: n - 1,
    baseline,
    candidates,
  };
}
