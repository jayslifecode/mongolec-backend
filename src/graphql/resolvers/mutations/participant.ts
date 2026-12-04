import { checkPermission } from '@/auth';
import { AppError, ErrorType, type GraphQLContext } from '@/types';
import { PARTICIPANT_RALLY_INCLUDE } from '../queries/participant';

export interface CreateParticipantInput {
  firstName: string;
  lastName: string;
  photo?: string;
  country: string;
  bio?: string;
  displayOrder?: number;
  isActive?: boolean;
  slug?: string;
  honoraryTitle?: string;
  rallyIds?: string[];
}

export interface UpdateParticipantInput {
  firstName?: string;
  lastName?: string;
  photo?: string;
  country?: string;
  bio?: string;
  displayOrder?: number;
  isActive?: boolean;
  slug?: string;
  honoraryTitle?: string;
  rallyIds?: string[];
}

function kebab(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Generates a unique slug within the tenant: base kebab, then `-2`, `-3`, ... on collision. */
async function uniqueSlug(
  context: GraphQLContext,
  tenantId: string,
  base: string,
  excludeId?: string
): Promise<string> {
  const root = kebab(base) || 'rider';
  let candidate = root;
  let suffix = 2;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const existing = await context.prisma.participant.findFirst({
      where: {
        tenantId,
        slug: candidate,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    if (!existing) return candidate;
    candidate = `${root}-${suffix}`;
    suffix += 1;
  }
}

interface OwnedRally {
  id: string;
  startDate: Date | null;
}

/** Throws unless every rallyId belongs to this tenant; returns those rallies. */
async function assertRallyIdsBelongToTenant(
  context: GraphQLContext,
  tenantId: string,
  rallyIds: string[]
): Promise<OwnedRally[]> {
  if (rallyIds.length === 0) return [];
  const owned: OwnedRally[] = await context.prisma.rally.findMany({
    where: { id: { in: rallyIds }, tenantId, deletedAt: null },
    select: { id: true, startDate: true },
  });
  const ownedIds = new Set(owned.map(r => r.id));
  const foreign = rallyIds.filter(id => !ownedIds.has(id));
  if (foreign.length > 0) {
    throw new AppError(
      `rallyIds do not belong to this tenant: ${foreign.join(', ')}`,
      ErrorType.VALIDATION_ERROR,
      400
    );
  }
  return owned;
}

function startYear(startDate: Date | null): number | null {
  if (!startDate) return null;
  const year = new Date(startDate).getUTCFullYear();
  return Number.isNaN(year) ? null : year;
}

/**
 * Sets a participant's rally links to exactly `rallies` in one transaction. Only added and
 * removed links change, so a kept link keeps its role and year (they used to be wiped on every
 * rider save).
 */
async function syncRallyLinks(context: GraphQLContext, participantId: string, rallies: OwnedRally[]): Promise<void> {
  const current: { rallyId: string }[] = await context.prisma.participantRally.findMany({
    where: { participantId },
    select: { rallyId: true },
  });
  const wanted = new Set(rallies.map(r => r.id));
  const linked = new Set(current.map(link => link.rallyId));
  const removed = [...linked].filter(rallyId => !wanted.has(rallyId));
  const added = rallies.filter(rally => !linked.has(rally.id));
  if (removed.length === 0 && added.length === 0) return;

  await context.prisma.$transaction([
    ...(removed.length > 0
      ? [context.prisma.participantRally.deleteMany({ where: { participantId, rallyId: { in: removed } } })]
      : []),
    ...added.map(rally =>
      context.prisma.participantRally.create({
        data: { participantId, rallyId: rally.id, year: startYear(rally.startDate) },
      })
    ),
  ]);
}

export const participantMutations = {
  createParticipant: async (
    _: unknown,
    { input }: { input: CreateParticipantInput },
    context: GraphQLContext
  ) => {
    checkPermission(context, 'content:create');
    const tenantId = context.tenant?.id ?? context.user?.tenantId;
    if (!tenantId) throw new AppError('Tenant not found', ErrorType.TENANT_ERROR, 400);
    // Every rider is shown by their featured photo (round 4), so a new rider must have one.
    if (!input.photo?.trim()) {
      throw new AppError(
        'A featured photo is required to create a rider.',
        ErrorType.VALIDATION_ERROR,
        400
      );
    }

    const rallyIds = input.rallyIds ?? [];
    await assertRallyIdsBelongToTenant(context, tenantId, rallyIds);

    const count = await context.prisma.participant.count({ where: { tenantId } });
    const slug = await uniqueSlug(
      context,
      tenantId,
      input.slug || `${input.firstName} ${input.lastName}`
    );

    const participant = await context.prisma.participant.create({
      data: {
        tenantId,
        firstName: input.firstName,
        lastName: input.lastName,
        slug,
        honoraryTitle: input.honoraryTitle,
        photo: input.photo,
        country: input.country,
        bio: input.bio,
        displayOrder: input.displayOrder ?? count,
        isActive: input.isActive ?? true,
        // Created in the same write, so a rider never exists without the links it was given.
        ...(rallyIds.length > 0 && { rallies: { create: rallyIds.map(rallyId => ({ rallyId })) } }),
      },
    });

    return context.prisma.participant.findUnique({
      where: { id: participant.id },
      include: PARTICIPANT_RALLY_INCLUDE,
    });
  },

  updateParticipant: async (
    _: unknown,
    { id, input }: { id: string; input: UpdateParticipantInput },
    context: GraphQLContext
  ) => {
    checkPermission(context, 'content:update');
    const tenantId = context.tenant?.id ?? context.user?.tenantId;
    const existing = await context.prisma.participant.findFirst({
      where: { id, tenantId, deletedAt: null },
    });
    if (!existing) throw new AppError('Participant not found', ErrorType.NOT_FOUND, 404);

    const linkedRallies =
      input.rallyIds !== undefined
        ? await assertRallyIdsBelongToTenant(context, tenantId as string, input.rallyIds)
        : null;

    const slug =
      input.slug !== undefined
        ? await uniqueSlug(context, tenantId as string, input.slug, id)
        : undefined;

    await context.prisma.participant.update({
      where: { id },
      data: {
        ...(input.firstName !== undefined && { firstName: input.firstName }),
        ...(input.lastName !== undefined && { lastName: input.lastName }),
        ...(input.photo !== undefined && { photo: input.photo }),
        ...(input.country !== undefined && { country: input.country }),
        ...(input.bio !== undefined && { bio: input.bio }),
        ...(input.displayOrder !== undefined && { displayOrder: input.displayOrder }),
        ...(input.isActive !== undefined && { isActive: input.isActive }),
        ...(input.honoraryTitle !== undefined && { honoraryTitle: input.honoraryTitle }),
        ...(slug !== undefined && { slug }),
      },
    });

    if (linkedRallies) {
      await syncRallyLinks(context, id, linkedRallies);
    }

    return context.prisma.participant.findUnique({
      where: { id },
      include: PARTICIPANT_RALLY_INCLUDE,
    });
  },

  deleteParticipant: async (_: unknown, { id }: { id: string }, context: GraphQLContext) => {
    checkPermission(context, 'content:delete');
    const tenantId = context.tenant?.id ?? context.user?.tenantId;
    const existing = await context.prisma.participant.findFirst({
      where: { id, tenantId, deletedAt: null },
    });
    if (!existing) throw new AppError('Participant not found', ErrorType.NOT_FOUND, 404);

    await context.prisma.participant.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    return true;
  },
};
