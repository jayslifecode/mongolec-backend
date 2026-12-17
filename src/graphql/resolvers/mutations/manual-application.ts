import { approveApplicationRecord, assertRallyHasRoom } from '@/libs/acceptance/approve';
import { sendAcceptanceInvite } from '@/libs/acceptance/invite-email';
import {
  manualApplicationData,
  parseManualApplication,
} from '@/libs/applications/manual-application';
import { assertCanManageApplications } from '@/utils/application-access';
import { ConflictError, NotFoundError, ValidationError } from '@/utils/errors';
import { createLogger } from '@/utils/logger';
import { userDisplayName } from '@/utils/user-display-name';

/**
 * Admin adds an application by hand (feedback 2026-12-17: former riders join without the form).
 * No "we received your application" email and no team alert: the rider never applied. With
 * `approve`, the rider is approved at once and emailed the acceptance letter link, like Approve.
 */

const logger = createLogger('MANUAL_APPLICATION');
const UNIQUE_VIOLATION = 'P2002';

const rallyName = (rally: { title: unknown; slug: string }): string =>
  (rally.title as { en?: string } | undefined)?.en || rally.slug;

async function assertNoApplicationYet(
  prisma: any,
  where: { rallyId: string; email: string; tenantId: string },
  rally: { title: unknown; slug: string }
): Promise<void> {
  // Deleted applications count too: the database allows one per email and rally.
  const existing = await prisma.rallyApplication.findFirst({ where, select: { id: true, deletedAt: true } });
  if (!existing) return;
  if (existing.deletedAt) {
    throw new ConflictError(
      `${where.email} had an application for ${rallyName(rally)} that was deleted, so it cannot be added again.`
    );
  }
  throw new ConflictError(`${where.email} already has an application for ${rallyName(rally)}.`);
}

export const manualApplicationMutations = {
  addApplicationManually: async (_: unknown, args: { data: Record<string, unknown> }, context: any) => {
    assertCanManageApplications(context);
    const tenantId: string | undefined = context.tenant?.id;
    if (!tenantId) throw new ValidationError('Choose an organisation first.');

    const { fields, errors } = parseManualApplication(args.data ?? {});
    if (!fields) throw new ValidationError(errors.join(' '));
    const shouldApprove = args.data?.approve === true;

    const rally = await context.prisma.rally.findFirst({
      where: { id: fields.rallyId, tenantId, deletedAt: null },
    });
    if (!rally) throw new NotFoundError('Rally');

    await assertNoApplicationYet(
      context.prisma,
      { rallyId: rally.id, email: fields.email, tenantId },
      rally
    );
    if (shouldApprove) await assertRallyHasRoom(context.prisma, rally);

    let created;
    try {
      created = await context.prisma.rallyApplication.create({
        data: manualApplicationData(fields, tenantId, userDisplayName(context.user)),
      });
    } catch (error: unknown) {
      if ((error as { code?: string })?.code === UNIQUE_VIOLATION) {
        throw new ConflictError(`${fields.email} already has an application for ${rallyName(rally)}.`);
      }
      throw error;
    }
    logger.info('Application added by hand', { applicationId: created.id, addedBy: context.user.id });

    if (!shouldApprove) return { application: created, acceptanceEmailSent: false };

    const application = await approveApplicationRecord(context.prisma, created, context.user.id);
    const sent = await sendAcceptanceInvite(context.prisma, application, rally).catch(
      (error: unknown) => {
        logger.error('Acceptance invite failed', error instanceof Error ? error : undefined);
        return null;
      }
    );
    return { application, acceptanceEmailSent: sent?.sent === true };
  },
};
