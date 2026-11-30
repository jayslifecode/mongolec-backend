import { assertPermission } from '@/utils/permissions';
import type { GraphQLContext } from '@/types';
import { getTemplate, listPublishedTemplates } from '@/libs/resend-templates';
import { resolveAudience } from '@/libs/email-campaigns/audience';
import { isSuperAdmin, resolveTenantScope } from '@/libs/email-campaigns/scope';
import type { EmailAudienceFilter } from '@/libs/email-campaigns/types';

const PERMISSION = 'newsletter:manage';
const UNSUBSCRIBE_VARIABLE = 'UNSUBSCRIBE_LINK';
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

/** Campaigns an admin may see: their own organisation's; a super admin sees every one. */
export function campaignVisibility(context: GraphQLContext): { tenantId?: string } {
  return isSuperAdmin(context) ? {} : { tenantId: context.user?.tenantId };
}

export const emailCampaignQueries = {
  emailTemplates: async (_: unknown, __: unknown, context: GraphQLContext) => {
    assertPermission(context, PERMISSION);
    return listPublishedTemplates();
  },

  emailTemplate: async (_: unknown, { id }: { id: string }, context: GraphQLContext) => {
    assertPermission(context, PERMISSION);
    const template = await getTemplate(id);
    if (!template) return null;
    return { ...template, hasUnsubscribeLink: template.html.includes(UNSUBSCRIBE_VARIABLE) };
  },

  emailRecipients: async (
    _: unknown,
    { filter }: { filter: EmailAudienceFilter },
    context: GraphQLContext
  ) => {
    assertPermission(context, PERMISSION);
    const scope = resolveTenantScope(context, filter);
    return resolveAudience(context.prisma, scope, filter);
  },

  emailCampaigns: async (
    _: unknown,
    { page, limit }: { page?: number | null; limit?: number | null },
    context: GraphQLContext
  ) => {
    assertPermission(context, PERMISSION);
    const safePage = Math.max(page || 1, 1);
    const safeLimit = Math.min(Math.max(limit || DEFAULT_LIMIT, 1), MAX_LIMIT);
    const where = campaignVisibility(context);

    const [campaigns, total] = await Promise.all([
      context.prisma.emailCampaign.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (safePage - 1) * safeLimit,
        take: safeLimit,
        include: { sentBy: true },
      }),
      context.prisma.emailCampaign.count({ where }),
    ]);
    const totalPages = Math.max(Math.ceil(total / safeLimit), 1);
    return {
      campaigns,
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages,
        currentPage: safePage,
        perPage: safeLimit,
        hasNextPage: safePage < totalPages,
        hasPreviousPage: safePage > 1,
      },
    };
  },

  emailCampaign: async (_: unknown, { id }: { id: string }, context: GraphQLContext) => {
    assertPermission(context, PERMISSION);
    return context.prisma.emailCampaign.findFirst({
      where: { id, ...campaignVisibility(context) },
      include: { sentBy: true },
    });
  },
};
