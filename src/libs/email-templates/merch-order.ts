import { adminUrl, escapeHtml, renderButton, renderDetailsTable, renderEmailLayout } from './shared';
import type { EmailTemplate } from './application';

export interface MerchOrderEmailItem {
  name: string;
  variantName?: string | null;
  quantity: number;
  unitPrice: number;
}

export interface MerchOrderEmailData {
  id: string;
  orderNumber: string;
  customerName: string;
  phone: string;
  email?: string | null;
  address: string;
  deliveryMethod: string;
  notes?: string | null;
  status: string;
  subtotal: number;
  discountTotal: number;
  total: number;
  currency: string;
  createdAt: Date;
  items: MerchOrderEmailItem[];
}

const ORDER_TIME_ZONE = 'Asia/Ulaanbaatar';

/** "₮130,000" for tugrik, "49.50 USD" for anything else. */
export function formatMoney(amount: number, currency: string): string {
  if (currency.toUpperCase() === 'MNT') {
    return `₮${Math.round(amount).toLocaleString('en-US')}`;
  }
  return `${amount.toFixed(2)} ${currency.toUpperCase()}`;
}

/** "30 Nov 2026, 12:05" in Ulaanbaatar time. */
function formatOrderTime(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: ORDER_TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const part = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  return `${part('day')} ${part('month')} ${part('year')}, ${part('hour')}:${part('minute')}`;
}

function paymentLabel(status: string): string {
  if (status === 'PAID') return 'Paid';
  if (status === 'AWAITING_PAYMENT') return 'Awaiting payment';
  return status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, ' ');
}

function deliveryLabel(order: MerchOrderEmailData): string {
  return order.deliveryMethod === 'PICKUP' ? 'Office pickup' : `Delivery to ${order.address}`;
}

function renderItemsTable(order: MerchOrderEmailData): string {
  const cell = 'padding:8px 0;border-bottom:1px solid #ebe3d6;vertical-align:top;';
  const rows = order.items
    .map(item => {
      const variant = item.variantName ? `<br/><span style="color:#6b5d52;">${escapeHtml(item.variantName)}</span>` : '';
      return (
        `<tr><td style="${cell}">${escapeHtml(item.name)}${variant}</td>` +
        `<td style="${cell}text-align:center;">× ${item.quantity}</td>` +
        `<td style="${cell}text-align:right;">${formatMoney(item.unitPrice * item.quantity, order.currency)}</td></tr>`
      );
    })
    .join('');
  const discount =
    order.discountTotal > 0
      ? `<tr><td colspan="2" style="padding:6px 0;color:#6b5d52;">Discount</td><td style="padding:6px 0;text-align:right;color:#6b5d52;">−${formatMoney(order.discountTotal, order.currency)}</td></tr>`
      : '';
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;font-size:14px;margin:16px 0;">${rows}${discount}` +
    `<tr><td colspan="2" style="padding:10px 0;font-weight:bold;">Total</td><td style="padding:10px 0;text-align:right;font-weight:bold;">${formatMoney(order.total, order.currency)}</td></tr></table>`
  );
}

function renderOrderBody(order: MerchOrderEmailData, heading: string): string {
  return `
    <h1 style="font-size:20px;margin:0 0 16px;">${escapeHtml(heading)}</h1>
    ${renderDetailsTable([
      ['Order', order.orderNumber],
      ['Placed', formatOrderTime(order.createdAt)],
      ['Payment', paymentLabel(order.status)],
      ['Customer', order.customerName],
      ['Phone', order.phone],
      ['Email', order.email ?? ''],
      ['Delivery', deliveryLabel(order)],
      ['Notes', order.notes ?? ''],
    ])}
    ${renderItemsTable(order)}
    ${renderButton('Open orders in admin', adminUrl('/merch/orders'))}
  `;
}

/** To the team when an order is placed (it starts out awaiting payment). */
export function adminMerchOrderEmail(order: MerchOrderEmailData): EmailTemplate {
  const total = formatMoney(order.total, order.currency);
  return {
    subject: `New merch order ${order.orderNumber} · ${total} · ${paymentLabel(order.status).toLowerCase()}`,
    html: renderEmailLayout({
      brand: 'mec',
      preheading: `${order.customerName} ordered ${order.items.length} item(s) for ${total}`,
      bodyHtml: renderOrderBody(order, 'New merch order'),
    }),
  };
}

/** To the team when an order's payment is confirmed. */
export function adminMerchOrderPaidEmail(order: MerchOrderEmailData): EmailTemplate {
  const total = formatMoney(order.total, order.currency);
  return {
    subject: `Payment received: merch order ${order.orderNumber} · ${total}`,
    html: renderEmailLayout({
      brand: 'mec',
      preheading: `${order.customerName} paid ${total}`,
      bodyHtml: renderOrderBody(order, 'Payment received'),
    }),
  };
}
