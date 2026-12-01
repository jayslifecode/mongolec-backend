import { GraphQLContext } from '@/types';
import { createLogger } from '@/utils/logger';
import { clampLimit, safeOrderBy, safeDirection, maxLimitFor } from '@/utils/pagination';

const logger = createLogger('CONTENT_QUERIES');

/**
 * Content Query Resolvers
 * Handles content queries for the CMS
 */
export const contentQueries = {
  /**
   * Get all content with basic filtering
   */
  getContent: async (_: any, args: any, context: GraphQLContext) => {
    try {
      const { status = 'PUBLISHED', offset = 0 } = args;
      const limit = clampLimit(args.limit, 10, maxLimitFor(context));

      // Visitors only see published content of the tenant they named.
      if (!context.user && !context.tenant?.id) return [];
      const contents = await context.prisma.content.findMany({
        where: {
          deletedAt: null,
          status: context.user ? status : 'PUBLISHED',
          ...(context.user ? {} : { tenantId: context.tenant?.id }),
        },
        include: {
          tenant: true
        },
        take: limit,
        skip: offset,
        orderBy: { createdAt: 'desc' }
      });

      return contents;
    } catch (error) {
      logger.error('Error fetching content', error as Error);
      throw new Error('Failed to fetch content');
    }
  },

  /**
   * Get content by ID
   */
  getContentById: async (_: any, { id }: { id: string }, context: GraphQLContext) => {
    try {
      const content = await context.prisma.content.findFirst({
        where: {
          id,
          ...(context.user ? {} : { status: 'PUBLISHED', tenantId: context.tenant?.id ?? '' }),
        },
        include: {
          tenant: true
        }
      });

      if (!content || content.deletedAt) {
        throw new Error('Content not found');
      }

      return content;
    } catch (error) {
      logger.error('Error fetching content by ID', error as Error);
      throw new Error('Failed to fetch content');
    }
  }
};
