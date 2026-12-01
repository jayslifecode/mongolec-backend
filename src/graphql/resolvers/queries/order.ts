import { GraphQLContext } from '@/types';
import { authenticated, withPermission } from '@/graphql/decorators/auth';
import { clampLimit, safeOrderBy, safeDirection, maxLimitFor } from '@/utils/pagination';
import { tenantScope } from '@/utils/tenant-scope';

export const getMerchOrders = withPermission('merch:read')(
  authenticated(
    async (
      _parent: unknown,
      args: { status?: string; tenantId?: string; limit?: number; offset?: number },
      context: GraphQLContext
    ) => {
      const where: { status?: string; tenantId?: string } = {
        ...(args.status ? { status: args.status } : {}),
        ...tenantScope(context, args.tenantId),
      };

      return context.prisma.merchOrder.findMany({
        where: where as any,
        include: { items: true },
        orderBy: { createdAt: 'desc' },
        take: clampLimit(args.limit, 50, maxLimitFor(context)),
        skip: args.offset ?? 0,
      });
    }
  )
);

export const getMerchOrderById = withPermission('merch:read')(
  authenticated(async (_parent: unknown, args: { id: string }, context: GraphQLContext) => {
    return context.prisma.merchOrder.findFirst({
      where: { id: args.id, ...tenantScope(context) },
      include: { items: true },
    });
  })
);

export const orderQueries = {
  getMerchOrders,
  getMerchOrderById,
};
