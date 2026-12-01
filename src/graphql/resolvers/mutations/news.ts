import { ContentStatus, NewsPriority } from '@prisma/client';
import { AppError, GraphQLContext } from '@/types';
import { createLogger } from '@/utils/logger';
import { slugify } from '@/utils';
import { assertPermission } from '@/utils/permissions';
import { withJsonNulls } from '@/utils/prisma-json';
import { featuredImageIdFor } from '@/libs/news-featured-image';
import { NotFoundError, ValidationError } from '@/utils/errors';

const logger = createLogger('NEWS_MUTATIONS');

/**
 * News Mutation Resolvers
 *
 * - Writing news needs the news:* permission (falls back to content:*, like stories), not
 *   merely being signed in.
 * - Articles and categories are found inside the request organisation (a super admin may
 *   reach any), so one organisation cannot edit or delete another's news by id.
 * - `status`/`priority` arrive as strings (the admin sent "draft"/"normal"); they are
 *   upper-cased and checked against the database enums instead of failing inside Prisma.
 * - Failures are thrown with their reason; deletes used to return `false`, which the admin
 *   showed as "deleted".
 */

const STATUSES = Object.values(ContentStatus) as string[];
const PRIORITIES = Object.values(NewsPriority) as string[];

/** The organisation being worked on. Never undefined: Prisma would drop the filter. */
function requireTenantId(context: GraphQLContext): string {
  const tenantId = context.tenant?.id || context.user?.tenantId;
  if (!tenantId) throw new ValidationError('Could not tell which organisation this news is for');
  return tenantId;
}

function isSuperAdmin(context: GraphQLContext): boolean {
  return context.user?.roles?.includes('super_admin') ?? false;
}

/** Where-clause for a record the caller may touch. */
function scoped(context: GraphQLContext, id: string) {
  return isSuperAdmin(context) ? { id } : { id, tenantId: requireTenantId(context) };
}

function normalizeEnum(value: unknown, allowed: string[], field: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  const upper = String(value).trim().toUpperCase();
  if (!allowed.includes(upper)) {
    throw new ValidationError(`Invalid ${field} "${value}". Use one of: ${allowed.join(', ')}`);
  }
  return upper;
}

function normalizeArticleInput(input: Record<string, unknown>): Record<string, unknown> {
  const status = normalizeEnum(input.status, STATUSES, 'status');
  const priority = normalizeEnum(input.priority, PRIORITIES, 'priority');
  return withJsonNulls('NewsArticle', {
    ...input,
    ...(status !== undefined && { status }),
    ...(priority !== undefined && { priority }),
  });
}

function slugFrom(value: unknown, fallback: string): string {
  if (typeof value === 'string') return slugify(value);
  const en = (value as { en?: string } | null)?.en;
  return slugify(en || fallback);
}

/** Known errors keep their message; anything else is logged and replaced. */
function fail(error: unknown, message: string): never {
  if (error instanceof AppError) throw error;
  logger.error(message, error as Error);
  throw new Error(message);
}

export const newsMutations = {
  createNewsArticle: async (_parent: any, args: any, context: GraphQLContext) => {
    assertPermission(context, 'news:create');
    try {
      const { featuredImage, ...input } = normalizeArticleInput(args.input);
      const tenantId = requireTenantId(context);
      const slug = (input.slug as string) || slugFrom(input.title, 'article');
      const publishedAt =
        input.status === 'PUBLISHED' && !input.publishedAt ? new Date() : input.publishedAt;
      const featuredImageId = await featuredImageIdFor(context, featuredImage as string, tenantId);

      const article = await context.prisma.newsArticle.create({
        data: {
          ...input,
          slug,
          publishedAt,
          tenantId,
          featuredImageId,
          createdById: context.user!.id,
        } as any,
        include: { category: true },
      });
      logger.info(`Created news article: ${article.id}`);
      return article;
    } catch (error) {
      fail(error, 'Failed to create news article');
    }
  },

  updateNewsArticle: async (_parent: any, args: any, context: GraphQLContext) => {
    assertPermission(context, 'news:update');
    try {
      const { id } = args;
      const existing = await context.prisma.newsArticle.findFirst({ where: scoped(context, id) });
      if (!existing) throw new NotFoundError('News article');

      const { featuredImage, ...input } = normalizeArticleInput(args.input);
      const updateData: Record<string, unknown> = { ...input, updatedById: context.user!.id };
      if (featuredImage !== undefined) {
        updateData.featuredImageId = await featuredImageIdFor(
          context,
          featuredImage as string | null,
          existing.tenantId
        );
      }
      if (input.title && !input.slug) updateData.slug = slugFrom(input.title, 'article');
      if (input.status === 'PUBLISHED' && existing.status !== 'PUBLISHED' && !input.publishedAt) {
        updateData.publishedAt = new Date();
      }

      const article = await context.prisma.newsArticle.update({
        where: { id },
        data: updateData as any,
        include: { category: true },
      });
      logger.info(`Updated news article: ${article.id}`);
      return article;
    } catch (error) {
      fail(error, 'Failed to update news article');
    }
  },

  deleteNewsArticle: async (_parent: any, args: any, context: GraphQLContext) => {
    assertPermission(context, 'news:delete');
    try {
      const { id } = args;
      const article = await context.prisma.newsArticle.findFirst({ where: scoped(context, id) });
      if (!article) throw new NotFoundError('News article');

      await context.prisma.newsArticle.delete({ where: { id } });
      logger.info(`Deleted news article: ${id}`);
      return true;
    } catch (error) {
      fail(error, 'Failed to delete news article');
    }
  },

  createNewsCategory: async (_parent: any, args: any, context: GraphQLContext) => {
    assertPermission(context, 'news:create');
    try {
      const input = withJsonNulls('NewsCategory', args.input);
      const slug = (input.slug as string) || slugFrom(input.name, 'category');
      const category = await context.prisma.newsCategory.create({
        data: { ...input, slug, tenantId: requireTenantId(context) } as any,
      });
      logger.info(`Created news category: ${category.id}`);
      return category;
    } catch (error) {
      fail(error, 'Failed to create news category');
    }
  },

  updateNewsCategory: async (_parent: any, args: any, context: GraphQLContext) => {
    assertPermission(context, 'news:update');
    try {
      const { id } = args;
      const existing = await context.prisma.newsCategory.findFirst({ where: scoped(context, id) });
      if (!existing) throw new NotFoundError('News category');

      const category = await context.prisma.newsCategory.update({
        where: { id },
        data: withJsonNulls('NewsCategory', args.input) as any,
      });
      logger.info(`Updated news category: ${category.id}`);
      return category;
    } catch (error) {
      fail(error, 'Failed to update news category');
    }
  },

  deleteNewsCategory: async (_parent: any, args: any, context: GraphQLContext) => {
    assertPermission(context, 'news:delete');
    try {
      const { id } = args;
      const existing = await context.prisma.newsCategory.findFirst({ where: scoped(context, id) });
      if (!existing) throw new NotFoundError('News category');

      const articlesCount = await context.prisma.newsArticle.count({ where: { categoryId: id } });
      if (articlesCount > 0) {
        throw new ValidationError(
          `Cannot delete category with existing articles (${articlesCount}). Move or delete them first.`
        );
      }

      await context.prisma.newsCategory.delete({ where: { id } });
      logger.info(`Deleted news category: ${id}`);
      return true;
    } catch (error) {
      fail(error, 'Failed to delete news category');
    }
  },
};
