import { sendEmail, type SendEmailResult } from '@/libs/email';
import { acceptanceInviteEmail } from '@/libs/email-templates/acceptance';
import { createLogger } from '@/utils/logger';
import { acceptanceUrl } from './token';
import { getRfrSiteUrl } from './site';

const logger = createLogger('ACCEPTANCE_INVITE');

/** Emails an approved rider their private acceptance-letter link (no-op until email is configured). */
export async function sendAcceptanceInvite(
  application: { firstName: string; email: string; acceptanceToken: string | null },
  rally: { title: unknown; slug: string }
): Promise<SendEmailResult | null> {
  if (!application.acceptanceToken) return null;
  const rallyTitle = (rally.title as { en?: string } | undefined)?.en || rally.slug;
  const template = acceptanceInviteEmail({
    firstName: application.firstName,
    rallyTitle,
    acceptanceUrl: acceptanceUrl(getRfrSiteUrl(), application.acceptanceToken),
  });
  const result = await sendEmail({ to: application.email, ...template });
  if (!result.sent) logger.info('Acceptance invite not sent', { reason: result.reason });
  return result;
}
