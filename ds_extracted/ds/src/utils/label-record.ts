/** User-defined identifiers are arbitrary strings, never prototype members. */
export function ownNumber(
  record: Record<string, number> | undefined,
  key: string,
): number | undefined {
  return record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined;
}
/** Keep plain Record serialization while treating "__proto__" as an own data key. */
export function setOwnNumber(record: Record<string, number>, key: string, value: number): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}
