import type { GraphQLContext } from '@/types';
import { brandForTenant, getAdminNotifyEmail, senderFor } from '@/libs/email';
import {
  getTemplate,
  sendBatch,
  type BatchEmailItem,
  type ResendTemplateDetail,
} from '@/libs/resend-templates';
import { createLogger } from '@/utils/logger';
import { createHash } from 'crypto';
import { isValidEmail, sanitizeRecipientName } from './limits';
import { unsubscribeUrl } from './unsubscribe-token';

const logger = createLogger('EMAIL_CAMPAIGN_SENDER');

type Prisma = GraphQLContext['prisma'];

export const BATCH_SIZE = 100;
/** Resend allows 10 requests a second; we stay at 5. */
export const BATCH_DELAY_MS = 200;
const HTTP_UNPROCESSABLE = 422;
const GENERIC_ROW_ERROR = 'Email service error';
const GENERIC_REJECTED_ERROR = 'Rejected by the email service';
const STOPPED_MESSAGE =
  'Sending stopped: the email sending limit or rate limit was reached. Unsent emails can be retried later.';
const SAFE_MESSAGES = new Set(['The email template no longer exists in Resend.', 'Could not load templates from Resend.']);
const UNEXPECTED_MESSAGE = 'Sending stopped because of an unexpected error. Unsent emails can be retried.';
const TEMPLATE_GONE_MESSAGE = 'The email template no longer exists in Resend.';

interface PendingRow {
  id: string;
  email: string;
  firstName: string | null;
  tenantId: string;
}

export interface RunOptions {
  delayMs?: number;
}

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise(resolve => setTimeout(resolve, ms)) : Promise.resolve();
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
  return chunks;
}

function buildItem(
  row: PendingRow,
  subject: string,
  template: ResendTemplateDetail,
  from: string
): BatchEmailItem {
  const url = unsubscribeUrl(row.tenantId, row.email);
  const available: Record<string, string> = {
    RECIPIENT_NAME: sanitizeRecipientName(row.firstName),
    UNSUBSCRIBE_LINK: url,
  };
  const variables = Object.fromEntries(
    Object.entries(available).filter(([key]) => template.variables.includes(key))
  );
  return {
    from,
    to: [row.email],
    subject,
    reply_to: getAdminNotifyEmail(),
    template: { id: template.id, variables },
    headers: {
      'List-Unsubscribe': `<${url}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}

/** Idempotent per batch: the same rows in the same campaign always give the same key. */
function idempotencyKey(campaignId: string, rows: PendingRow[]): string {
  const digest = createHash('sha256').update(rows.map(row => row.id).join(',')).digest('hex');
  return `${campaignId}:${digest.slice(0, 32)}`;
}

/** Marks malformed addresses SKIPPED so one bad address can never fail a whole batch. */
async function skipInvalid(prisma: Prisma, rows: PendingRow[]): Promise<PendingRow[]> {
  const invalid = rows.filter(row => !isValidEmail(row.email));
  if (invalid.length > 0) {
    await prisma.emailCampaignRecipient.updateMany({
      where: { id: { in: invalid.map(row => row.id) } },
      data: { status: 'SKIPPED', error: 'Invalid address' },
    });
  }
  return rows.filter(row => isValidEmail(row.email));
}

/** Marks rows whose person unsubscribed since the campaign was created as SKIPPED. */
async function skipOptedOut(prisma: Prisma, rows: PendingRow[]): Promise<PendingRow[]> {
  const optOuts = await prisma.emailOptOut.findMany({
    where: { email: { in: rows.map(row => row.email) } },
    select: { tenantId: true, email: true },
  });
  const optedOut = new Set(optOuts.map(entry => `${entry.tenantId}:${entry.email}`));
  const skipped = rows.filter(row => optedOut.has(`${row.tenantId}:${row.email}`));
  if (skipped.length > 0) {
    await prisma.emailCampaignRecipient.updateMany({
      where: { id: { in: skipped.map(row => row.id) } },
      data: { status: 'SKIPPED', error: 'Unsubscribed' },
    });
  }
  return rows.filter(row => !skipped.includes(row));
}

async function markBatch(
  prisma: Prisma,
  batch: PendingRow[],
  result: Awaited<ReturnType<typeof sendBatch>>
): Promise<void> {
  if (result.ok === false) {
    const error = result.status === HTTP_UNPROCESSABLE ? GENERIC_REJECTED_ERROR : GENERIC_ROW_ERROR;
    await prisma.emailCampaignRecipient.updateMany({
      where: { id: { in: batch.map(row => row.id) } },
      data: { status: 'FAILED', error },
    });
    return;
  }
  const now = new Date();
  await Promise.all(
    batch.map((row, index) => {
      const resendId = result.ids[index];
      return prisma.emailCampaignRecipient.update({
        where: { id: row.id },
        data: resendId
          ? { status: 'SENT', resendId, sentAt: now, error: null }
          : { status: 'FAILED', error: GENERIC_ROW_ERROR },
      });
    })
  );
}

/**
 * Sends one batch. A 422 means some address or value was rejected and Resend refuses the whole
 * call, so that batch is resent one email at a time: only the bad ones end up FAILED.
 * Returns true when the run must stop (quota / rate limit).
 */
async function sendWithFallback(
  prisma: Prisma,
  campaignId: string,
  batch: PendingRow[],
  items: BatchEmailItem[],
  delayMs: number
): Promise<boolean> {
  const result = await sendBatch(items, idempotencyKey(campaignId, batch));
  if (result.ok === false && result.stop) return true;

  if (result.ok === false && result.status === HTTP_UNPROCESSABLE && batch.length > 1) {
    for (let index = 0; index < batch.length; index += 1) {
      const single = await sendBatch([items[index]], `${campaignId}:${batch[index].id}`);
      if (single.ok === false && single.stop) return true;
      await markBatch(prisma, [batch[index]], single);
      await sleep(delayMs);
    }
    return false;
  }

  await markBatch(prisma, batch, result);
  return false;
}

async function finalize(prisma: Prisma, campaignId: string, errorMessage: string | null): Promise<void> {
  const grouped = await prisma.emailCampaignRecipient.groupBy({
    by: ['status'],
    where: { campaignId },
    _count: { _all: true },
  });
  const count = (status: string): number =>
    grouped.find(entry => entry.status === status)?._count._all ?? 0;

  const sent = count('SENT');
  const failed = count('FAILED');
  const unsent = count('PENDING') + failed;
  const status = unsent === 0 ? 'SENT' : sent > 0 ? 'PARTIAL' : 'FAILED';

  await prisma.emailCampaign.update({
    where: { id: campaignId },
    data: {
      status,
      sentCount: sent,
      failedCount: failed,
      skippedCount: count('SKIPPED'),
      completedAt: new Date(),
      errorMessage,
    },
  });
}

/**
 * Sends every PENDING row of a campaign in batches of up to 100. A quota / rate-limit response
 * stops the run and leaves the rest PENDING; the final status is SENT, PARTIAL or FAILED.
 * Never throws.
 */
export async function runEmailCampaign(
  prisma: Prisma,
  campaignId: string,
  { delayMs = BATCH_DELAY_MS }: RunOptions = {}
): Promise<void> {
  let errorMessage: string | null = null;
  try {
    const campaign = await prisma.emailCampaign.findUnique({ where: { id: campaignId } });
    if (!campaign) return;

    const template = await getTemplate(campaign.templateId);
    if (!template) throw new Error(TEMPLATE_GONE_MESSAGE);

    const pending: PendingRow[] = await prisma.emailCampaignRecipient.findMany({
      where: { campaignId, status: 'PENDING' },
      orderBy: { id: 'asc' },
      select: { id: true, email: true, firstName: true, tenantId: true },
    });
    const valid = pending.length > 0 ? await skipInvalid(prisma, pending) : [];
    const sendable = valid.length > 0 ? await skipOptedOut(prisma, valid) : [];

    const tenants = await prisma.tenant.findMany({
      where: { id: { in: Array.from(new Set(sendable.map(row => row.tenantId))) } },
      select: { id: true, slug: true },
    });
    const slugs = new Map(tenants.map(tenant => [tenant.id, tenant.slug]));

    const batches = chunk(sendable, BATCH_SIZE);
    for (let index = 0; index < batches.length; index += 1) {
      const batch = batches[index];
      const items = batch.map(row =>
        buildItem(row, campaign.subject, template, senderFor(brandForTenant({ slug: slugs.get(row.tenantId) })))
      );
      const shouldStop = await sendWithFallback(prisma, campaignId, batch, items, delayMs);
      if (shouldStop) {
        // Nothing in this batch went out: leave it (and the rest) PENDING for a retry.
        errorMessage = STOPPED_MESSAGE;
        break;
      }
      await prisma.emailCampaign.updateMany({ where: { id: campaignId }, data: { lastProgressAt: new Date() } });
      if (index < batches.length - 1) await sleep(delayMs);
    }
  } catch (error: unknown) {
    logger.error('Email campaign run failed', error instanceof Error ? error : undefined, { campaignId });
    errorMessage = error instanceof Error && SAFE_MESSAGES.has(error.message) ? error.message : UNEXPECTED_MESSAGE;
  }

  try {
    await finalize(prisma, campaignId, errorMessage);
  } catch (error: unknown) {
    logger.error('Could not finalize email campaign', error instanceof Error ? error : undefined, { campaignId });
  }
}

/** Starts a run after the GraphQL response has gone out. */
export function startEmailCampaignInBackground(prisma: Prisma, campaignId: string): void {
  setImmediate(() => {
    runEmailCampaign(prisma, campaignId).catch((error: unknown) =>
      logger.error('Background campaign run crashed', error instanceof Error ? error : undefined, { campaignId })
    );
  });
}
