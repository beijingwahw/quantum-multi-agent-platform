/** Shared identity encoding for an undirected coupling topology. */
export function isRoutingLabel(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** A tuple encoding is injective even when IDs contain separator characters. */
export function routingEdgeKey(a: string, b: string): string {
  return JSON.stringify(a < b ? [a, b] : [b, a]);
}
