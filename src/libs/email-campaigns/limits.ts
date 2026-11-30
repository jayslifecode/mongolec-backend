import type { GraphQLContext } from '@/types';
import { escapeHtml } from '@/libs/email-templates/shared';
import { ValidationError } from '@/utils/errors';

type Prisma = GraphQLContext['prisma'];

const MAX_EMAIL_LENGTH = 254;
const MAX_NAME_LENGTH = 50;
const MAX_SUBJECT_LENGTH = 200;
const DEFAULT_DAILY_LIMIT = 300;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(email: string): boolean {
  return email.length > 0 && email.length <= MAX_EMAIL_LENGTH && EMAIL_PATTERN.test(email);
}

/** A first name that is safe inside a template ({{{ }}} inserts raw HTML): "there" when empty. */
export function sanitizeRecipientName(name: string | null | undefined): string {
  const cleaned = (name ?? '').replace(CONTROL_CHARACTERS, '').trim().slice(0, MAX_NAME_LENGTH).trim();
  return cleaned ? escapeHtml(cleaned) : 'there';
}

/** Single-line subject of at most 200 characters. */
export function sanitizeSubject(subject: string): string {
  return subject.replace(/[\r\n]+/g, ' ').trim().slice(0, MAX_SUBJECT_LENGTH);
}

export interface RateLimiter {
  /** True when the call is allowed (and counted); false when the key is over its limit. */
  consume(key: string): boolean;
  /** Forgets every key (tests). */
  reset(): void;
}

/** In-memory sliding window per key. Per process: enough to stop abuse by one signed-in user. */
export function createRateLimiter(options: {
  max: number;
  windowMs: number;
  now?: () => number;
}): RateLimiter {
  const { max, windowMs, now = Date.now } = options;
  const hits = new Map<string, number[]>();
  return {
    consume(key: string): boolean {
      const current = now();
      const recent = (hits.get(key) ?? []).filter(time => current - time < windowMs);
      if (recent.length >= max) {
        hits.set(key, recent);
        return false;
      }
      hits.set(key, [...recent, current]);
      return true;
    },
    reset(): void {
      hits.clear();
    },
  };
}

export function dailyLimitPerTenant(): number {
  const configured = Number(process.env.EMAIL_CAMPAIGN_DAILY_LIMIT_PER_TENANT);
  return Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_DAILY_LIMIT;
}

export interface TenantSendCount {
  tenantId: string;
  tenantName: string | null;
  count: number;
}

/** Rejects when sending `count` more emails would take a tenant past its UTC-day cap. */
export async function assertDailyAllowance(
  prisma: Prisma,
  planned: TenantSendCount[],
  now: Date = new Date()
): Promise<void> {
  const limit = dailyLimitPerTenant();
  const startOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  for (const entry of planned) {
    const used = await prisma.emailCampaignRecipient.count({
      where: {
        tenantId: entry.tenantId,
        status: { not: 'SKIPPED' },
        campaign: { createdAt: { gte: startOfDay } },
      },
    });
    const remaining = Math.max(limit - used, 0);
    if (entry.count > remaining) {
      throw new ValidationError(
        `Daily email limit reached for ${entry.tenantName ?? 'this organisation'}: you can send ${remaining} more today (limit ${limit} a day).`
      );
    }
  }
}
