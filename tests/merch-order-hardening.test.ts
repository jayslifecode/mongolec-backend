import { orderMutations } from '../src/graphql/resolvers/mutations/order';

const mockThrottleCalls: unknown[][] = [];
jest.mock('../src/middleware/submission-throttle', () => ({
  assertSubmissionAllowed: async (...args: unknown[]) => {
    mockThrottleCalls.push(args);
  },
}));
jest.mock('../src/libs/merch-order-notifications', () => ({
  notifyTeamOfNewOrder: () => undefined,
}));

const product = (over: any = {}) => ({
  id: 'p1', name: { en: 'Tee' }, price: 100, currency: 'MNT', inventory: 10,
  trackInventory: false, allowBackorder: true, status: 'ACTIVE', featuredImage: null,
  tenantId: 'tenant-1', deletedAt: null, discounts: [], ...over,
});

function build(products: any[], variant: any = null, ctxTenant: any = { id: 'tenant-1' }) {
  const tx: any = {
    merchProduct: {
      findUnique: jest.fn().mockImplementation(({ where }: any) =>
        Promise.resolve(products.find(p => p.id === where.id) ?? null)),
    },
    merchVariant: { findFirst: jest.fn().mockResolvedValue(variant) },
    merchOrder: {
      create: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'o1', ...data, items: [] })),
    },
  };
  const prisma: any = { $transaction: jest.fn(async (cb: any) => cb(tx)) };
  return { context: { prisma, tenant: ctxTenant ?? undefined, req: { ip: '1.2.3.4' } } as any, tx };
}

const base = { customerName: 'A', phone: '1', address: 'x' };
const run = (context: any, input: any) =>
  orderMutations.createMerchOrder({}, { input: { ...base, ...input } }, context);

describe('createMerchOrder hardening', () => {
  it('rejects a cart mixing tenants', async () => {
    const { context } = build([product(), product({ id: 'p2', tenantId: 'tenant-2' })], null, null);
    await expect(run(context, { items: [{ productId: 'p1', quantity: 1 }, { productId: 'p2', quantity: 1 }] }))
      .rejects.toThrow(/tenant/i);
  });

  it('rejects a product from another tenant than the request tenant', async () => {
    const { context } = build([product({ tenantId: 'tenant-2' })]);
    await expect(run(context, { items: [{ productId: 'p1', quantity: 1 }] })).rejects.toThrow(/tenant|not found/i);
  });

  it('ignores a client supplied tenantId and uses the product tenant', async () => {
    const { context, tx } = build([product()], null, null);
    await run(context, { tenantId: 'evil', items: [{ productId: 'p1', quantity: 1 }] });
    expect(tx.merchOrder.create.mock.calls[0][0].data.tenantId).toBe('tenant-1');
  });

  it('takes the currency from the product, not the client', async () => {
    const { context, tx } = build([product({ currency: 'MNT' })]);
    await run(context, { currency: 'USD', items: [{ productId: 'p1', quantity: 1 }] });
    expect(tx.merchOrder.create.mock.calls[0][0].data.currency).toBe('MNT');
  });

  it('rejects a variant that does not belong to the product', async () => {
    const { context } = build([product()], null);
    await expect(run(context, { items: [{ productId: 'p1', variantId: 'vX', quantity: 1 }] }))
      .rejects.toThrow(/variant/i);
  });

  it('charges the variant price and uses its title', async () => {
    const { context, tx } = build([product()], { id: 'v1', price: 150, title: { en: 'Large' } });
    await run(context, { items: [{ productId: 'p1', variantId: 'v1', quantity: 2 }] });
    const data = tx.merchOrder.create.mock.calls[0][0].data;
    expect(data.subtotal).toBe(300);
    expect(data.items.create[0].unitPrice).toBe(150);
    expect(tx.merchVariant.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'v1', productId: 'p1', deletedAt: null });
  });

  it.each([0, -1, 1.5, 100])('rejects quantity %p', async qty => {
    const { context } = build([product()]);
    await expect(run(context, { items: [{ productId: 'p1', quantity: qty }] })).rejects.toThrow(/quantity/i);
  });

  it('throttles by client IP', async () => {
    const { context } = build([product()]);
    await run(context, { items: [{ productId: 'p1', quantity: 1 }] });
    expect(mockThrottleCalls[mockThrottleCalls.length - 1].slice(0, 2)).toEqual(['merch-order', '1.2.3.4']);
  });
});
