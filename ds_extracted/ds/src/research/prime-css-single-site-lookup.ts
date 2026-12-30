import { createHash } from 'node:crypto';
import {
  certifyPrimeCssLogicalBasis,
  type PrimeCssLogicalCode,
} from './prime-css-logical-certificate.js';
export interface PrimeCssSingleSiteLookupRequest {
  readonly code: PrimeCssLogicalCode;
  readonly maxErrors: number;
}
const key = (a: readonly number[], b: readonly number[]) => JSON.stringify([a, b]);
/** Construct the exact single-site Weyl syndrome correction table. Distinct
 * errors sharing a syndrome must have equal logical labels; otherwise that
 * syndrome cannot be certified correctable by one lookup entry. */
export function certifyPrimeCssSingleSiteLookup(input: PrimeCssSingleSiteLookupRequest) {
  const r = structuredClone(input),
    basis = certifyPrimeCssLogicalBasis(r.code),
    n = basis.physicalQudits,
    p = basis.prime;
  if (!Number.isSafeInteger(r.maxErrors) || r.maxErrors < 1 || r.maxErrors > 100000)
    throw new RangeError('Invalid bounded prime CSS lookup enumeration');
  const expected = 1 + n * (p * p - 1),
    scope =
      'exact-noiseless-prime-css-single-site-weyl-lookup-not-circuit-level-fault-tolerance' as const;
  if (expected > r.maxErrors)
    return { status: 'enumeration-budget-exhausted' as const, scope, certificate: null };
  type Row = {
    xSyndrome: number[];
    zSyndrome: number[];
    logicalX: number[];
    logicalZ: number[];
    correctionX: number[];
    correctionZ: number[];
    equivalentErrors: number;
  };
  const table = new Map<string, Row>();
  const x = Array<number>(n).fill(0),
    z = [...x];
  function admit() {
    const c = basis.classify(x, z),
      s = key(c.xSyndrome, c.zSyndrome),
      old = table.get(s);
    if (old) {
      if (key(c.logicalX, c.logicalZ) !== key(old.logicalX, old.logicalZ)) return false;
      old.equivalentErrors++;
    } else
      table.set(s, {
        ...c,
        correctionX: x.map((a) => (p - a) % p),
        correctionZ: z.map((a) => (p - a) % p),
        equivalentErrors: 1,
      });
    return true;
  }
  if (!admit()) throw new Error('Identity Weyl lookup invariant');
  for (let i = 0; i < n; i++)
    for (let a = 0; a < p; a++)
      for (let b = 0; b < p; b++) {
        if (a === 0 && b === 0) continue;
        x[i] = a;
        z[i] = b;
        if (!admit())
          return { status: 'ambiguous-single-site-syndrome' as const, scope, certificate: null };
        x[i] = 0;
        z[i] = 0;
      }
  const rows = [...table.values()];
  for (const row of rows) {
    const correction = basis.classify(row.correctionX, row.correctionZ);
    const opposite = (a: readonly number[], b: readonly number[]) =>
      a.every((x, i) => (x + b[i]!) % p === 0);
    if (
      !opposite(row.xSyndrome, correction.xSyndrome) ||
      !opposite(row.zSyndrome, correction.zSyndrome) ||
      !opposite(row.logicalX, correction.logicalX) ||
      !opposite(row.logicalZ, correction.logicalZ)
    )
      throw new Error('Lookup Weyl correction replay mismatch');
  }
  const digest = createHash('sha256')
    .update(JSON.stringify([basis.digest, rows]))
    .digest('hex');
  function lookup(xSyndrome: readonly number[], zSyndrome: readonly number[]) {
    if (
      xSyndrome.length !== basis.xRank ||
      zSyndrome.length !== basis.zRank ||
      [...xSyndrome, ...zSyndrome].some((a) => !Number.isInteger(a) || a < 0 || a >= p)
    )
      throw new RangeError('Invalid prime CSS syndrome');
    const row = table.get(key(xSyndrome, zSyndrome));
    return row === undefined ? null : structuredClone(row);
  }
  return {
    status: 'certified' as const,
    scope,
    certificate: {
      codeDigest: basis.digest,
      digest,
      enumeratedErrors: expected,
      distinctSyndromes: rows.length,
      rows: structuredClone(rows),
      lookup,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
