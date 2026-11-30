import type { GraphQLContext } from '@/types';
import { brandForTenant, getAdminNotifyEmail, senderFor } from '@/libs/email';
import {
  getTemplate,
  sendBatch,
  type BatchEmailItem,
  type ResendTemplateDetail,
} from '@/libs/resend-templates';
import { createLogger } from '@/utils/logger';
import { unsubscribeUrl } from './unsubscribe-token';

const logger = createLogger('EMAIL_CAMPAIGN_SENDER');

type Prisma = GraphQLContext['prisma'];

export const BATCH_SIZE = 100;
/** Resend allows 10 requests a second; we stay at 5. */
export const BATCH_DELAY_MS = 200;
const ERROR_TEXT_LIMIT = 500;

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

function describeError(error: unknown): string {
  const text = error instanceof Error ? error.message : 'Unknown error';
  return text.slice(0, ERROR_TEXT_LIMIT);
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
    RECIPIENT_NAME: row.firstName || 'there',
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
    await prisma.emailCampaignRecipient.updateMany({
      where: { id: { in: batch.map(row => row.id) } },
      data: { status: 'FAILED', error: result.error.slice(0, ERROR_TEXT_LIMIT) },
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
          : { status: 'FAILED', error: 'Resend returned no id for this email' },
      });
    })
  );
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
    if (!template) throw new Error('The email template no longer exists in Resend.');

    const pending: PendingRow[] = await prisma.emailCampaignRecipient.findMany({
      where: { campaignId, status: 'PENDING' },
      orderBy: { id: 'asc' },
      select: { id: true, email: true, firstName: true, tenantId: true },
    });
    const sendable = pending.length > 0 ? await skipOptedOut(prisma, pending) : [];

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
      const result = await sendBatch(items);
      if (result.ok === false && result.stop) {
        // Nothing in this batch went out: leave it (and the rest) PENDING for a retry.
        errorMessage = `Sending stopped: ${result.error}. Unsent emails can be retried later.`;
        break;
      }
      await markBatch(prisma, batch, result);
      if (index < batches.length - 1) await sleep(delayMs);
    }
  } catch (error: unknown) {
    logger.error('Email campaign run failed', error instanceof Error ? error : undefined, { campaignId });
    errorMessage = describeError(error);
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
