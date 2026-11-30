import type { GraphQLContext } from '@/types';
import { createLogger } from '@/utils/logger';
import { runEmailCampaign } from './sender';

const logger = createLogger('EMAIL_CAMPAIGN_CLAIM');

type Prisma = GraphQLContext['prisma'];

/** A SENDING campaign with no progress for this long was orphaned (e.g. by a restart). */
export const STALE_SENDING_MS = 10 * 60 * 1000;

export interface ClaimableCampaign {
  id: string;
  status: string;
  lastProgressAt: Date;
}

export interface ClaimOptions {
  now?: Date;
  /** Startup resume: any SENDING campaign belongs to the process that just died. */
  ignoreFreshness?: boolean;
}

/**
 * Atomically takes ownership of a campaign so exactly one runner starts. The update only
 * matches while nobody else has changed the row, so of two concurrent callers one gets count 0.
 */
export async function claimForSending(
  prisma: Prisma,
  campaign: ClaimableCampaign,
  { now = new Date(), ignoreFreshness = false }: ClaimOptions = {}
): Promise<boolean> {
  const data = { status: 'SENDING' as const, lastProgressAt: now, completedAt: null, errorMessage: null };

  if (campaign.status !== 'SENDING') {
    const result = await prisma.emailCampaign.updateMany({
      where: { id: campaign.id, status: { not: 'SENDING' } },
      data,
    });
    return result.count === 1;
  }

  const isStale = now.getTime() - campaign.lastProgressAt.getTime() > STALE_SENDING_MS;
  if (!isStale && !ignoreFreshness) return false;

  const result = await prisma.emailCampaign.updateMany({
    where: { id: campaign.id, status: 'SENDING', lastProgressAt: campaign.lastProgressAt },
    data,
  });
  return result.count === 1;
}

type Runner = (prisma: Prisma, campaignId: string) => Promise<void>;

/**
 * On startup, continues every campaign left in SENDING by the previous process. Only rows still
 * PENDING are sent. Never throws; returns how many campaigns were resumed.
 */
export async function resumeInterruptedCampaigns(
  prisma: Prisma,
  run: Runner = runEmailCampaign
): Promise<number> {
  let resumed = 0;
  try {
    const interrupted = await prisma.emailCampaign.findMany({
      where: { status: 'SENDING' },
      select: { id: true, status: true, lastProgressAt: true },
    });
    for (const campaign of interrupted) {
      if (!(await claimForSending(prisma, campaign, { ignoreFreshness: true }))) continue;
      logger.info('Resuming interrupted email campaign', { campaignId: campaign.id });
      resumed += 1;
      await run(prisma, campaign.id);
    }
  } catch (error: unknown) {
    logger.error('Could not resume interrupted email campaigns', error instanceof Error ? error : undefined);
  }
  return resumed;
}
