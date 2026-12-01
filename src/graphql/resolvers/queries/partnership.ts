import { Prisma } from '@prisma/client';
import { clampLimit, safeOrderBy, safeDirection, maxLimitFor, DEFAULT_PAGE_LIMIT } from '@/utils/pagination';

const PARTNERSHIP_SORT_FIELDS = ['createdAt', 'updatedAt', 'country', 'status'] as const;

export const partnershipQueries = {
  // Get all partnerships with filters
  getParkPartnerships: async (_: any, args: any, context: any) => {
    const { country, status, page = 1 } = args;
    const limit = clampLimit(args.limit, DEFAULT_PAGE_LIMIT, maxLimitFor(context));
    const orderBy = safeOrderBy(args.orderBy, PARTNERSHIP_SORT_FIELDS, 'createdAt');
    const orderDirection = safeDirection(args.orderDirection);

    if (!context.tenant?.id) return [];

    try {
      const where: Prisma.ParkPartnershipWhereInput = {
        tenantId: context.tenant?.id,
        deletedAt: null,
        ...(country && { country }),
        ...(status && { status }),
      };

      const partnerships = await context.prisma.parkPartnership.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { [orderBy]: orderDirection },
        include: {
          tenant: {
            select: {
              id: true,
              name: true,
              slug: true,
            },
          },
        },
      });

      return partnerships;
    } catch (error) {
      console.error('Error fetching park partnerships:', error);
      throw new Error('Failed to fetch park partnerships');
    }
  },

  // Get single partnership by ID
  getParkPartnership: async (_: any, args: any, context: any) => {
    const { id } = args;
    if (!context.tenant?.id) throw new Error('Park partnership not found');

    try {
      const partnership = await context.prisma.parkPartnership.findFirst({
        where: { id, tenantId: context.tenant?.id, deletedAt: null },
        include: {
          tenant: true,
        },
      });

      if (!partnership) {
        throw new Error('Park partnership not found');
      }

      return partnership;
    } catch (error) {
      if (error instanceof Error && error.message === 'Park partnership not found') throw error;
      console.error('Error fetching park partnership:', error);
      throw new Error('Failed to fetch park partnership');
    }
  },

  // Get partnership statistics
  getPartnershipStats: async (_: any, args: any, context: any) => {
    // ParkPartnership has no rallyId column; the `rallyId` arg is accepted but ignored.
    if (!context.tenant?.id) {
      return {
        totalPartnerships: 0,
        activePartnerships: 0,
        prospectivePartnerships: 0,
        confirmedPartnerships: 0,
        uniqueCountryCount: 0,
      };
    }

    try {
      const where: Prisma.ParkPartnershipWhereInput = {
        tenantId: context.tenant.id,
        deletedAt: null,
      };

      const [
        totalPartnerships,
        activePartnerships,
        prospectivePartnerships,
        confirmedPartnerships,
        uniqueCountries,
      ] = await Promise.all([
        context.prisma.parkPartnership.count({ where }),
        context.prisma.parkPartnership.count({ where: { ...where, status: 'ACTIVE' } }),
        context.prisma.parkPartnership.count({ where: { ...where, status: 'PROPOSED' } }),
        context.prisma.parkPartnership.count({ where: { ...where, status: 'COMPLETED' } }),
        context.prisma.parkPartnership.groupBy({
          by: ['country'],
          where,
        }).then(groups => groups.length),
      ]);

      return {
        totalPartnerships,
        activePartnerships,
        prospectivePartnerships,
        confirmedPartnerships,
        uniqueCountryCount: uniqueCountries,
      };
    } catch (error) {
      console.error('Error fetching partnership stats:', error);
      throw new Error('Failed to fetch partnership stats');
    }
  },
};
