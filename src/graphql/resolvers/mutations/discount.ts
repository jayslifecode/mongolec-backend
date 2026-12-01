import { GraphQLContext } from '@/types';
import { authenticated, withPermission } from '@/graphql/decorators/auth';
import { NotFoundError } from '@/utils/errors';
import { tenantScope } from '@/utils/tenant-scope';

const mapDiscount = (d: any) => ({
  ...d,
  productIds: (d.products || []).map((p: any) => p.id),
});

const connectProducts = (ids?: string[]) =>
  ids ? { connect: ids.map(id => ({ id })) } : undefined;
const setProducts = (ids?: string[]) => (ids ? { set: ids.map(id => ({ id })) } : undefined);

/** Every id must be a live product of `tenantId`, otherwise a discount could reach into another tenant. */
async function assertProductsInTenant(
  context: GraphQLContext,
  productIds: string[] | undefined,
  tenantId: string | undefined
): Promise<void> {
  if (!productIds?.length) return;
  const unique = Array.from(new Set(productIds));
  const found = await context.prisma.merchProduct.findMany({
    where: { id: { in: unique }, deletedAt: null, ...(tenantId ? { tenantId } : {}) },
    select: { id: true },
  });
  if (found.length !== unique.length) throw new NotFoundError('Merchandise product');
}

async function findOwnedDiscount(context: GraphQLContext, id: string) {
  const existing = await context.prisma.merchDiscount.findFirst({
    where: { id, deletedAt: null, ...tenantScope(context) },
    select: { id: true, tenantId: true },
  });
  if (!existing) throw new NotFoundError('Discount');
  return existing;
}

export const createMerchDiscount = withPermission('merch:create')(
  authenticated(async (_parent: unknown, args: { input: any }, context: GraphQLContext) => {
    const { productIds, tenantId: _ignoredTenantId, ...rest } = args.input;
    const tenantId = tenantScope(context).tenantId ?? (context.user as any).tenantId;
    await assertProductsInTenant(context, productIds, tenantId);
    const created = await context.prisma.merchDiscount.create({
      data: {
        ...rest,
        isActive: rest.isActive ?? true,
        tenantId,
        products: connectProducts(productIds),
      },
      include: { products: { select: { id: true } } },
    });
    return mapDiscount(created);
  })
);

export const updateMerchDiscount = withPermission('merch:update')(
  authenticated(
    async (_parent: unknown, args: { id: string; input: any }, context: GraphQLContext) => {
      const { productIds, tenantId: _ignoredTenantId, ...upd } = args.input;
      const existing = await findOwnedDiscount(context, args.id);
      await assertProductsInTenant(context, productIds, existing.tenantId);
      const updated = await context.prisma.merchDiscount.update({
        where: { id: args.id },
        data: { ...upd, ...(productIds ? { products: setProducts(productIds) } : {}) },
        include: { products: { select: { id: true } } },
      });
      return mapDiscount(updated);
    }
  )
);

export const deleteMerchDiscount = withPermission('merch:delete')(
  authenticated(async (_parent: unknown, args: { id: string }, context: GraphQLContext) => {
    await findOwnedDiscount(context, args.id);
    await context.prisma.merchDiscount.update({
      where: { id: args.id },
      data: { deletedAt: new Date() },
    });
    return true;
  })
);

export const discountMutations = {
  createMerchDiscount,
  updateMerchDiscount,
  deleteMerchDiscount,
};
