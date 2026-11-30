import type { GraphQLContext } from '@/types';

export interface CampaignParent {
  id: string;
  tenantId: string | null;
  sentById: string;
  sentBy?: unknown;
}

/** Field resolvers for EmailCampaign and the replies on a ContactMessage. */
export const EmailCampaignFields = {
  tenantName: async (parent: CampaignParent, _: unknown, context: GraphQLContext) => {
    if (!parent.tenantId) return null;
    const tenant = await context.prisma.tenant.findUnique({
      where: { id: parent.tenantId },
      select: { name: true },
    });
    return tenant?.name ?? null;
  },

  sentBy: (parent: CampaignParent, _: unknown, context: GraphQLContext) =>
    parent.sentBy ?? context.prisma.user.findUnique({ where: { id: parent.sentById } }),

  recipients: (parent: CampaignParent, { status }: { status?: string | null }, context: GraphQLContext) =>
    context.prisma.emailCampaignRecipient.findMany({
      where: { campaignId: parent.id, ...(status && { status: status as never }) },
      orderBy: { email: 'asc' },
    }),
};

export const ContactMessageEmailFields = {
  replies: (parent: { id: string }, _: unknown, context: GraphQLContext) =>
    context.prisma.contactMessageReply.findMany({
      where: { messageId: parent.id },
      orderBy: { createdAt: 'asc' },
      include: { sentBy: true },
    }),
};

export const ContactMessageReplyFields = {
  sentBy: (parent: { sentById: string; sentBy?: unknown }, _: unknown, context: GraphQLContext) =>
    parent.sentBy ?? context.prisma.user.findUnique({ where: { id: parent.sentById } }),
};
