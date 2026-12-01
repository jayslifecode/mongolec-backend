import { assertPermission } from '@/utils/permissions';
import { withJsonNulls } from '@/utils/prisma-json';

// ParkPartnership has a `status` column (PROPOSED/ACTIVE/INACTIVE/COMPLETED, default ACTIVE)
// and no relation to rallies (`rallies` is a JSON list). Earlier code wrote a non-existent
// `partnershipStatus` and asked for an `include: { rally }`, so every save failed.

const NOT_FOUND = 'Park partnership not found';

async function findInTenant(context: any, id: string) {
  const existing = await context.prisma.parkPartnership.findFirst({
    where: { id, tenantId: context.tenant?.id, deletedAt: null },
  });
  if (!existing) throw new Error(NOT_FOUND);
  return existing;
}

function rethrowOr(error: unknown, fallback: string): never {
  if (error instanceof Error && error.message === NOT_FOUND) throw error;
  console.error(`${fallback}:`, error);
  throw new Error(fallback);
}

export const partnershipMutations = {
  // Create park partnership (admin only)
  createParkPartnership: async (_: any, args: any, context: any) => {
    assertPermission(context, 'partnership:create');
    const tenantId = context.tenant?.id;
    if (!tenantId) throw new Error('Tenant not found');

    try {
      return await context.prisma.parkPartnership.create({
        data: { ...withJsonNulls('ParkPartnership', args.data), tenantId },
      });
    } catch (error) {
      rethrowOr(error, 'Failed to create park partnership');
    }
  },

  // Update park partnership (admin only)
  updateParkPartnership: async (_: any, args: any, context: any) => {
    const { id, data } = args;
    assertPermission(context, 'partnership:update');

    try {
      await findInTenant(context, id);
      return await context.prisma.parkPartnership.update({
        where: { id },
        data: withJsonNulls('ParkPartnership', data),
      });
    } catch (error) {
      rethrowOr(error, 'Failed to update park partnership');
    }
  },

  // Update partnership status (admin only)
  changePartnershipStatus: async (_: any, args: any, context: any) => {
    const { id, status } = args;
    assertPermission(context, 'partnership:manage');

    try {
      await findInTenant(context, id);
      return await context.prisma.parkPartnership.update({
        where: { id },
        data: { status },
      });
    } catch (error) {
      rethrowOr(error, 'Failed to update partnership status');
    }
  },

  // Delete park partnership (soft delete, admin only)
  deleteParkPartnership: async (_: any, args: any, context: any) => {
    const { id } = args;
    assertPermission(context, 'partnership:delete');

    try {
      await findInTenant(context, id);
      await context.prisma.parkPartnership.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      return { success: true, message: 'Park partnership deleted successfully' };
    } catch (error) {
      rethrowOr(error, 'Failed to delete park partnership');
    }
  },
};
