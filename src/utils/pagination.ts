export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 100;
/** Signed-in staff: the admin loads whole lists (orders, news, rallies) in one request. */
export const MAX_STAFF_PAGE_LIMIT = 1000;

/** Largest page a caller may ask for: anonymous visitors get the small public cap. */
export function maxLimitFor(context: { user?: unknown }): number {
  return context.user ? MAX_STAFF_PAGE_LIMIT : MAX_PAGE_LIMIT;
}

/** A positive whole number no larger than `max`; anything else falls back to `fallback`. */
export function clampLimit(
  value: unknown,
  fallback: number = DEFAULT_PAGE_LIMIT,
  max: number = MAX_PAGE_LIMIT
): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) return fallback;
  return Math.min(value, max);
}

/** The requested sort field when it is on the allow-list, else the fallback. */
export function safeOrderBy(
  value: unknown,
  allowed: readonly string[],
  fallback: string
): string {
  return typeof value === 'string' && allowed.includes(value) ? value : fallback;
}

export function safeDirection(value: unknown): 'asc' | 'desc' {
  return value === 'asc' ? 'asc' : 'desc';
}
