/**
 * Field resolvers hiding internal fields from anonymous (public website) callers. Signed-in staff
 * still get the stored value.
 */
const hideFromAnonymous =
  (field: string) =>
  (parent: Record<string, unknown>, _args: unknown, context: { user?: unknown }) =>
    context.user ? (parent[field] ?? null) : null;

export const publicFieldGuards = {
  MerchProduct: {
    costPrice: hideFromAnonymous('costPrice'),
    minStock: hideFromAnonymous('minStock'),
    maxStock: hideFromAnonymous('maxStock'),
  },
  ParkPartnership: {
    contactPerson: hideFromAnonymous('contactPerson'),
    contactEmail: hideFromAnonymous('contactEmail'),
    contactPhone: hideFromAnonymous('contactPhone'),
  },
};
