import { getAdminNotifyEmail, sendEmail } from '@/libs/email';
import type { EmailTemplate } from '@/libs/email-templates/application';
import { createLogger } from '@/utils/logger';

const logger = createLogger('TEAM_ALERT');
const NOT_CONFIGURED = 'RESEND_API_KEY not set';

/**
 * Sends a team alert to the saved addresses. If they are refused (one mistyped address makes
 * Resend refuse the whole email), it goes to the default team address instead, so an alert with
 * an applicant's details is never lost to a typo.
 */
export async function sendTeamAlert(
  recipients: string[],
  template: EmailTemplate,
  replyTo?: string
): Promise<void> {
  const reply = replyTo ? { replyTo } : {};
  const result = await sendEmail({ to: recipients, ...template, ...reply });
  if (result.sent || result.reason === NOT_CONFIGURED) return;

  const fallback = getAdminNotifyEmail();
  logger.error('Team alert refused for the saved addresses', undefined, {
    reason: result.reason,
    recipients,
  });
  if (recipients.length === 1 && recipients[0] === fallback) return;

  const retry = await sendEmail({ to: [fallback], ...template, ...reply });
  if (!retry.sent)
    logger.error('Team alert not sent to the default address either', undefined, {
      reason: retry.reason,
    });
}
