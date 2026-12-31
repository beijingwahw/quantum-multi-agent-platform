import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyAbstractCssRepeatedRoundFaultCensus } from './abstract-css-repeated-round-fault-census-replay.js';
import type {
  AbstractCssRepeatedFaultDecoderEnvelopeRequest,
  certifyAbstractCssRepeatedFaultDecoderEnvelope,
} from './abstract-css-repeated-fault-decoder-envelope.js';
export type AbstractCssRepeatedFaultDecoderEnvelopeReport = ReturnType<
  typeof certifyAbstractCssRepeatedFaultDecoderEnvelope
>;
/** Independently simulate each positive-mass full tuple through every
 * actual abstract round and classify by explicitly enumerated stabilizer
 * coset representatives, rather than producer fault responses/pivot reduction. */
export function verifyAbstractCssRepeatedFaultDecoderEnvelope(
  input: AbstractCssRepeatedFaultDecoderEnvelopeRequest,
  claimed: AbstractCssRepeatedFaultDecoderEnvelopeReport,
  maxIndependentDecoderWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, min: number, max: number) =>
      Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(r.maximumIndependentCensusWork, 1, 100000000) ||
      !safe(r.maximumDecoderWork, 1, 100000000) ||
      !safe(r.maximumDetectorCosetEntries, 1, 100000) ||
      !safe(maxIndependentDecoderWork, 1, 100000000)
    )
      return mismatch('Original declared decoder work caps invalid');
    const census = verifyAbstractCssRepeatedRoundFaultCensus(
      r.census,
      c.census,
      r.maximumIndependentCensusWork,
    );
    if (
      !census.certificate ||
      Object.is(c.census.certificate, null) ||
      JSON.stringify(census) !== JSON.stringify(c.censusReplay)
    )
      return mismatch('Original repeated fault census replay differs');
    const model = r.census,
      rounds = model.rounds,
      first = rounds[0]!,
      data = first.dataIds,
      checks = first.checks,
      all = [...data, ...checks.map((x) => x.id)],
      n = data.length,
      k = checks.length,
      R = rounds.length,
      locations = c.census.certificate.locations,
      L = locations.length,
      w = c.census.certificate.rows.length;
    const heraldKinds = r.heraldedFaultKinds ?? [],
      heraldIds = r.heraldedFaultLocationIds ?? [];
    if (
      new Set(heraldKinds).size !== heraldKinds.length ||
      heraldKinds.some((k) => !['prep', 'gate', 'idle', 'measurement'].includes(k)) ||
      new Set(heraldIds).size !== heraldIds.length ||
      heraldIds.some((id) => !locations.some((x) => x.id === id))
    )
      return mismatch('Original perfect heralded occurrence location identity differs');
    const heraldedLocations = locations.flatMap((x, i) =>
        heraldKinds.includes(x.kind) || heraldIds.includes(x.id) ? [i] : [],
      ),
      heraldedLocationIds = heraldedLocations.map((i) => locations[i]!.id),
      syndromeDetectorBitCount = (R + 1) * k;
    const rawPairs = r.correlatedLocationPairs ?? [];
    if (rawPairs.length > Math.floor(L / 2))
      return mismatch('Original disjoint correlated location pair population invalid');
    const required = BigInt(c.census.certificate.requiredCombinations) + 1n,
      totalGates = rounds.reduce((s, x) => s + x.gateOrder.length, 0),
      requiredWork =
        required *
          BigInt(L * 3 + R * k * 2 + n + k + 20 + heraldedLocations.length + rawPairs.length * 2) +
        BigInt(L * (w + 1) * 8 + rawPairs.length * 1024) +
        BigInt(locations.reduce((s, x) => s + x.alternatives, 0) * (totalGates + R * k + 10));
    if (
      requiredWork > BigInt(r.maximumDecoderWork) ||
      c.requiredDecoderWork !== String(requiredWork)
    )
      return mismatch('Original declared decoder work cap differs');
    const a = boundedComplexRational(r.maxRationalBits),
      zero = a.f(0n),
      one = a.f(1n),
      f = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      overrides = new Map((r.perLocationOverrides ?? []).map((x) => [x.locationId, x.probability]));
    if (
      overrides.size !== (r.perLocationOverrides ?? []).length ||
      [...overrides.keys()].some((id) => !locations.some((x) => x.id === id))
    )
      return mismatch('Original per-location probability override identity invalid');
    const rates = locations.map((x) => f(overrides.get(x.id) ?? r.faultProbabilityByKind[x.kind]));
    if (rates.some((p) => p.n < 0n || p.n > p.d))
      return mismatch('Original declared location probability invalid');
    const byKind = r.conditionalPauliProbabilitiesByKind ?? {},
      kindSizes = { prep: 3, gate: 15, idle: 3, measurement: 1 } as const;
    if (Object.keys(byKind).some((k) => !['prep', 'gate', 'idle', 'measurement'].includes(k)))
      return mismatch('Original conditional Pauli kind identity differs');
    const parse = (
      list: ReadonlyArray<{ numerator: number | string; denominator: number | string }>,
      length: number,
    ) => {
      if (!Array.isArray(list) || list.length !== length)
        throw new RangeError('Original conditional Pauli distribution length differs');
      const v = list.map(f),
        sum = v.reduce((s, x) => a.add(s, x), zero);
      if (v.some((x) => x.n < 0n || x.n > x.d) || sum.n !== sum.d)
        throw new RangeError('Original conditional Pauli probability mass not normalized');
      return v;
    };
    const kinds = new Map<string, SignedRational[]>();
    for (const kind of ['prep', 'gate', 'idle', 'measurement'] as const) {
      const v = byKind[kind];
      if (v !== undefined) kinds.set(kind, parse(v, kindSizes[kind]));
    }
    const overridesConditional = r.perLocationConditionalPauliProbabilities ?? [];
    if (
      new Set(overridesConditional.map((x) => x.locationId)).size !== overridesConditional.length ||
      overridesConditional.some((x) => !locations.some((y) => y.id === x.locationId))
    )
      return mismatch('Original conditional Pauli location override identity differs');
    const conditional = locations.map((loc) => {
      const override = overridesConditional.find((x) => x.locationId === loc.id);
      if (override) return parse(override.probabilities, loc.alternatives);
      return (
        kinds.get(loc.kind) ??
        Array.from({ length: loc.alternatives }, () => a.f(1n, BigInt(loc.alternatives)))
      );
    });
    const declaredConditionalPauliProbabilities = locations.map((loc, i) => ({
      locationId: loc.id,
      probabilities: conditional[i]!.map(serializeSignedRational),
    }));

    const codeMarginals = locations.map((loc, i) => [
        a.sub(one, rates[i]!),
        ...conditional[i]!.map((v) => a.mul(rates[i]!, v)),
      ]),
      used = new Set<string>(),
      pairs: Array<{ first: number; second: number; probabilities: SignedRational[][] }> = [];
    for (const x of rawPairs) {
      const first = locations.findIndex((v) => v.id === x.firstLocationId),
        second = locations.findIndex((v) => v.id === x.secondLocationId);
      if (
        first < 0 ||
        second < 0 ||
        first === second ||
        used.has(x.firstLocationId) ||
        used.has(x.secondLocationId)
      )
        return mismatch('Original correlated location pairs must be disjoint');
      const ma = codeMarginals[first]!,
        mb = codeMarginals[second]!;
      if (
        Object.is(Array.isArray(x.probabilities), false) ||
        x.probabilities.length !== ma.length ||
        x.probabilities.some(
          (row) => Object.is(Array.isArray(row), false) || row.length !== mb.length,
        )
      )
        return mismatch('Original correlated location joint Pauli matrix layout differs');
      const probabilities = x.probabilities.map((row) => row.map(f)),
        sumA = Array<SignedRational>(ma.length).fill(zero),
        sumB = Array<SignedRational>(mb.length).fill(zero);
      for (const [i, row] of probabilities.entries())
        for (const [j, mass] of row.entries()) {
          if (mass.n < 0n || mass.n > mass.d)
            return mismatch('Original correlated location joint probability outside unit interval');
          sumA[i] = a.add(sumA[i]!, mass);
          sumB[j] = a.add(sumB[j]!, mass);
        }
      if (
        sumA.some((v, i) => v.n * ma[i]!.d !== v.d * ma[i]!.n) ||
        sumB.some((v, i) => v.n * mb[i]!.d !== v.d * mb[i]!.n)
      )
        return mismatch('Original correlated location single-site marginals differ');
      used.add(x.firstLocationId);
      used.add(x.secondLocationId);
      pairs.push({ first, second, probabilities });
    }
    const declaredCorrelatedLocationPairs = pairs.map((pair) => ({
      firstLocationId: locations[pair.first]!.id,
      secondLocationId: locations[pair.second]!.id,
      probabilities: pair.probabilities.map((row) => row.map(serializeSignedRational)),
    }));
    const checkMap = new Map(checks.map((x) => [x.id, x])),
      gates = rounds.map((round) =>
        round.gateOrder.map((g) =>
          checkMap.get(g.checkId)!.basis === 'X'
            ? { control: g.checkId, target: g.dataId }
            : { control: g.dataId, target: g.checkId },
        ),
      ),
      h = checks.map((x) => ({
        basis: x.basis,
        bits: data.map((d) => (x.dataIds.includes(d) ? 1 : 0)),
      }));
    const span = (rows: typeof h) => {
      let s = new Set<bigint>([0n]);
      for (const row of rows) {
        const b = row.bits.reduce((sum, v, i) => sum | (BigInt(v) << BigInt(i)), 0n);
        s = new Set([...s, ...[...s].map((x) => x ^ b)]);
      }
      return [...s];
    };
    const xs = span(h.filter((x) => x.basis === 'X')),
      zs = span(h.filter((x) => x.basis === 'Z')),
      independent =
        required *
        BigInt(
          L * 3 +
            totalGates * (n + k + 3) +
            R * k * 3 +
            n * k +
            xs.length +
            zs.length +
            20 +
            heraldedLocations.length +
            rawPairs.length * 2,
        );
    if (independent > BigInt(maxIndependentDecoderWork))
      return {
        status: 'independent-repeated-CSS-decoder-work-withheld' as const,
        certificate: null,
      };
    const mask = (x: readonly number[]) => x.reduce((s, v, i) => s | (BigInt(v) << BigInt(i)), 0n),
      canonical = (bits: readonly number[], span: readonly bigint[]) => {
        const b = mask(bits),
          v = span.reduce((min, x) => {
            const q = b ^ x;
            return q < min ? q : min;
          }, b);
        return Array.from({ length: n }, (_, i) => (v & (1n << BigInt(i)) ? '1' : '0')).join('');
      };
    const table = new Map<string, Map<string, SignedRational>>();
    const weightMass = Array<SignedRational>(w + 1).fill(zero);
    let entries = 0,
      enumerated = 0;
    const account = (selected: ReadonlyArray<{ index: number; code: number }>) => {
      enumerated++;
      const chosen = new Map(selected.map((x) => [x.index, x.code]));
      let mass = one;
      for (const [i, loc] of locations.entries())
        if (!used.has(loc.id)) mass = a.mul(mass, codeMarginals[i]![chosen.get(i) ?? 0]!);
      for (const pair of pairs)
        mass = a.mul(
          mass,
          pair.probabilities[chosen.get(pair.first) ?? 0]![chosen.get(pair.second) ?? 0]!,
        );
      weightMass[selected.length] = a.add(weightMass[selected.length]!, mass);
      if (mass.n === 0n) return;
      const possible = selected.map((x) => ({ location: locations[x.index]!, code: x.code })),
        px = Array<number>(all.length).fill(0),
        pz = Array<number>(all.length).fill(0),
        records: number[][] = [];
      const inject = (loc: (typeof locations)[number], code: number) => {
        for (const [i, id] of loc.qubits.entries()) {
          const j = all.indexOf(id);
          px[j] = px[j]! ^ ((code >> (2 * i)) & 1);
          pz[j] = pz[j]! ^ ((code >> (2 * i + 1)) & 1);
        }
      };
      for (let ri = 0; ri < R; ri++) {
        px.fill(0, n);
        pz.fill(0, n);
        for (const x of possible)
          if (x.location.roundIndex === ri && x.location.kind === 'prep')
            inject(x.location, x.code);
        for (let i = 0; i <= gates[ri]!.length; i++) {
          for (const x of possible)
            if (
              x.location.roundIndex === ri &&
              x.location.kind === 'idle' &&
              x.location.index === i
            )
              inject(x.location, x.code);
          if (i === gates[ri]!.length) continue;
          const g = gates[ri]![i]!,
            u = all.indexOf(g.control),
            v = all.indexOf(g.target);
          px[v] = px[v]! ^ px[u]!;
          pz[u] = pz[u]! ^ pz[v]!;
          for (const x of possible)
            if (
              x.location.roundIndex === ri &&
              x.location.kind === 'gate' &&
              x.location.index === i
            )
              inject(x.location, x.code);
        }
        records.push(
          checks.map(
            (ch, j) =>
              (ch.basis === 'X' ? pz[n + j]! : px[n + j]!) ^
              (possible.some(
                (x) =>
                  x.location.roundIndex === ri &&
                  x.location.kind === 'measurement' &&
                  x.location.index === j,
              )
                ? 1
                : 0),
          ),
        );
      }
      const dx = px.slice(0, n),
        dz = pz.slice(0, n),
        terminal = h.map(
          (row) =>
            row.bits.reduce<number>((s, b, i) => s + b * (row.basis === 'X' ? dz[i]! : dx[i]!), 0) %
            2,
        ),
        detectors = records.flatMap((row, i) =>
          row.map((v, j) => v ^ (i ? records[i - 1]![j]! : 0)),
        );
      detectors.push(...terminal.map((v, j) => v ^ records[R - 1]![j]!));
      const d =
          detectors.join('') + heraldedLocations.map((i) => (chosen.has(i) ? '1' : '0')).join(''),
        key = canonical(dx, xs) + ':' + canonical(dz, zs),
        group = table.get(d) ?? new Map<string, SignedRational>(),
        old = group.get(key);
      if (old === undefined && ++entries > r.maximumDetectorCosetEntries)
        throw new Error('Original detector coset table exceeds work cap');
      group.set(key, a.add(old ?? zero, mass));
      table.set(d, group);
    };
    account([]);
    for (let weight = 1; weight <= w; weight++) {
      const loc = Array.from({ length: weight }, (_, i) => i);
      for (;;) {
        const radices = loc.map((i) => locations[i]!.alternatives),
          population = radices.reduce((s, x) => s * x, 1);
        for (let v = 0; v < population; v++) {
          let x = v;
          account(
            loc.map((index, i) => {
              const code = (x % radices[i]!) + 1;
              x = Math.floor(x / radices[i]!);
              return { index, code };
            }),
          );
        }
        let i = weight - 1;
        while (i >= 0 && loc[i] === L - weight + i) i--;
        if (i < 0) break;
        loc[i]!++;
        for (let j = i + 1; j < weight; j++) loc[j] = loc[j - 1]! + 1;
      }
    }
    if (BigInt(enumerated) !== required)
      return mismatch('Independent truncated complete fault population differs');
    let enumeratedMass = zero,
      correct = zero;
    const rows = [...table.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([detector, group]) => {
        const cosets = [...group.entries()].sort((a, b) => a[0].localeCompare(b[0])),
          sorted = [...cosets].sort((a1, b1) => {
            const cmp = a.sub(b1[1], a1[1]).n;
            return cmp > 0n ? 1 : cmp < 0n ? -1 : a1[0].localeCompare(b1[0]);
          }),
          total = cosets.reduce((s, x) => a.add(s, x[1]), zero),
          best = sorted[0]!;
        enumeratedMass = a.add(enumeratedMass, total);
        correct = a.add(correct, best[1]);
        return {
          detector,
          cosets: cosets.map(([coset, mass]) => ({ coset, mass: serializeSignedRational(mass) })),
          selectedCoset: best[0],
          selectedMass: serializeSignedRational(best[1]),
          totalMass: serializeSignedRational(total),
        };
      });
    if (
      a.sub(
        weightMass.reduce((s, v) => a.add(s, v), zero),
        enumeratedMass,
      ).n !== 0n
    )
      return mismatch('Original independent weight probability census inconsistent');
    const faultCountProbabilityMass = weightMass.map(serializeSignedRational);
    const tail = a.sub(one, enumeratedMass),
      lower = a.sub(enumeratedMass, correct),
      upper = a.sub(one, correct),
      digest = createHash('sha256')
        .update(
          JSON.stringify([
            r,
            census.certificate.artifactDigest,
            rows,
            enumerated,
            serializeSignedRational(enumeratedMass),
            serializeSignedRational(correct),
            faultCountProbabilityMass,
            declaredConditionalPauliProbabilities,
            syndromeDetectorBitCount,
            heraldedLocationIds,
            declaredCorrelatedLocationPairs,
          ]),
        )
        .digest('hex');
    if (
      tail.n < 0n ||
      lower.n < 0n ||
      upper.n < 0n ||
      !Object.is(p.status, 'certified-declared-repeated-CSS-truncated-MAP-decoder-envelope') ||
      !Object.is(
        p.scope,
        rawPairs.length
          ? 'finite-repeated-abstract-CSS-independent-disjoint-location-group-truncated-MAP-decoder-envelope'
          : 'finite-repeated-abstract-CSS-independent-location-truncated-MAP-decoder-envelope',
      ) ||
      JSON.stringify([
        c.rows,
        c.enumeratedFaultCases,
        c.enumeratedMass,
        c.faultCountProbabilityMass,
        c.declaredConditionalPauliProbabilities,
        c.syndromeDetectorBitCount,
        c.heraldedLocationIds,
        c.declaredCorrelatedLocationPairs,
        c.unexaminedTailMass,
        c.truncatedMapCorrectMass,
        c.optimalLogicalFailureLower,
        c.optimalLogicalFailureUpper,
        c.artifactDigest,
        c.actualPhysicalLogicalFailureRateEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          rows,
          enumerated,
          serializeSignedRational(enumeratedMass),
          faultCountProbabilityMass,
          declaredConditionalPauliProbabilities,
          syndromeDetectorBitCount,
          heraldedLocationIds,
          declaredCorrelatedLocationPairs,
          serializeSignedRational(tail),
          serializeSignedRational(correct),
          serializeSignedRational(lower),
          serializeSignedRational(upper),
          digest,
          false,
          false,
        ])
    )
      return mismatch('Original exact truncated MAP detector-coset probability envelope differs');
    return {
      status: 'verified-declared-repeated-CSS-truncated-MAP-decoder-envelope' as const,
      certificate: {
        optimalLogicalFailureLower: serializeSignedRational(lower),
        optimalLogicalFailureUpper: serializeSignedRational(upper),
        unexaminedTailMass: serializeSignedRational(tail),
        artifactDigest: digest,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
