import { assertPermission } from '@/utils/permissions';
import type { GraphQLContext } from '@/types';
import { NotFoundError, ValidationError } from '@/utils/errors';
import { getTemplate } from '@/libs/resend-templates';
import { resolveAudience } from '@/libs/email-campaigns/audience';
import { resolveTenantScope } from '@/libs/email-campaigns/scope';
import { startEmailCampaignInBackground } from '@/libs/email-campaigns/sender';
import type { EmailAudienceFilter, EmailRecipient } from '@/libs/email-campaigns/types';
import { campaignVisibility } from '../queries/email-campaign';

const PERMISSION = 'newsletter:manage';
const MAX_SELECTED_EMAILS = 2000;
const UNSUBSCRIBE_VARIABLE = 'UNSUBSCRIBE_LINK';

export interface SendEmailCampaignInput {
  templateId: string;
  subject?: string | null;
  filter: EmailAudienceFilter;
  emails: string[];
}

interface RecipientRow {
  email: string;
  firstName: string | null;
  tenantId: string;
  status: 'PENDING' | 'SKIPPED';
  error: string | null;
}

/** Splits the admin's selection into people to send to and rows to record as SKIPPED. */
function buildRecipientRows(
  selected: Set<string>,
  audience: EmailRecipient[],
  fallbackTenantId: string
): RecipientRow[] {
  const rows: RecipientRow[] = [];
  const matched = new Set<string>();
  for (const person of audience) {
    if (!selected.has(person.email)) continue;
    matched.add(person.email);
    rows.push({
      email: person.email,
      firstName: person.firstName,
      tenantId: person.tenantId,
      status: person.optedOut ? 'SKIPPED' : 'PENDING',
      error: person.optedOut ? 'Unsubscribed' : null,
    });
  }
  selected.forEach(email => {
    if (matched.has(email)) return;
    rows.push({
      email,
      firstName: null,
      tenantId: fallbackTenantId,
      status: 'SKIPPED',
      error: 'Not in this audience',
    });
  });
  return rows;
}

export const emailCampaignMutations = {
  sendEmailCampaign: async (
    _: unknown,
    { input }: { input: SendEmailCampaignInput },
    context: GraphQLContext
  ) => {
    assertPermission(context, PERMISSION);
    const user = context.user!;

    const selected = new Set(input.emails.map(email => email.trim().toLowerCase()).filter(Boolean));
    if (selected.size === 0) throw new ValidationError('Select at least one recipient.');
    if (selected.size > MAX_SELECTED_EMAILS) {
      throw new ValidationError(`You can email at most ${MAX_SELECTED_EMAILS} people at once.`);
    }

    const scope = resolveTenantScope(context, input.filter);

    const template = await getTemplate(input.templateId);
    if (!template) throw new ValidationError('That email template was not found in Resend.');
    if (template.status !== 'published') {
      throw new ValidationError('That template is a draft. Publish it in Resend first.');
    }
    if (!template.html.includes(UNSUBSCRIBE_VARIABLE)) {
      throw new ValidationError('The template must contain {{{UNSUBSCRIBE_LINK}}} so people can unsubscribe.');
    }
    const subject = input.subject?.trim() || template.subject?.trim();
    if (!subject) throw new ValidationError('Add a subject: this template does not have one.');

    // The client's list is only a selection: re-resolve the audience and keep what is in it.
    const audience = await resolveAudience(context.prisma, scope, { ...input.filter, search: null });
    const rows = buildRecipientRows(selected, audience.recipients, scope.tenantId ?? user.tenantId);
    if (!rows.some(row => row.status === 'PENDING')) {
      throw new ValidationError('None of the selected people can be emailed (not in this audience, or unsubscribed).');
    }

    const campaign = await context.prisma.emailCampaign.create({
      data: {
        tenantId: scope.tenantId,
        templateId: template.id,
        templateName: template.name,
        subject,
        audience: input.filter.audience,
        status: 'SENDING',
        recipientCount: rows.length,
        skippedCount: rows.filter(row => row.status === 'SKIPPED').length,
        sentById: user.id,
        recipients: { createMany: { data: rows } },
      },
      include: { sentBy: true },
    });

    startEmailCampaignInBackground(context.prisma, campaign.id);
    return campaign;
  },

  retryEmailCampaign: async (_: unknown, { id }: { id: string }, context: GraphQLContext) => {
    assertPermission(context, PERMISSION);
    const campaign = await context.prisma.emailCampaign.findFirst({
      where: { id, ...campaignVisibility(context) },
    });
    if (!campaign) throw new NotFoundError('Email campaign');
    if (campaign.status === 'SENDING') throw new ValidationError('This campaign is still sending.');

    const unsent = await context.prisma.emailCampaignRecipient.count({
      where: { campaignId: id, status: { in: ['PENDING', 'FAILED'] } },
    });
    if (unsent === 0) throw new ValidationError('There are no unsent emails to retry.');

    await context.prisma.emailCampaignRecipient.updateMany({
      where: { campaignId: id, status: 'FAILED' },
      data: { status: 'PENDING', error: null },
    });
    const updated = await context.prisma.emailCampaign.update({
      where: { id },
      data: { status: 'SENDING', completedAt: null, errorMessage: null },
      include: { sentBy: true },
    });

    startEmailCampaignInBackground(context.prisma, id);
    return updated;
  },
};
