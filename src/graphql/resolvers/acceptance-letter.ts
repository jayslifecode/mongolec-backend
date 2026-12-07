import { DEFAULT_ACCEPTANCE_TEMPLATE, validateLetterTemplate } from '@/libs/acceptance/letter-template';
import { letterValues, renderLetter } from '@/libs/acceptance/letter-render';
import { loadLetterTemplate, resetLetterTemplate, saveLetterTemplate, type StoredLetterTemplate } from '@/libs/acceptance/letter-store';
import { sendAcceptanceInvite } from '@/libs/acceptance/invite-email';
import { assertCanManageApplications } from '@/utils/application-access';
import { NotFoundError, ValidationError } from '@/utils/errors';
import { createLogger } from '@/utils/logger';

/**
 * Admin side of the editable acceptance letter (2026-12-04): read, preview, save and reset the
 * tenant's template, and email an approved rider their link again.
 */

const logger = createLogger('ACCEPTANCE_LETTER');
const PREVIEW_FIRST_NAME = 'Alex';

function requireTenantId(context: any): string {
  const tenantId = context.tenant?.id;
  if (!tenantId) throw new ValidationError('Choose an organisation first.');
  return tenantId;
}

function asResult(stored: StoredLetterTemplate) {
  return { ...stored, defaults: DEFAULT_ACCEPTANCE_TEMPLATE };
}

function validOrThrow(value: unknown) {
  const { template, errors } = validateLetterTemplate(value);
  if (!template) throw new ValidationError(errors.join(' '));
  return template;
}

export const acceptanceLetterQueries = {
  getAcceptanceLetterTemplate: async (_: unknown, _args: unknown, context: any) => {
    assertCanManageApplications(context);
    return asResult(await loadLetterTemplate(context.prisma, requireTenantId(context)));
  },

  /** The letter as a rider of this rally would see it; `template` previews an unsaved draft. */
  previewAcceptanceLetter: async (_: unknown, { rallyId, template }: { rallyId: string; template?: unknown }, context: any) => {
    assertCanManageApplications(context);
    const tenantId = requireTenantId(context);
    const rally = await context.prisma.rally.findFirst({ where: { id: rallyId, tenantId, deletedAt: null } });
    if (!rally) throw new NotFoundError('Rally');
    const source =
      template === undefined || template === null ? (await loadLetterTemplate(context.prisma, tenantId)).template : validOrThrow(template);
    return renderLetter(source, letterValues(rally, PREVIEW_FIRST_NAME));
  },
};

export const acceptanceLetterMutations = {
  updateAcceptanceLetterTemplate: async (_: unknown, { template }: { template: unknown }, context: any) => {
    assertCanManageApplications(context);
    const tenantId = requireTenantId(context);
    const saved = await saveLetterTemplate(context.prisma, tenantId, validOrThrow(template));
    logger.info('Acceptance letter saved', { tenantId, userId: context.user?.id });
    return asResult(saved);
  },

  resetAcceptanceLetterTemplate: async (_: unknown, _args: unknown, context: any) => {
    assertCanManageApplications(context);
    const tenantId = requireTenantId(context);
    logger.info('Acceptance letter reset to the default', { tenantId, userId: context.user?.id });
    return asResult(await resetLetterTemplate(context.prisma, tenantId));
  },

  resendAcceptanceInvite: async (_: unknown, { applicationId }: { applicationId: string }, context: any) => {
    assertCanManageApplications(context);
    const tenantId = requireTenantId(context);
    const application = await context.prisma.rallyApplication.findFirst({
      where: { id: applicationId, tenantId, deletedAt: null },
      include: { rally: true, acceptance: { select: { id: true } } },
    });
    if (!application) throw new NotFoundError('Application');
    if (application.status !== 'APPROVED') throw new ValidationError('Only approved applications can be sent the acceptance letter.');
    if (application.acceptance) throw new ValidationError('This rider has already sent in their acceptance letter.');
    if (!application.acceptanceToken) throw new ValidationError('This application has no acceptance link yet. Approve it again first.');

    const result = await sendAcceptanceInvite(context.prisma, application, application.rally);
    if (!result?.sent) throw new ValidationError('The email could not be sent. Copy the link and send it yourself.');
    logger.info('Acceptance invite resent', { applicationId, userId: context.user?.id });
    return true;
  },
};
