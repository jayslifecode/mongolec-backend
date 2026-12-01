import { GraphQLContext } from '@/types';
import { ValidationError, NotFoundError } from '@/utils/errors';
import { generateRandomString } from '@/utils/index';
import { getLocalizedContent } from '@/libs/localization';
import { createLogger } from '@/utils/logger';
import { authenticated, withPermission } from '@/graphql/decorators/auth';
import { resolveActiveDiscount } from '@/libs/discounts';
import { notifyTeamOfNewOrder } from '@/libs/merch-order-notifications';
import { tenantScope } from '@/utils/tenant-scope';
import { assertSubmissionAllowed } from '@/middleware/submission-throttle';

const VALID_ORDER_STATUSES = ['PENDING', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED'];
const VALID_DELIVERY_METHODS = ['DELIVERY', 'PICKUP'];

const logger = createLogger('MERCH_ORDER_MUTATIONS');

const MAX_ITEM_QUANTITY = 99;
const MAX_CART_LINES = 50;
const ORDER_LIMIT_PER_WINDOW = 10;
const ORDER_WINDOW_SEC = 600;

function getClientIp(context: GraphQLContext): string {
  return context.req?.ip || context.req?.socket?.remoteAddress || 'unknown';
}

export interface CreateMerchOrderItemInput {
  productId: string;
  variantId?: string | null;
  variantName?: string | null;
  quantity: number;
}

export interface CreateMerchOrderInput {
  customerName: string;
  phone: string;
  email?: string | null;
  address?: string | null;
  notes?: string | null;
  currency?: string | null;
  tenantId?: string | null;
  deliveryMethod?: string | null;
  items: CreateMerchOrderItemInput[];
}

export function generateOrderNumber(): string {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `MEC-${date}-${generateRandomString(6).toUpperCase()}`;
}

export const createMerchOrder = async (
  _parent: unknown,
  args: { input: CreateMerchOrderInput },
  context: GraphQLContext
) => {
  const { input } = args;

  const deliveryMethod = (input.deliveryMethod || 'DELIVERY').toUpperCase();
  if (!VALID_DELIVERY_METHODS.includes(deliveryMethod)) {
    throw new ValidationError(`Invalid delivery method: ${input.deliveryMethod}`);
  }

  if (!input.customerName?.trim()) throw new ValidationError('Customer name is required');
  if (!input.phone?.trim()) throw new ValidationError('Phone is required');
  // A delivery address is only required when the order is being shipped; office
  // pickup orders do not need one.
  if (deliveryMethod === 'DELIVERY' && !input.address?.trim()) {
    throw new ValidationError('Delivery address is required');
  }
  if (!input.items?.length) throw new ValidationError('Cart is empty');
  if (input.items.length > MAX_CART_LINES) throw new ValidationError('Too many items in the cart');

  await assertSubmissionAllowed('merch-order', getClientIp(context), {
    limit: ORDER_LIMIT_PER_WINDOW,
    windowSec: ORDER_WINDOW_SEC,
  });

  // The tenant comes from the ordered products (a guest storefront does not know the real
  // tenant id), never from the client. All products must share one tenant and, when the request
  // names a tenant, belong to it. Currency likewise comes from the products.
  const requestTenantId = context.tenant?.id;
  let tenantId: string | undefined;
  let currency: string | undefined;

  try {
    const order = await (context.prisma as any).$transaction(async (tx: any) => {
      let subtotal = 0;
      let discountTotal = 0;
      const itemsData: any[] = [];

      for (const item of input.items) {
        if (
          !Number.isInteger(item.quantity) ||
          item.quantity < 1 ||
          item.quantity > MAX_ITEM_QUANTITY
        ) {
          throw new ValidationError(
            `Item quantity must be a whole number between 1 and ${MAX_ITEM_QUANTITY}`
          );
        }
        const product = await tx.merchProduct.findUnique({
          where: { id: item.productId },
          include: { discounts: { where: { deletedAt: null, isActive: true } } },
        });
        if (!product || product.deletedAt) throw new NotFoundError('Merchandise product');
        if (product.status !== 'ACTIVE') {
          throw new ValidationError(`Product is not available: ${item.productId}`);
        }
        if (requestTenantId && product.tenantId !== requestTenantId) {
          throw new NotFoundError('Merchandise product');
        }
        if (tenantId && product.tenantId !== tenantId) {
          throw new ValidationError('All items in an order must belong to the same tenant');
        }
        tenantId = product.tenantId;
        const productCurrency = product.currency || 'MNT';
        if (currency && currency !== productCurrency) {
          throw new ValidationError('All items in an order must use the same currency');
        }
        currency = productCurrency;
        if (
          product.trackInventory &&
          !product.allowBackorder &&
          product.inventory < item.quantity
        ) {
          throw new ValidationError(`Insufficient stock for product: ${item.productId}`);
        }

        // A variant carries its own price; it must be a live variant of this product.
        let variant: { id: string; price: number; title?: unknown } | null = null;
        if (item.variantId) {
          variant = await tx.merchVariant.findFirst({
            // A removed (soft-deleted) variant can no longer be ordered.
            where: { id: item.variantId, productId: product.id, deletedAt: null },
          });
          if (!variant) throw new NotFoundError('Product variant');
        }

        const basePrice = variant ? variant.price : product.price;
        const discount = resolveActiveDiscount(
          basePrice,
          (product as any).discounts || [],
          new Date()
        );
        const unitPrice = discount ? discount.discountedPrice : basePrice;
        subtotal += unitPrice * item.quantity;
        discountTotal += (basePrice - unitPrice) * item.quantity;
        itemsData.push({
          productId: product.id,
          name: getLocalizedContent(product.name, 'en') || '',
          image: product.featuredImage ?? null,
          variantId: item.variantId ?? null,
          variantName:
            item.variantName ?? (variant ? getLocalizedContent(variant.title, 'en') : null) ?? null,
          unitPrice,
          originalUnitPrice: basePrice,
          quantity: item.quantity,
        });

        // Inventory is NOT decremented here. In the QPay pay-first flow the
        // order is created as AWAITING_PAYMENT; stock is only reduced once the
        // payment is confirmed (see confirmPayment). This keeps abandoned /
        // unpaid orders from holding inventory.
      }

      const total = subtotal;

      if (!tenantId) throw new ValidationError('Tenant could not be determined for this order');

      return tx.merchOrder.create({
        data: {
          orderNumber: generateOrderNumber(),
          userId: context.user?.id ?? null,
          customerName: input.customerName.trim(),
          phone: input.phone.trim(),
          email: input.email ?? null,
          address: input.address?.trim() || (deliveryMethod === 'PICKUP' ? 'Office pickup' : ''),
          notes: input.notes ?? null,
          status: 'AWAITING_PAYMENT',
          paymentMethod: 'QPAY',
          deliveryMethod,
          subtotal,
          discountTotal,
          total,
          currency: currency ?? 'MNT',
          tenantId,
          items: { create: itemsData },
        },
        include: { items: true },
      });
    });

    notifyTeamOfNewOrder(order);
    return order;
  } catch (error) {
    logger.error('createMerchOrder failed', error as Error);
    throw error;
  }
};

export const updateMerchOrderStatus = withPermission('merch:update')(
  authenticated(
    async (_parent: unknown, args: { id: string; status: string }, context: GraphQLContext) => {
      if (!VALID_ORDER_STATUSES.includes(args.status)) {
        throw new ValidationError(`Invalid status: ${args.status}`);
      }
      const existing = await context.prisma.merchOrder.findFirst({
        where: { id: args.id, ...tenantScope(context) },
        select: { id: true },
      });
      if (!existing) throw new NotFoundError('Order');
      return context.prisma.merchOrder.update({
        where: { id: args.id },
        data: { status: args.status as any },
        include: { items: true },
      });
    }
  )
);

export const orderMutations = {
  createMerchOrder,
  updateMerchOrderStatus,
};
