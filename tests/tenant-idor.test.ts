import { orderQueries } from '../src/graphql/resolvers/queries/order';
import { orderMutations } from '../src/graphql/resolvers/mutations/order';
import { orderExportMutations } from '../src/graphql/resolvers/mutations/order-export';
import { discountQueries } from '../src/graphql/resolvers/queries/discount';
import { discountMutations } from '../src/graphql/resolvers/mutations/discount';
import { merchMutations } from '../src/graphql/resolvers/mutations/merch';
import { contentMutations } from '../src/graphql/resolvers/mutations/content';
import { NotFoundError } from '../src/utils/errors';

const PERMS = [
  'merch:read', 'merch:create', 'merch:update', 'merch:delete',
  'merch:category:create', 'merch:category:update', 'merch:category:delete',
  'content:create', 'content:update', 'content:delete',
];

function ctx(roles: string[] = ['admin']) {
  const model = () => ({
    findFirst: jest.fn().mockResolvedValue(null),
    findUnique: jest.fn().mockResolvedValue(null),
    findMany: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    update: jest.fn().mockResolvedValue({ id: 'x', items: [] }),
  });
  const prisma: any = {
    merchOrder: model(), merchDiscount: model(), merchProduct: model(),
    merchVariant: model(), merchCategory: model(), content: model(),
  };
  prisma.$transaction = jest.fn(async (cb: any) => cb(prisma));
  return {
    prisma,
    user: { id: 'u1', tenantId: 'mine', roles, permissions: PERMS },
    tenant: { id: 'mine' },
  } as any;
}

describe('cross-tenant access is blocked for tenant admins', () => {
  it('getMerchOrders ignores a client tenantId', async () => {
    const c = ctx();
    await orderQueries.getMerchOrders(null, { tenantId: 'other' }, c);
    expect(c.prisma.merchOrder.findMany.mock.calls[0][0].where.tenantId).toBe('mine');
  });

  it('getMerchOrders lets a super admin pick or omit the tenant', async () => {
    const c = ctx(['super_admin']);
    await orderQueries.getMerchOrders(null, { tenantId: 'other' }, c);
    expect(c.prisma.merchOrder.findMany.mock.calls[0][0].where.tenantId).toBe('other');
    await orderQueries.getMerchOrders(null, {}, c);
    expect(c.prisma.merchOrder.findMany.mock.calls[1][0].where.tenantId).toBeUndefined();
  });

  it('getMerchOrderById scopes by tenant and returns null when not found', async () => {
    const c = ctx();
    const res = await orderQueries.getMerchOrderById(null, { id: 'o1' }, c);
    expect(res).toBeNull();
    expect(c.prisma.merchOrder.findFirst.mock.calls[0][0].where).toEqual({ id: 'o1', tenantId: 'mine' });
  });

  it('updateMerchOrderStatus rejects an order of another tenant', async () => {
    const c = ctx();
    await expect(
      orderMutations.updateMerchOrderStatus(null, { id: 'o1', status: 'SHIPPED' }, c)
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(c.prisma.merchOrder.update).not.toHaveBeenCalled();
  });

  it('exportMerchOrders ignores tenantId and scopes orderIds', async () => {
    const c = ctx();
    await orderExportMutations.exportMerchOrders(
      null, { input: { tenantId: 'other', orderIds: ['o1'] } }, c
    );
    expect(c.prisma.merchOrder.findMany.mock.calls[0][0].where).toMatchObject({
      tenantId: 'mine', id: { in: ['o1'] },
    });
  });

  it('getMerchDiscountById scopes by tenant', async () => {
    const c = ctx();
    await discountQueries.getMerchDiscountById(null, { id: 'd1' }, c);
    expect(c.prisma.merchDiscount.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'd1', tenantId: 'mine' });
  });

  it('getMerchDiscounts ignores tenantId arg', async () => {
    const c = ctx();
    await discountQueries.getMerchDiscounts(null, { tenantId: 'other' }, c);
    expect(c.prisma.merchDiscount.findMany.mock.calls[0][0].where.tenantId).toBe('mine');
  });

  it('updateMerchDiscount and deleteMerchDiscount reject other-tenant discounts', async () => {
    const c = ctx();
    await expect(discountMutations.updateMerchDiscount(null, { id: 'd1', input: {} }, c)).rejects.toBeInstanceOf(NotFoundError);
    await expect(discountMutations.deleteMerchDiscount(null, { id: 'd1' }, c)).rejects.toBeInstanceOf(NotFoundError);
    expect(c.prisma.merchDiscount.update).not.toHaveBeenCalled();
  });

  it('discount productIds must belong to the tenant', async () => {
    const c = ctx();
    c.prisma.merchProduct.findMany.mockResolvedValue([{ id: 'p1' }]);
    await expect(
      discountMutations.createMerchDiscount(null, { input: { productIds: ['p1', 'p2'] } }, c)
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('product update/delete reject other-tenant products', async () => {
    const c = ctx();
    await expect(merchMutations.updateMerchProduct(null, { id: 'p1', input: {} } as any, c)).rejects.toBeInstanceOf(NotFoundError);
    await expect(merchMutations.deleteMerchProduct(null, { id: 'p1' } as any, c)).rejects.toBeInstanceOf(NotFoundError);
    expect(c.prisma.merchProduct.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'p1', tenantId: 'mine' });
  });

  it('product create rejects a categoryId from another tenant', async () => {
    const c = ctx();
    c.prisma.merchProduct.create = jest.fn();
    await expect(
      merchMutations.createMerchProduct(null, { input: { name: { en: 'a' }, categoryId: 'cat-x' } } as any, c)
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(c.prisma.merchProduct.create).not.toHaveBeenCalled();
  });

  it('variant create/update/delete are tenant checked', async () => {
    const c = ctx();
    await expect(merchMutations.createMerchVariant(null, { productId: 'p1', input: {} }, c)).rejects.toBeInstanceOf(NotFoundError);
    await expect(merchMutations.updateMerchVariant(null, { id: 'v1', input: {} }, c)).rejects.toBeInstanceOf(NotFoundError);
    await expect(merchMutations.deleteMerchVariant(null, { id: 'v1' }, c)).rejects.toBeInstanceOf(NotFoundError);
    expect(c.prisma.merchVariant.update).not.toHaveBeenCalled();
    expect(c.prisma.merchVariant.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'v1', product: { tenantId: 'mine' } });
  });

  it('category update/delete reject other-tenant categories', async () => {
    const c = ctx();
    await expect(merchMutations.updateMerchCategory(null, { id: 'c1', input: {} } as any, c)).rejects.toBeInstanceOf(NotFoundError);
    await expect(merchMutations.deleteMerchCategory(null, { id: 'c1' }, c)).rejects.toBeInstanceOf(NotFoundError);
    expect(c.prisma.merchCategory.update).not.toHaveBeenCalled();
  });

  it('content update/delete reject other-tenant content', async () => {
    const c = ctx();
    await expect(contentMutations.updateContent(null, { id: 'k1', input: {} } as any, c)).rejects.toBeInstanceOf(NotFoundError);
    await expect(contentMutations.deleteContent(null, { id: 'k1' }, c)).rejects.toBeInstanceOf(NotFoundError);
    expect(c.prisma.content.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'k1', tenantId: 'mine' });
    expect(c.prisma.content.update).not.toHaveBeenCalled();
  });

  it('super admin is not confined on content', async () => {
    const c = ctx(['super_admin']);
    await expect(contentMutations.deleteContent(null, { id: 'k1' }, c)).rejects.toBeInstanceOf(NotFoundError);
    expect(c.prisma.content.findFirst.mock.calls[0][0].where).toEqual({ id: 'k1' });
  });
});
