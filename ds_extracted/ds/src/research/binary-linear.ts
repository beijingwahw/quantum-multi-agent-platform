/** Internal exact binary-vector operations. Coordinate zero is the first character. */
export function parseBinaryRow(row: string, n: number, label: string): bigint {
  if (typeof row !== 'string' || row.length !== n || /[^01]/.test(row)) {
    throw new RangeError(`Invalid ${label} binary row (bit mask)`);
  }
  let value = 0n;
  for (let i = 0; i < n; i++) if (row[i] === '1') value |= 1n << BigInt(i);
  return value;
}

export function gf2Rank(rows: readonly bigint[]): number {
  const pivots = new Map<number, bigint>();
  for (const row of rows) {
    let current = row;
    while (current !== 0n) {
      const bit = current.toString(2).length - 1;
      const known = pivots.get(bit);
      if (known === undefined) {
        pivots.set(bit, current);
        break;
      }
      current ^= known;
    }
  }
  return pivots.size;
}

export function oddParity(value: bigint): boolean {
  let odd = false;
  for (let rest = value; rest !== 0n; rest &= rest - 1n) odd = !odd;
  return odd;
}

export function binaryMaskToRow(mask: bigint, n: number): string {
  return Array.from({ length: n }, (_, i) => ((mask & (1n << BigInt(i))) === 0n ? '0' : '1')).join(
    '',
  );
}
