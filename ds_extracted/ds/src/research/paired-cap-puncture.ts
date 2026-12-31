/** Deterministic independent paired-cap punctures (arXiv:2612.47101v1
 * §III.3). This constructs a NEW candidate, not the published optimized
 * output set. Exact weight-one/two Z witnesses are tested separately. */
const p = 7;
const mod = (x: number) => ((x % p) + p) % p;
const inverse = [0, 1, 4, 5, 2, 3, 6];
function monomials(m: number, degree: number) {
  const result: number[][] = [];
  function visit(v: number[], r: number) {
    if (v.length === m) {
      result.push(v);
      return;
    }
    for (let e = 0; e <= Math.min(6, r); e++) visit([...v, e], r - e);
  }
  visit([], degree);
  return result;
}
const pp = Array.from({ length: p }, (_, x) => {
  const row = [1];
  for (let i = 1; i < p; i++) row.push((row[i - 1]! * x) % p);
  return row;
});
const value = (point: readonly number[], powers: readonly number[]) =>
  powers.reduce((a, e, i) => (a * pp[point[i]!]![e]!) % p, 1);
export function constructPairedCapPunctures(
  pairCount: number,
  maxWork: number,
  seed?: number,
  maxWeight: 2 | 3 | 4 = 2,
  maxPairEntries = 1_100_000,
  maxLineOccupancy = 7,
  explicitY?: ReadonlyArray<readonly number[]>,
) {
  if (
    !Number.isSafeInteger(pairCount) ||
    pairCount < 1 ||
    pairCount > 56 ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > 250_000_000 ||
    (seed !== undefined && (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff)) ||
    ![2, 3, 4].includes(maxWeight) ||
    !Number.isSafeInteger(maxPairEntries) ||
    maxPairEntries < 1 ||
    maxPairEntries > 1_100_000 ||
    !Number.isInteger(maxLineOccupancy) ||
    maxLineOccupancy < 2 ||
    maxLineOccupancy > 7
  )
    throw new RangeError('Invalid paired-cap construction bounds');
  let work = 0;
  function charge(n: number) {
    work += n;
    if (work > maxWork) throw new RangeError('Paired-cap exact work budget exceeded');
  }
  const points = Array.from({ length: 343 }, (_, i) => [
    i % 7,
    Math.floor(i / 7) % 7,
    Math.floor(i / 49),
  ]);
  const basis5 = monomials(3, 5),
    basis6 = monomials(4, 6);
  const pivots = new Map<number, Uint8Array>();
  const chosen: number[] = [];
  // Greedy independent columns for RM(5,3), which implies independence
  // for the larger RM(6,3). Optional seeded order constructs a different
  // reproducible candidate, with no use of its validation outcome.
  if (
    explicitY !== undefined &&
    (seed !== undefined ||
      explicitY.length !== pairCount ||
      explicitY.some(
        (row) =>
          row.length !== 3 || Array.from(row).some((v) => !Number.isInteger(v) || v < 0 || v >= p),
      ) ||
      new Set(explicitY.map((x) => x.join(','))).size !== pairCount)
  )
    throw new RangeError('Invalid explicit paired-cap punctures');
  const order =
    explicitY === undefined
      ? points.map((_, i) => i)
      : explicitY.map((x) => x[0]! + 7 * x[1]! + 49 * x[2]!);
  if (seed !== undefined) {
    let state = seed;
    for (let i = order.length - 1; i > 0; i--) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const j = state % (i + 1);
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
  }
  // Exactly 57 normalized projective directions over GF(7)^3.
  const directions = points.slice(1).filter((v) => v.find((x) => x !== 0) === 1);
  const lineKeys = points.map((x) =>
    directions.map((v, j) => {
      const lead = v.findIndex((c) => c !== 0);
      return j + ':' + x.map((a, k) => mod(a - x[lead]! * v[k]!)).join(',');
    }),
  );
  const lineOccupancy = new Map<string, number>();
  for (const i of order) {
    const x = points[i]!;
    if (lineKeys[i]!.some((key) => (lineOccupancy.get(key) ?? 0) >= maxLineOccupancy)) continue;
    charge(basis5.length * 3);
    const col = Uint8Array.from(basis5, (e) => value(x, e));
    for (let j = 0; j < col.length; j++) {
      const q = col[j]!;
      if (!q) continue;
      charge(col.length - j);
      const b = pivots.get(j);
      if (b) {
        for (let k = j; k < col.length; k++) col[k] = mod(col[k]! - q * b[k]!);
      } else {
        for (let k = j; k < col.length; k++) col[k] = (col[k]! * inverse[q]!) % p;
        pivots.set(j, col);
        chosen.push(i);
        for (const key of lineKeys[i]!) lineOccupancy.set(key, (lineOccupancy.get(key) ?? 0) + 1);
        break;
      }
    }
    if (chosen.length === pairCount) break;
  }
  if (chosen.length !== pairCount)
    throw new RangeError('Independent capped RM(5,3) puncture selection exhausted');
  const support = [...points.map((x) => [5, ...x]), ...points.map((x) => [6, ...x])];
  const punctures = [...chosen, ...chosen.map((i) => 343 + i)];
  const punctureSet = new Set(punctures);
  const columns = [...punctures, ...support.flatMap((_, i) => (punctureSet.has(i) ? [] : [i]))];
  // Independent full 4-variable generator elimination with puncture columns
  // first; this replays actual independence instead of trusting a rank cap.
  const rows = basis6.map((e) => {
    charge(support.length * 4);
    return Uint8Array.from(support, (x) => value(x, e));
  });
  let rank = 0;
  for (const col of columns) {
    const pivot = rows.findIndex((row, i) => i >= rank && row[col] !== 0);
    if (pivot < 0) {
      if (rank < punctures.length) throw new Error('Paired puncture rank replay failed');
      continue;
    }
    [rows[rank], rows[pivot]] = [rows[pivot]!, rows[rank]!];
    const v = rows[rank]![col]!,
      inv = inverse[v]!;
    charge(support.length);
    for (let j = 0; j < support.length; j++) rows[rank]![j] = (rows[rank]![j]! * inv) % p;
    for (let i = 0; i < rows.length; i++) {
      if (i === rank) continue;
      const f = rows[i]![col]!;
      if (f === 0) continue;
      charge(support.length);
      for (let j = 0; j < support.length; j++)
        rows[i]![j] = mod(rows[i]![j]! - f * rows[rank]![j]!);
    }
    rank++;
  }
  if (rank !== 140) throw new Error('Paired-cap support rank replay failed');
  const k = punctures.length,
    remaining = columns.slice(k),
    checks = rows.slice(k, rank),
    logical = rows.slice(0, k);
  const normalized = new Map<string, Array<{ col: number; scale: number }>>();
  let lowWeightWitness: null | {
    weight: number;
    coordinates: number[][];
    errors: number[];
    logicalResponse: number[];
  } = null;
  const response = (cols: readonly number[], errors: readonly number[]) =>
    logical.map((row) => mod(cols.reduce((s, c, i) => s + row[c]! * errors[i]!, 0)));
  // Error syndrome uses G0 coefficients. For weighted transversality
  // one can reparameterize each Z error by its nonzero exponent; this
  // preserves support and the existence of a low-weight logical error.
  // Complete the weight-one census before searching weight two, so a
  // found pair is an exact distance-two result in this declared Z model.
  for (const col of remaining) {
    charge(checks.length + logical.length);
    if (checks.every((row) => row[col] === 0)) {
      const l = response([col], [1]);
      if (l.some((x) => x !== 0)) {
        lowWeightWitness = {
          weight: 1,
          coordinates: [support[col]!],
          errors: [1],
          logicalResponse: l,
        };
        break;
      }
    }
  }
  if (!lowWeightWitness)
    for (const col of remaining) {
      charge(checks.length + logical.length);
      const sy = checks.map((row) => row[col]!);
      const first = sy.find((x) => x !== 0);
      if (first === undefined) continue;
      const key = sy.map((q) => (q * inverse[first]!) % p).join(',');
      const candidates = normalized.get(key) ?? [];
      for (const prev of candidates) {
        charge(checks.length + logical.length);
        const errors = [first, mod(-prev.scale)];
        const l = response([prev.col, col], errors);
        if (l.some((x) => x !== 0)) {
          if (checks.some((row) => mod(row[prev.col]! * errors[0]! + row[col]! * errors[1]!) !== 0))
            throw new Error('Low weight syndrome replay failed');
          lowWeightWitness = {
            weight: 2,
            coordinates: [support[prev.col]!, support[col]!],
            errors,
            logicalResponse: l,
          };
          break;
        }
      }
      if (lowWeightWitness) break;
      candidates.push({ col, scale: first });
      normalized.set(key, candidates);
    }
  if (!lowWeightWitness && maxWeight >= 3) {
    // Normalize each projective syndrome. For any three distinct sites
    // with nonzero errors, scale the first error to 1, try the second
    // coefficient 1..6, then look up the required third syndrome.
    // Zero-syndrome columns cannot create a new weight-three logical
    // after the complete weight-one/two census has passed.
    const nonzero = remaining
      .map((col) => ({ col, sy: checks.map((row) => row[col]!) }))
      .filter((x) => x.sy.some((v) => v !== 0));
    outer: for (let i = 0; i < nonzero.length; i++)
      for (let j = i + 1; j < nonzero.length; j++) {
        const a = nonzero[i]!,
          b = nonzero[j]!;
        for (let e = 1; e < p; e++) {
          charge(checks.length);
          const sum = a.sy.map((v, z) => mod(v + e * b.sy[z]!));
          const first = sum.find((x) => x !== 0);
          if (first === undefined) continue;
          const key = sum.map((v) => (v * inverse[first]!) % p).join(',');
          for (const c of normalized.get(key) ?? []) {
            if (c.col <= b.col) continue;
            charge(checks.length + logical.length);
            const errors = [1, e, mod(-first * inverse[c.scale]!)];
            const cols = [a.col, b.col, c.col];
            const l = response(cols, errors);
            if (l.some((x) => x !== 0)) {
              if (
                checks.some(
                  (row) => mod(cols.reduce((s, col, k) => s + row[col]! * errors[k]!, 0)) !== 0,
                )
              )
                throw new Error('Weight-three syndrome replay failed');
              lowWeightWitness = {
                weight: 3,
                coordinates: cols.map((col) => support[col]!),
                errors,
                logicalResponse: l,
              };
              break outer;
            }
          }
        }
      }
  }
  let pairEntries = 0;
  if (!lowWeightWitness && maxWeight === 4) {
    // All weight <=3 logical errors have already been excluded. Any
    // weight-four logical error splits into two disjoint nonzero
    // syndrome pairs (a zero-syndrome pair is already logically trivial).
    // One representative per exact projective syndrome suffices:
    // if two normalized logical responses differ, at least one differs
    // from the stored representative; overlap would contradict lower census.
    const nonzero = remaining
      .map((col) => ({ col, sy: checks.map((row) => row[col]!) }))
      .filter((x) => x.sy.some((v) => v !== 0));
    const pairs = new Map<string, { a: number; b: number; e: number; scale: number }>();
    outer: for (let i = 0; i < nonzero.length; i++)
      for (let j = i + 1; j < nonzero.length; j++) {
        const a = nonzero[i]!,
          b = nonzero[j]!;
        for (let e = 1; e < p; e++) {
          charge(checks.length);
          const sum = a.sy.map((x, z) => mod(x + e * b.sy[z]!));
          const scale = sum.find((x) => x !== 0);
          if (scale === undefined) continue;
          const key = sum.map((x) => (x * inverse[scale]!) % p).join(',');
          const prior = pairs.get(key);
          if (!prior) {
            if (pairs.size === maxPairEntries)
              throw new RangeError('Paired-cap pair memory budget exceeded');
            pairs.set(key, { a: a.col, b: b.col, e, scale });
            continue;
          }
          charge(checks.length + logical.length);
          const cols = [prior.a, prior.b, a.col, b.col],
            errors = [scale, mod(scale * prior.e), mod(-prior.scale), mod(-prior.scale * e)];
          const l = response(cols, errors);
          if (l.some((x) => x !== 0)) {
            if (new Set(cols).size !== 4)
              throw new Error('Weight-four collision contradicted lower-weight census');
            if (
              checks.some(
                (row) => mod(cols.reduce((t, col, k) => t + row[col]! * errors[k]!, 0)) !== 0,
              )
            )
              throw new Error('Weight-four syndrome replay failed');
            lowWeightWitness = {
              weight: 4,
              coordinates: cols.map((col) => support[col]!),
              errors,
              logicalResponse: l,
            };
            break outer;
          }
        }
      }
    pairEntries = pairs.size;
  }
  // The nonzero constant word on any affine line is in the dual
  // of RM(5,3); opposite copies on the two hyperplanes give an
  // explicit logical upper witness after deleting selected Y.
  const heaviest = [...lineOccupancy].sort((a, b) => b[1] - a[1])[0]!;
  const selected = new Set(chosen);
  const offLine = points.flatMap((_, i) =>
    lineKeys[i]!.includes(heaviest[0]) && !selected.has(i) ? [i] : [],
  );
  const lineColumns = [...offLine, ...offLine.map((i) => i + 343)];
  const lineErrors = [...offLine.map(() => 1), ...offLine.map(() => 6)];
  const lineResponse = response(lineColumns, lineErrors);
  if (
    !lineResponse.some((x) => x !== 0) ||
    checks.some(
      (row) => mod(lineColumns.reduce((t, c, i) => t + row[c]! * lineErrors[i]!, 0)) !== 0,
    )
  )
    throw new Error('Paired-cap affine line upper witness replay failed');
  if (lineColumns.length < (lowWeightWitness?.weight ?? maxWeight + 1))
    throw new Error('Line witness contradicts exhaustive lower bound');
  return {
    pairCount,
    selectionSeed: seed ?? null,
    selectionMode:
      explicitY !== undefined ? 'explicit' : seed !== undefined ? 'seeded' : 'lexicographic',
    maxWeight,
    pairEntries,
    maxLineOccupancy,
    heaviestLine: heaviest[1],
    lineUpperWitness: {
      weight: lineColumns.length,
      coordinates: lineColumns.map((i) => support[i]!),
      errors: lineErrors,
      logicalResponse: lineResponse,
    },
    physicalInputs: remaining.length,
    logicalOutputs: k,
    fullRank: rank,
    punctureRank: k,
    selectedY: chosen.map((i) => points[i]!),
    lowWeightWitness,
    zDistance: lowWeightWitness
      ? { lower: lowWeightWitness.weight, upper: lowWeightWitness.weight }
      : { lower: maxWeight + 1, upper: lineColumns.length },
    work,
    scope: 'new-paired-cap-candidate-exact-rank-not-published-distance' as const,
  };
}
