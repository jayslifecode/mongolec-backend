jest.mock('../src/middleware/submission-throttle', () => ({
  assertSubmissionAllowed: async () => undefined,
}));
// jest.config resets jest.fn() implementations before each test, so the mocks below are plain
// functions recording into arrays (names must start with "mock" to be used in factories).
const mockSent: any[] = [];
let mockSendFails = false;

jest.mock('@/libs/email', () => ({
  sendEmail: (input: any) => {
    mockSent.push(input);
    return mockSendFails ? Promise.reject(new Error('resend down')) : Promise.resolve({ sent: true, id: 'e1' });
  },
  getAdminNotifyEmail: () => 'team@example.org',
}));
jest.mock('@/utils/logger', () => ({
  createLogger: () => ({ info: () => {}, warn: () => {}, error: () => {}, debug: () => {} }),
}));
jest.mock('@/config', () => ({
  config: { qpay: { callbackSecret: 's', callbackBaseUrl: 'https://api.x', invoiceTtlMinutes: 30 } },
}));
jest.mock('@/libs/qpay/qpay-client', () => ({
  createInvoice: () => Promise.resolve({}),
  cancelInvoice: () => Promise.resolve({}),
  checkPayment: () =>
    Promise.resolve({
      count: 1,
      paidAmount: 90000,
      raw: {},
      rows: [{ paymentId: 'qp-1', paymentStatus: 'PAID', fee: 0, netAmount: 90000 }],
    }),
}));

import { orderMutations } from '../src/graphql/resolvers/mutations/order';
import { confirmPayment } from '../src/libs/qpay/qpay-service';

const flush = () => new Promise(resolve => setImmediate(resolve));

const SAVED_ORDER = {
  id: 'order-1',
  orderNumber: 'MEC-20261130-ABC123',
  customerName: 'Bat',
  phone: '99001122',
  email: 'bat@example.com',
  address: 'UB, Khan-Uul',
  deliveryMethod: 'DELIVERY',
  notes: null,
  status: 'AWAITING_PAYMENT',
  subtotal: 90000,
  discountTotal: 0,
  total: 90000,
  currency: 'MNT',
  createdAt: new Date('2026-11-30T04:05:00.000Z'),
  items: [{ name: 'Snow Leopard Tee', variantName: 'L', quantity: 2, unitPrice: 45000 }],
};

function orderContext() {
  const product = {
    id: 'prod-1',
    name: { en: 'Snow Leopard Tee' },
    price: 45000,
    currency: 'MNT',
    inventory: 10,
    trackInventory: true,
    allowBackorder: false,
    status: 'ACTIVE',
    featuredImage: null,
    tenantId: 'tenant-mec',
    deletedAt: null,
    discounts: [],
  };
  const tx = {
    merchProduct: { findUnique: () => Promise.resolve(product) },
    merchOrder: {
      create: ({ data }: any) =>
        Promise.resolve({ ...SAVED_ORDER, ...data, id: 'order-1', createdAt: SAVED_ORDER.createdAt, items: data.items.create }),
    },
  };
  return {
    prisma: { $transaction: (cb: any) => cb(tx) },
    user: undefined,
    tenant: { id: 'tenant-mec' },
  } as any;
}

const INPUT = {
  customerName: 'Bat',
  phone: '99001122',
  email: 'bat@example.com',
  address: 'UB, Khan-Uul',
  items: [{ productId: 'prod-1', quantity: 2, variantName: 'L' }],
};

beforeEach(() => {
  mockSent.length = 0;
  mockSendFails = false;
});

describe('new merch order notification', () => {
  it('emails the team, as Mongol Ecology Center, with the order details', async () => {
    const order = await orderMutations.createMerchOrder({}, { input: INPUT }, orderContext());
    await flush();

    expect(mockSent).toHaveLength(1);
    expect(mockSent[0].to).toBe('team@example.org');
    expect(mockSent[0].brand).toBe('mec');
    expect(mockSent[0].subject).toContain(order.orderNumber);
    expect(mockSent[0].html).toContain('Snow Leopard Tee');
    expect(mockSent[0].replyTo).toBe('bat@example.com');
  });

  it('still returns the order when the email fails', async () => {
    mockSendFails = true;
    const order = await orderMutations.createMerchOrder({}, { input: INPUT }, orderContext());
    await flush();

    expect(order.orderNumber).toMatch(/^MEC-/);
  });

  it('still returns the order when the email cannot even be built', async () => {
    const context = orderContext();
    const realTransaction = context.prisma.$transaction;
    context.prisma.$transaction = async (cb: any) => ({ ...(await realTransaction(cb)), items: 'not a list' });

    const order = await orderMutations.createMerchOrder({}, { input: INPUT }, context);
    await flush();

    expect(order.orderNumber).toMatch(/^MEC-/);
    expect(mockSent).toHaveLength(0);
  });

  it('sends nothing when the order is rejected', async () => {
    await expect(
      orderMutations.createMerchOrder({}, { input: { ...INPUT, items: [] } }, orderContext())
    ).rejects.toThrow('Cart is empty');
    await flush();

    expect(mockSent).toHaveLength(0);
  });
});

describe('paid merch order notification', () => {
  function paymentPrisma() {
    const prisma: any = {
      payment: {
        findFirst: () => Promise.resolve({ id: 'pay-1', orderId: 'order-1', qpayInvoiceId: 'inv-1', status: 'PENDING' }),
        update: () => Promise.resolve({}),
        updateMany: () => Promise.resolve({ count: 1 }),
      },
      merchOrder: {
        update: () => Promise.resolve({ id: 'order-1', status: 'PAID' }),
        findUnique: () => Promise.resolve({ ...SAVED_ORDER, status: 'PAID' }),
      },
      merchOrderItem: { findMany: () => Promise.resolve([]) },
      merchProduct: { findUnique: () => Promise.resolve(null), update: () => Promise.resolve({}) },
    };
    prisma.$transaction = (fn: (tx: unknown) => unknown) => fn(prisma);
    return prisma;
  }

  it('emails the team once the payment is confirmed', async () => {
    await confirmPayment(paymentPrisma(), 'order-1');
    await flush();

    expect(mockSent).toHaveLength(1);
    expect(mockSent[0].subject).toBe('Payment received: merch order MEC-20261130-ABC123 · ₮90,000');
    expect(mockSent[0].brand).toBe('mec');
  });

  it('sends nothing when there is no pending payment to confirm', async () => {
    const prisma = paymentPrisma();
    prisma.payment.findFirst = () => Promise.resolve(null);
    await confirmPayment(prisma, 'order-1');
    await flush();

    expect(mockSent).toHaveLength(0);
  });
});
