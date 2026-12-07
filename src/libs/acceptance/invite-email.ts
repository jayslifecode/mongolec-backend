import { sendEmail, type SendEmailResult } from '@/libs/email';
import { renderAcceptanceInviteEmail } from '@/libs/application-emails/email-render';
import { emailSettingsForSending } from '@/libs/application-emails/settings-store';
import type { SettingsClient } from '@/libs/settings/tenant-setting';
import { createLogger } from '@/utils/logger';
import { acceptanceUrl } from './token';
import { getRfrSiteUrl } from './site';

const logger = createLogger('ACCEPTANCE_INVITE');

/** Emails an approved rider their private acceptance-letter link, in the organisation's wording. */
export async function sendAcceptanceInvite(
  prisma: SettingsClient,
  application: {
    firstName: string;
    email: string;
    acceptanceToken: string | null;
    tenantId?: string | null;
  },
  rally: { title: unknown; slug: string }
): Promise<SendEmailResult | null> {
  if (!application.acceptanceToken) return null;
  const rallyTitle = (rally.title as { en?: string } | undefined)?.en || rally.slug;
  const settings = await emailSettingsForSending(prisma, application.tenantId);
  const template = renderAcceptanceInviteEmail(settings.acceptanceInvite, {
    firstName: application.firstName,
    rallyTitle,
    acceptanceUrl: acceptanceUrl(getRfrSiteUrl(), application.acceptanceToken),
  });
  const result = await sendEmail({ to: application.email, ...template });
  if (!result.sent) logger.info('Acceptance invite not sent', { reason: result.reason });
  return result;
}
