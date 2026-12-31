import { createHash } from 'node:crypto';

/** [[4,1,2]] code from arXiv:2612.26230v1 Eq. 1. Exact ideal
 * syndrome/flag recovery only: no noisy extraction, erased-ancilla circuit,
 * or circuit-level fault-tolerance claim. Global Pauli phases are irrelevant
 * for this syndrome correction criterion. */
const stabilizers = ['XXII', 'IIXX', 'ZZZZ'] as const;
const logicalX = 'XIXI',
  logicalZ = 'ZZII';
const paulis = ['I', 'X', 'Y', 'Z'] as const;
const pair = (a: string, b: string) => a !== 'I' && b !== 'I' && a !== b;
const anticommutes = (a: string, b: string) =>
  [...a].reduce((parity, p, i) => parity ^ (pair(p, b[i]!) ? 1 : 0), 0) === 1;
const product = (a: string, b: string) =>
  [...a]
    .map((p, i) => {
      const q = b[i]!;
      return p === 'I'
        ? q
        : q === 'I'
          ? p
          : p === q
            ? 'I'
            : paulis.find((r) => r !== 'I' && r !== p && r !== q)!;
    })
    .join('');
const syndrome = (p: string) => stabilizers.map((s) => (anticommutes(p, s) ? '1' : '0')).join('');
const pauli = (v: unknown): v is string => typeof v === 'string' && /^[IXYZ]{4}$/.test(v);
const arr = (x: unknown): boolean => Array.isArray(x);
const stabGroup = new Set(
  Array.from({ length: 8 }, (_, mask) =>
    stabilizers.reduce((p, s, i) => ((mask & (1 << i)) !== 0 ? product(p, s) : p), 'IIII'),
  ),
);
const logical = (p: string) => ({ x: anticommutes(p, logicalZ), z: anticommutes(p, logicalX) });
const defaults = ['IIII', 'ZIII', 'ZIIZ', 'IIZI'] as const;
export interface FlaggedErasureCase {
  readonly id: string;
  /** Exact observed erasure flags, 0-based. */
  readonly erasedSites: readonly number[];
  /** Explicit additional unflagged Pauli error candidates; only use when no site is flagged.
   * Defaults to the four declared correctable incoming errors, including identity. */
  readonly unflaggedCandidates?: readonly string[];
}
export interface FlaggedErasureRecoveryRequest {
  readonly contextId: string;
  readonly cases: readonly FlaggedErasureCase[];
}
export function certifyFlaggedFourQubitRecovery(r: FlaggedErasureRecoveryRequest) {
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !arr(r.cases) ||
    r.cases.length < 1 ||
    r.cases.length > 64
  )
    throw new RangeError('Invalid bounded erasure case bank');
  const ids = new Set<string>();
  const cases = Array.from(r.cases, (c) => {
    const raw: unknown = c;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      typeof c.id !== 'string' ||
      !c.id.trim() ||
      ids.has(c.id) ||
      !arr(c.erasedSites) ||
      c.erasedSites.length > 4 ||
      !Array.from(c.erasedSites).every((q) => Number.isSafeInteger(q) && q >= 0 && q < 4) ||
      new Set(c.erasedSites).size !== c.erasedSites.length
    )
      throw new RangeError('Invalid or ambiguous flag case');
    ids.add(c.id);
    const flags = [...c.erasedSites].sort((a, b) => a - b);
    let errors = ['IIII'];
    if (flags.length === 0) {
      const menu = c.unflaggedCandidates ?? defaults;
      if (
        !arr(menu) ||
        menu.length < 1 ||
        menu.length > 256 ||
        !Array.from(menu).every(pauli) ||
        new Set(menu).size !== menu.length
      )
        throw new RangeError('Invalid unflagged error menu');
      errors = [...menu].sort();
    } else {
      if (c.unflaggedCandidates !== undefined)
        throw new RangeError('Cannot silently combine flagged and unflagged errors');
      for (const site of flags)
        errors = errors.flatMap((e) => paulis.map((p) => e.slice(0, site) + p + e.slice(site + 1)));
    }
    const groups = new Map<string, string[]>();
    for (const error of errors) {
      const s = syndrome(error),
        group = groups.get(s) ?? [];
      group.push(error);
      groups.set(s, group);
    }
    const decisions = [...groups]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([s, group]) => {
        const correction = group[0]!;
        const residuals = group.map((e) => product(correction, e));
        if (residuals.some((p) => syndrome(p) !== '000'))
          throw new Error('Syndrome replay mismatch');
        const ambiguous = residuals.find((p) => !stabGroup.has(p)) ?? null;
        return {
          syndrome: s,
          candidates: group,
          correction: ambiguous === null ? correction : null,
          ambiguityWitness:
            ambiguous === null
              ? null
              : {
                  reference: correction,
                  conflicting: group[residuals.indexOf(ambiguous)]!,
                  relativePauli: ambiguous,
                  logical: logical(ambiguous),
                },
        };
      });
    return {
      id: c.id,
      flags,
      errorCount: errors.length,
      correctable: decisions.every((d) => d.correction !== null),
      decisions,
    };
  });
  return {
    contextDigest: createHash('sha256')
      .update(JSON.stringify([r.contextId, stabilizers, logicalX, logicalZ, cases]))
      .digest('hex'),
    code: '[[4,1,2]]' as const,
    stabilizers,
    logicalOperators: { X: logicalX, Z: logicalZ },
    allCorrectable: cases.every((c) => c.correctable),
    cases,
    scope: 'ideal-known-flags-and-syndromes' as const,
  };
}
