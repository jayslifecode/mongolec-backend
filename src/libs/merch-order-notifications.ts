import { getAdminNotifyEmail, sendEmail } from '@/libs/email';
import {
  adminMerchOrderEmail,
  adminMerchOrderPaidEmail,
  type MerchOrderEmailData,
} from '@/libs/email-templates/merch-order';
import type { EmailTemplate } from '@/libs/email-templates/application';
import { createLogger } from '@/utils/logger';

const logger = createLogger('MERCH_ORDER_NOTIFY');

/**
 * Fire-and-forget: an email problem must never fail the order or the payment, so building
 * the template is guarded too (an unexpected order shape would otherwise throw here).
 */
function sendToTeam(
  buildTemplate: (order: MerchOrderEmailData) => EmailTemplate,
  order: MerchOrderEmailData,
  what: string
): void {
  let template: EmailTemplate;
  try {
    template = buildTemplate(order);
  } catch (error: unknown) {
    logger.error(`Could not build the ${what} email for ${order.orderNumber}`, error instanceof Error ? error : undefined);
    return;
  }
  void sendEmail({
    to: getAdminNotifyEmail(),
    brand: 'mec',
    ...template,
    ...(order.email && { replyTo: order.email }),
  }).catch((error: unknown) =>
    logger.error(`Failed to send ${what} email for ${order.orderNumber}`, error instanceof Error ? error : undefined)
  );
}

/** Tells the team a new merch order was placed (it starts out awaiting payment). */
export function notifyTeamOfNewOrder(order: MerchOrderEmailData): void {
  sendToTeam(adminMerchOrderEmail, order, 'new-order');
}

/** Tells the team an order's payment was confirmed; loads the order with its items first. */
export async function notifyTeamOfPaidOrder(prisma: any, orderId: string): Promise<void> {
  try {
    const order = await prisma.merchOrder.findUnique({ where: { id: orderId }, include: { items: true } });
    if (order) sendToTeam(adminMerchOrderPaidEmail, order, 'paid-order');
  } catch (error: unknown) {
    logger.error(`Failed to load order ${orderId} for the paid email`, error instanceof Error ? error : undefined);
  }
}
