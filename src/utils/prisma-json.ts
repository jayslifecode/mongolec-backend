import { Prisma } from '@prisma/client';

/** Optional (`Json?`) columns of every Prisma model, read from the generated schema. */
const NULLABLE_JSON_FIELDS: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  Prisma.dmmf.datamodel.models.map(model => [
    model.name,
    new Set(model.fields.filter(f => f.type === 'Json' && !f.isRequired).map(f => f.name)),
  ])
);

/**
 * Prisma refuses a plain `null` for a `Json?` column ("Expected NullableJsonNullValueInput
 * or InputJsonValue, provided null"), but the admin sends `null` when a form section is
 * cleared (no gallery, no options, no terms). Returns a copy of `data` where those nulls
 * become `Prisma.DbNull`, i.e. SQL NULL — what "cleared" means. Other values are untouched.
 */
export function withJsonNulls<T extends Record<string, unknown>>(
  model: Prisma.ModelName,
  data: T
): T {
  const fields = NULLABLE_JSON_FIELDS.get(model);
  if (!fields || fields.size === 0) return data;
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => [
      key,
      value === null && fields.has(key) ? Prisma.DbNull : value,
    ])
  ) as T;
}
