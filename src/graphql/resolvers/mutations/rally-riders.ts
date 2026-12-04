import { assertPermission } from '@/utils/permissions';
import { NotFoundError, ValidationError } from '@/utils/errors';
import { createLogger } from '@/utils/logger';

/**
 * A rally's rider list, managed from the rally page (2026-12-04): returning riders who already
 * have a profile join a rally without filling in the application form.
 */

const logger = createLogger('RALLY_RIDERS');
const DEFAULT_ROLE = 'Rider';
const MAX_ROLE = 60;
const MAX_RIDERS_PER_CALL = 200;

function isSuperAdmin(context: any): boolean {
  return Boolean(context.user?.roles?.includes('super_admin'));
}

/** The rally, scoped to the request's organisation unless the caller is a super admin. */
async function findRally(context: any, rallyId: string) {
  const rally = await context.prisma.rally.findFirst({
    where: { id: rallyId, deletedAt: null, ...(isSuperAdmin(context) ? {} : { tenantId: context.tenant?.id }) },
  });
  if (!rally) throw new NotFoundError('Rally');
  return rally;
}

function rallyYear(startDate: Date | string | null): number | null {
  if (!startDate) return null;
  const year = new Date(startDate).getUTCFullYear();
  return Number.isNaN(year) ? null : year;
}

function cleanRole(role: string | null | undefined): string {
  const trimmed = role?.trim() || DEFAULT_ROLE;
  if (trimmed.length > MAX_ROLE) throw new ValidationError(`The role must be ${MAX_ROLE} characters or fewer.`);
  return trimmed;
}

export const rallyRiderMutations = {
  addRidersToRally: async (
    _: unknown,
    { rallyId, participantIds, role }: { rallyId: string; participantIds: string[]; role?: string | null },
    context: any
  ) => {
    assertPermission(context, 'rally:update');
    const ids = [...new Set(participantIds ?? [])];
    if (ids.length === 0) throw new ValidationError('Choose at least one rider.');
    if (ids.length > MAX_RIDERS_PER_CALL) throw new ValidationError(`Add at most ${MAX_RIDERS_PER_CALL} riders at a time.`);
    const linkRole = cleanRole(role);
    const rally = await findRally(context, rallyId);

    const riders = await context.prisma.participant.findMany({
      where: { id: { in: ids }, tenantId: rally.tenantId, deletedAt: null },
      select: { id: true },
    });
    if (riders.length !== ids.length) throw new ValidationError('Some of these riders were not found.');

    const year = rallyYear(rally.startDate);
    await context.prisma.participantRally.createMany({
      data: ids.map((participantId) => ({ participantId, rallyId: rally.id, year, role: linkRole })),
      skipDuplicates: true,
    });
    logger.info('Riders added to rally', { rallyId: rally.id, count: ids.length, userId: context.user?.id });
    return rally;
  },

  removeRiderFromRally: async (
    _: unknown,
    { rallyId, participantId }: { rallyId: string; participantId: string },
    context: any
  ) => {
    assertPermission(context, 'rally:update');
    const rally = await findRally(context, rallyId);
    await context.prisma.participantRally.deleteMany({ where: { rallyId: rally.id, participantId } });
    logger.info('Rider removed from rally', { rallyId: rally.id, participantId, userId: context.user?.id });
    return rally;
  },
};
