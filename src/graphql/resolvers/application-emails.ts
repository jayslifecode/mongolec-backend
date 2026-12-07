import { getAdminNotifyEmail, sendEmail } from '@/libs/email';
import {
  DEFAULT_APPLICATION_EMAIL_SETTINGS,
  MAX_RECIPIENTS,
  parseRecipientList,
  validateApplicationEmailSettings,
  type ApplicationEmailSettings,
} from '@/libs/application-emails/email-settings';
import {
  renderAcceptanceInviteEmail,
  renderApplicationReceivedEmail,
} from '@/libs/application-emails/email-render';
import {
  loadApplicationEmailSettings,
  resetApplicationEmailSettings,
  saveApplicationEmailSettings,
  type StoredEmailSettings,
} from '@/libs/application-emails/settings-store';
import { applicationForTeamEmail } from '@/libs/email-templates/application';
import { assertCanManageApplications } from '@/utils/application-access';
import { NotFoundError, ValidationError } from '@/utils/errors';
import { createLogger } from '@/utils/logger';

/**
 * Admin side of the application emails (2026-12-07): who gets the team alerts, the wording of the
 * applicant emails (read, preview, save, reset), and emailing one application to colleagues.
 */

const logger = createLogger('APPLICATION_EMAILS');
const MAX_NOTE_LENGTH = 2000;
const SAMPLE = {
  firstName: 'Alex',
  lastName: 'Rider',
  rallyTitle: 'Mongolia 2027',
  acceptanceUrl: 'https://rallyforrangers.org/acceptance/example-link',
};

type ApplicationEmailKind = 'APPLICATION_RECEIVED' | 'ACCEPTANCE_INVITE';

function requireTenantId(context: any): string {
  const tenantId = context.tenant?.id;
  if (!tenantId) throw new ValidationError('Choose an organisation first.');
  return tenantId;
}

function asResult(stored: StoredEmailSettings) {
  return {
    ...stored,
    defaults: DEFAULT_APPLICATION_EMAIL_SETTINGS,
    fallbackRecipient: getAdminNotifyEmail(),
  };
}

function validOrThrow(value: unknown): ApplicationEmailSettings {
  const { settings, errors } = validateApplicationEmailSettings(value);
  if (!settings) throw new ValidationError(errors.join(' '));
  return settings;
}

function displayName(user: {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
}): string {
  return (
    [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.email || 'A team admin'
  );
}

export const applicationEmailQueries = {
  getApplicationEmailSettings: async (_: unknown, _args: unknown, context: any) => {
    assertCanManageApplications(context);
    return asResult(await loadApplicationEmailSettings(context.prisma, requireTenantId(context)));
  },

  /** One of the applicant emails for a sample rider; `settings` previews an unsaved draft. */
  previewApplicationEmail: async (
    _: unknown,
    { kind, settings }: { kind: ApplicationEmailKind; settings?: unknown },
    context: any
  ) => {
    assertCanManageApplications(context);
    const tenantId = requireTenantId(context);
    const source =
      settings === undefined || settings === null
        ? (await loadApplicationEmailSettings(context.prisma, tenantId)).settings
        : validOrThrow(settings);
    return kind === 'ACCEPTANCE_INVITE'
      ? renderAcceptanceInviteEmail(source.acceptanceInvite, SAMPLE)
      : renderApplicationReceivedEmail(source.applicationReceived, SAMPLE);
  },
};

export const applicationEmailMutations = {
  updateApplicationEmailSettings: async (
    _: unknown,
    { settings }: { settings: unknown },
    context: any
  ) => {
    assertCanManageApplications(context);
    const tenantId = requireTenantId(context);
    const saved = await saveApplicationEmailSettings(
      context.prisma,
      tenantId,
      validOrThrow(settings)
    );
    logger.info('Application email settings saved', { tenantId, userId: context.user?.id });
    return asResult(saved);
  },

  resetApplicationEmailSettings: async (_: unknown, _args: unknown, context: any) => {
    assertCanManageApplications(context);
    const tenantId = requireTenantId(context);
    logger.info('Application email settings reset to the defaults', {
      tenantId,
      userId: context.user?.id,
    });
    return asResult(await resetApplicationEmailSettings(context.prisma, tenantId));
  },

  /** Emails the full application to colleagues; replies go to the admin who sent it. */
  sendApplicationToTeam: async (
    _: unknown,
    { applicationId, to, note }: { applicationId: string; to: string[]; note?: string | null },
    context: any
  ) => {
    assertCanManageApplications(context);
    const tenantId = requireTenantId(context);
    const { recipients, errors } = parseRecipientList(to, { min: 1, max: MAX_RECIPIENTS });
    if (errors.length > 0) throw new ValidationError(errors.join(' '));
    if ((note ?? '').length > MAX_NOTE_LENGTH)
      throw new ValidationError(`The note must be ${MAX_NOTE_LENGTH} characters or fewer.`);

    const application = await context.prisma.rallyApplication.findFirst({
      where: { id: applicationId, tenantId, deletedAt: null },
      include: { rally: { select: { id: true, slug: true, title: true } } },
    });
    if (!application) throw new NotFoundError('Application');

    const rallyTitle =
      (application.rally?.title as { en?: string } | undefined)?.en ||
      application.rally?.slug ||
      'the rally';
    const template = applicationForTeamEmail(
      { ...application, rallyTitle },
      { sentBy: displayName(context.user), note }
    );
    const result = await sendEmail({
      to: recipients,
      ...template,
      ...(context.user?.email && { replyTo: context.user.email }),
    });
    if (!result.sent) throw new ValidationError('The email could not be sent. Please try again.');

    logger.info('Application sent to the team', {
      applicationId,
      recipients: recipients.length,
      userId: context.user?.id,
    });
    return { sentTo: recipients };
  },
};
