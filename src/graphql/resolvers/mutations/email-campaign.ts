import { assertPermission } from '@/utils/permissions';
import type { GraphQLContext } from '@/types';
import { NotFoundError, ValidationError } from '@/utils/errors';
import { getTemplate } from '@/libs/resend-templates';
import { resolveAudience } from '@/libs/email-campaigns/audience';
import { resolveTenantScope } from '@/libs/email-campaigns/scope';
import { startEmailCampaignInBackground } from '@/libs/email-campaigns/sender';
import { claimForSending, STALE_SENDING_MS } from '@/libs/email-campaigns/claim';
import { assertDailyAllowance, isValidEmail, sanitizeSubject, type TenantSendCount } from '@/libs/email-campaigns/limits';
import { assertCampaignActionAllowed } from '@/libs/email-campaigns/rate-limits';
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
    const skipReason = !isValidEmail(person.email) ? 'Invalid address' : person.optedOut ? 'Unsubscribed' : null;
    rows.push({
      email: person.email,
      firstName: person.firstName,
      tenantId: person.tenantId,
      status: skipReason ? 'SKIPPED' : 'PENDING',
      error: skipReason,
    });
  }
  selected.forEach(email => {
    if (matched.has(email)) return;
    rows.push({
      email,
      firstName: null,
      tenantId: fallbackTenantId,
      status: 'SKIPPED',
      error: isValidEmail(email) ? 'Not in this audience' : 'Invalid address',
    });
  });
  return rows;
}

/** How many emails each recipient organisation would receive from this campaign. */
function plannedPerTenant(rows: RecipientRow[], audience: EmailRecipient[]): TenantSendCount[] {
  const names = new Map(audience.map(person => [person.tenantId, person.tenantName]));
  const counts = new Map<string, number>();
  rows.filter(row => row.status === 'PENDING').forEach(row => counts.set(row.tenantId, (counts.get(row.tenantId) ?? 0) + 1));
  return Array.from(counts, ([tenantId, count]) => ({ tenantId, tenantName: names.get(tenantId) ?? null, count }));
}

export const emailCampaignMutations = {
  sendEmailCampaign: async (
    _: unknown,
    { input }: { input: SendEmailCampaignInput },
    context: GraphQLContext
  ) => {
    assertPermission(context, PERMISSION);
    const user = context.user!;
    assertCampaignActionAllowed(user.id);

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
    const subject = sanitizeSubject(input.subject || template.subject || '');
    if (!subject) throw new ValidationError('Add a subject: this template does not have one.');

    // The client's list is only a selection: re-resolve the audience and keep what is in it.
    const audience = await resolveAudience(context.prisma, scope, { ...input.filter, search: null });
    const rows = buildRecipientRows(selected, audience.recipients, scope.tenantId ?? user.tenantId);
    if (!rows.some(row => row.status === 'PENDING')) {
      throw new ValidationError('None of the selected people can be emailed (not in this audience, or unsubscribed).');
    }

    await assertDailyAllowance(context.prisma, plannedPerTenant(rows, audience.recipients));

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
    assertCampaignActionAllowed(context.user!.id);
    const campaign = await context.prisma.emailCampaign.findFirst({
      where: { id, ...campaignVisibility(context) },
    });
    if (!campaign) throw new NotFoundError('Email campaign');

    const unsent = await context.prisma.emailCampaignRecipient.count({
      where: { campaignId: id, status: { in: ['PENDING', 'FAILED'] } },
    });
    if (unsent === 0) throw new ValidationError('There are no unsent emails to retry.');

    if (campaign.status === 'SENDING' && Date.now() - campaign.lastProgressAt.getTime() <= STALE_SENDING_MS) {
      throw new ValidationError('This campaign is still sending.');
    }
    // Atomic: of two concurrent retries only one claim matches, so only one runner starts.
    if (!(await claimForSending(context.prisma, campaign))) {
      throw new ValidationError('This campaign is already being retried.');
    }

    await context.prisma.emailCampaignRecipient.updateMany({
      where: { campaignId: id, status: 'FAILED' },
      data: { status: 'PENDING', error: null },
    });
    startEmailCampaignInBackground(context.prisma, id);
    return context.prisma.emailCampaign.findFirst({ where: { id }, include: { sentBy: true } });
  },
};
