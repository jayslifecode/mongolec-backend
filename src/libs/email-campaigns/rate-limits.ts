import { AppError, ErrorType } from '@/types';
import { createRateLimiter } from './limits';

const HOUR_MS = 60 * 60 * 1000;
const CAMPAIGN_ACTIONS_PER_HOUR = 10;
const CONTACT_REPLIES_PER_HOUR = 30;
const HTTP_TOO_MANY_REQUESTS = 429;

const campaignLimiter = createRateLimiter({ max: CAMPAIGN_ACTIONS_PER_HOUR, windowMs: HOUR_MS });
const replyLimiter = createRateLimiter({ max: CONTACT_REPLIES_PER_HOUR, windowMs: HOUR_MS });

function tooMany(what: string): AppError {
  return new AppError(`Too many ${what}. Please wait a while before trying again.`, ErrorType.RATE_LIMIT_ERROR, HTTP_TOO_MANY_REQUESTS);
}

/** Sending and retrying campaigns share one allowance of 10 an hour per user. */
export function assertCampaignActionAllowed(userId: string): void {
  if (!campaignLimiter.consume(userId)) throw tooMany('email sends');
}

export function assertContactReplyAllowed(userId: string): void {
  if (!replyLimiter.consume(userId)) throw tooMany('replies');
}

export function resetRateLimiters(): void {
  campaignLimiter.reset();
  replyLimiter.reset();
}
