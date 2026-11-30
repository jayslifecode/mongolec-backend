const mockState = {
  template: null as null | Record<string, unknown>,
  published: [] as Array<Record<string, unknown>>,
  started: [] as string[],
};
jest.mock('@/libs/resend-templates', () => ({
  getTemplate: async () => mockState.template,
  listPublishedTemplates: async () => mockState.published,
  sendBatch: async () => ({ ok: true, ids: [] }),
}));
jest.mock('@/libs/email-campaigns/sender', () => ({
  startEmailCampaignInBackground: (_p: unknown, id: string) => {
    mockState.started.push(id);
  },
}));

import { emailCampaignQueries } from '@/graphql/resolvers/queries/email-campaign';
import { emailCampaignMutations } from '@/graphql/resolvers/mutations/email-campaign';
import { resetRateLimiters } from '@/libs/email-campaigns/rate-limits';

const GOOD_TEMPLATE = {
  id: 'tpl', name: 'Spring', subject: 'Hi', html: '<a href="{{{UNSUBSCRIBE_LINK}}}">x</a>',
  status: 'published', variables: ['UNSUBSCRIBE_LINK'],
};

function userFor(roles: string[], tenantId = 'rfr', permissions: string[] = ['newsletter:manage']) {
  return { id: 'u1', email: 'u@x.com', tenantId, roles, permissions };
}

function buildContext(user: unknown, people = [{ email: 'a@x.com', firstName: 'Ann', lastName: null, tenantId: 'rfr' }]) {
  const prisma = {
    newsletterSubscription: { findMany: jest.fn(async () => people) },
    rallyApplication: { findMany: jest.fn(async () => []) },
    merchOrder: { findMany: jest.fn(async () => []) },
    contactMessage: { findMany: jest.fn(async () => []) },
    emailOptOut: { findMany: jest.fn(async () => [{ tenantId: 'rfr', email: 'optout@x.com' }]) },
    tenant: { findMany: jest.fn(async () => [{ id: 'rfr', name: 'RFR' }]) },
    emailCampaign: {
      create: jest.fn(async (args: any) => ({ id: 'c1', ...args.data })),
      findMany: jest.fn(async () => []),
      findFirst: jest.fn(async () => ({
        id: 'c1', status: 'PARTIAL', tenantId: 'rfr', lastProgressAt: new Date(Date.now() - 3600_000),
      })),
      updateMany: jest.fn(async () => ({ count: 1 })),
      update: jest.fn(async (args: any) => ({ id: 'c1', ...args.data })),
      count: jest.fn(async () => 0),
    },
    emailCampaignRecipient: {
      count: jest.fn(async () => 3),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
  };
  return { user, prisma, tenant: undefined } as any;
}

const filter = { audience: 'NEWSLETTER' };

beforeEach(() => {
  resetRateLimiters();
  mockState.template = { ...GOOD_TEMPLATE };
  mockState.published = [{ id: 'tpl', name: 'Spring', status: 'published' }];
  mockState.started = [];
});

describe('permissions', () => {
  it('rejects anonymous callers and users without newsletter:manage', async () => {
    await expect(emailCampaignQueries.emailTemplates(null, null, { prisma: {} } as any)).rejects.toThrow(/Authentication/);
    const nobody = buildContext(userFor(['editor'], 'rfr', ['content:read']));
    await expect(emailCampaignQueries.emailTemplates(null, null, nobody)).rejects.toThrow(/Permission required/);
    await expect(emailCampaignQueries.emailRecipients(null, { filter } as any, nobody)).rejects.toThrow(/Permission required/);
    await expect(
      emailCampaignMutations.sendEmailCampaign(null, { input: { templateId: 't', filter, emails: ['a@x.com'] } } as any, nobody)
    ).rejects.toThrow(/Permission required/);
    await expect(emailCampaignMutations.retryEmailCampaign(null, { id: 'c1' }, nobody)).rejects.toThrow(/Permission required/);
  });

  it('lets an admin by role and a rally_manager by permission', async () => {
    const admin = buildContext(userFor(['admin'], 'rfr', []));
    await expect(emailCampaignQueries.emailTemplates(null, null, admin)).resolves.toBeDefined();
    const manager = buildContext(userFor(['rally_manager']));
    await expect(emailCampaignQueries.emailTemplates(null, null, manager)).resolves.toBeDefined();
  });
});

describe('templates', () => {
  it('lists the published templates the client returned', async () => {
    const result = await emailCampaignQueries.emailTemplates(null, null, buildContext(userFor(['admin'])));
    expect(result).toEqual(mockState.published);
  });

  it('emailTemplate reports whether the html has the unsubscribe link', async () => {
    const context = buildContext(userFor(['admin']));
    expect((await emailCampaignQueries.emailTemplate(null, { id: 'tpl' }, context))?.hasUnsubscribeLink).toBe(true);
    mockState.template = { ...GOOD_TEMPLATE, html: '<p>none</p>' };
    expect((await emailCampaignQueries.emailTemplate(null, { id: 'tpl' }, context))?.hasUnsubscribeLink).toBe(false);
    mockState.template = null;
    expect(await emailCampaignQueries.emailTemplate(null, { id: 'x' }, context)).toBeNull();
  });
});

describe('tenant isolation', () => {
  it('a rally_manager only reads their own tenant, and cannot ask for MEC or all tenants', async () => {
    const context = buildContext(userFor(['rally_manager'], 'rfr'));
    await emailCampaignQueries.emailRecipients(null, { filter } as any, context);
    expect(context.prisma.newsletterSubscription.findMany.mock.calls[0][0].where.tenantId).toBe('rfr');
    await expect(
      emailCampaignQueries.emailRecipients(null, { filter: { ...filter, tenantId: 'mec' } } as any, context)
    ).rejects.toThrow(/super admin/i);
    await expect(
      emailCampaignQueries.emailRecipients(null, { filter: { ...filter, allTenants: true } } as any, context)
    ).rejects.toThrow(/super admin/i);
  });

  it('a super admin with allTenants reads every tenant', async () => {
    const context = buildContext(userFor(['super_admin'], 'mec'));
    await emailCampaignQueries.emailRecipients(null, { filter: { ...filter, allTenants: true } } as any, context);
    expect(context.prisma.newsletterSubscription.findMany.mock.calls[0][0].where.tenantId).toBeUndefined();
  });

  it('campaign history is scoped to the tenant for admins and unscoped for super admins', async () => {
    const admin = buildContext(userFor(['admin'], 'rfr'));
    await emailCampaignQueries.emailCampaigns(null, {}, admin);
    expect(admin.prisma.emailCampaign.findMany.mock.calls[0][0].where).toEqual({ tenantId: 'rfr' });
    const root = buildContext(userFor(['super_admin'], 'mec'));
    await emailCampaignQueries.emailCampaigns(null, { page: 2, limit: 5 }, root);
    expect(root.prisma.emailCampaign.findMany.mock.calls[0][0].where).toEqual({});
    expect(root.prisma.emailCampaign.findMany.mock.calls[0][0].skip).toBe(5);
    await emailCampaignQueries.emailCampaign(null, { id: 'c1' }, admin);
    expect(admin.prisma.emailCampaign.findFirst.mock.calls[0][0].where).toEqual({ id: 'c1', tenantId: 'rfr' });
  });
});

describe('sendEmailCampaign', () => {
  const input = (emails: string[], extra: Record<string, unknown> = {}) => ({
    input: { templateId: 'tpl', filter, emails, ...extra },
  }) as any;

  it('re-validates the selection: unknown and opted-out emails become SKIPPED, only audience members are sent', async () => {
    const context = buildContext(userFor(['admin']), [
      { email: 'A@x.com', firstName: 'Ann', lastName: null, tenantId: 'rfr' },
      { email: 'optout@x.com', firstName: null, lastName: null, tenantId: 'rfr' },
    ]);
    const result = await emailCampaignMutations.sendEmailCampaign(
      null,
      input(['a@x.com', 'optout@x.com', 'stranger@x.com', 'A@X.com']),
      context
    );
    const data = context.prisma.emailCampaign.create.mock.calls[0][0].data;
    const rows = data.recipients.createMany.data;
    const byEmail = Object.fromEntries(rows.map((r: any) => [r.email, r]));
    expect(byEmail['a@x.com'].status).toBe('PENDING');
    expect(byEmail['optout@x.com']).toMatchObject({ status: 'SKIPPED', error: 'Unsubscribed' });
    expect(byEmail['stranger@x.com']).toMatchObject({ status: 'SKIPPED', error: 'Not in this audience' });
    expect(rows).toHaveLength(3);
    expect(data).toMatchObject({ tenantId: 'rfr', subject: 'Hi', status: 'SENDING', recipientCount: 3, skippedCount: 2, templateName: 'Spring' });
    expect(result.id).toBe('c1');
  });

  it('starts the background send after creating the campaign', async () => {
    await emailCampaignMutations.sendEmailCampaign(null, input(['a@x.com']), buildContext(userFor(['admin'])));
    expect(mockState.started).toEqual(['c1']);
  });

  it('uses an explicit subject over the template subject, and requires one', async () => {
    const context = buildContext(userFor(['admin']));
    await emailCampaignMutations.sendEmailCampaign(null, input(['a@x.com'], { subject: ' Custom ' }), context);
    expect(context.prisma.emailCampaign.create.mock.calls[0][0].data.subject).toBe('Custom');
    mockState.template = { ...GOOD_TEMPLATE, subject: null };
    await expect(
      emailCampaignMutations.sendEmailCampaign(null, input(['a@x.com']), buildContext(userFor(['admin'])))
    ).rejects.toThrow(/subject/i);
  });

  it('rejects drafts, templates without the unsubscribe link, and missing templates', async () => {
    const run = () => emailCampaignMutations.sendEmailCampaign(null, input(['a@x.com']), buildContext(userFor(['admin'])));
    mockState.template = { ...GOOD_TEMPLATE, status: 'draft' };
    await expect(run()).rejects.toThrow(/draft/i);
    mockState.template = { ...GOOD_TEMPLATE, html: '<p>no link</p>' };
    await expect(run()).rejects.toThrow(/UNSUBSCRIBE_LINK/);
    mockState.template = null;
    await expect(run()).rejects.toThrow(/not found/i);
    expect(mockState.started).toEqual([]);
  });

  it('rejects an empty or oversized selection and an audience with no eligible person', async () => {
    const admin = () => buildContext(userFor(['admin']));
    await expect(emailCampaignMutations.sendEmailCampaign(null, input([]), admin())).rejects.toThrow(/at least one/i);
    const many = Array.from({ length: 2001 }, (_, i) => `p${i}@x.com`);
    await expect(emailCampaignMutations.sendEmailCampaign(null, input(many), admin())).rejects.toThrow(/at most 2000/);
    await expect(
      emailCampaignMutations.sendEmailCampaign(null, input(['optout@x.com', 'nobody@x.com']), admin())
    ).rejects.toThrow(/None of the selected/);
  });

  it('a rally_manager cannot send to another tenant', async () => {
    const context = buildContext(userFor(['rally_manager'], 'rfr'));
    await expect(
      emailCampaignMutations.sendEmailCampaign(
        null,
        input(['a@x.com'], { filter: { ...filter, tenantId: 'mec' } }),
        context
      )
    ).rejects.toThrow(/super admin/i);
  });

  it('records an all-tenants campaign with a null tenant', async () => {
    const context = buildContext(userFor(['super_admin'], 'mec'));
    await emailCampaignMutations.sendEmailCampaign(
      null,
      input(['a@x.com'], { filter: { ...filter, allTenants: true } }),
      context
    );
    expect(context.prisma.emailCampaign.create.mock.calls[0][0].data.tenantId).toBeNull();
  });
});

describe('retryEmailCampaign', () => {
  it('resets FAILED rows to PENDING, sets SENDING and restarts the send', async () => {
    const context = buildContext(userFor(['admin']));
    await emailCampaignMutations.retryEmailCampaign(null, { id: 'c1' }, context);
    expect(context.prisma.emailCampaignRecipient.updateMany.mock.calls[0][0]).toMatchObject({
      where: { campaignId: 'c1', status: 'FAILED' },
      data: { status: 'PENDING' },
    });
    expect(context.prisma.emailCampaign.updateMany.mock.calls[0][0].data.status).toBe('SENDING');
    expect(mockState.started).toEqual(['c1']);
  });

  it('refuses while sending, when nothing is unsent, and for other tenants campaigns', async () => {
    const sending = buildContext(userFor(['admin']));
    sending.prisma.emailCampaign.findFirst = jest.fn(async () => ({
      id: 'c1', status: 'SENDING', lastProgressAt: new Date(),
    }));
    await expect(emailCampaignMutations.retryEmailCampaign(null, { id: 'c1' }, sending)).rejects.toThrow(/still sending/);

    const done = buildContext(userFor(['admin']));
    done.prisma.emailCampaignRecipient.count = jest.fn(async () => 0);
    await expect(emailCampaignMutations.retryEmailCampaign(null, { id: 'c1' }, done)).rejects.toThrow(/no unsent/);

    const other = buildContext(userFor(['admin'], 'rfr'));
    other.prisma.emailCampaign.findFirst = jest.fn(async () => null);
    await expect(emailCampaignMutations.retryEmailCampaign(null, { id: 'c9' }, other)).rejects.toThrow(/not found/);
    expect(other.prisma.emailCampaign.findFirst.mock.calls[0][0].where).toEqual({ id: 'c9', tenantId: 'rfr' });
  });

  it('two concurrent retries start exactly one runner (the claim matches one row)', async () => {
    const context = buildContext(userFor(['admin']));
    let free = 1;
    context.prisma.emailCampaign.updateMany = jest.fn(async () => ({ count: free-- > 0 ? 1 : 0 }));
    const results = await Promise.allSettled([
      emailCampaignMutations.retryEmailCampaign(null, { id: 'c1' }, context),
      emailCampaignMutations.retryEmailCampaign(null, { id: 'c1' }, context),
    ]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(mockState.started).toEqual(['c1']);
    const rejected = results.find(r => r.status === 'rejected') as PromiseRejectedResult;
    expect(String(rejected.reason.message)).toMatch(/already/i);
  });

  it('takes over a campaign stuck in SENDING for more than 10 minutes', async () => {
    const context = buildContext(userFor(['admin']));
    context.prisma.emailCampaign.findFirst = jest.fn(async () => ({
      id: 'c1', status: 'SENDING', lastProgressAt: new Date(Date.now() - 11 * 60_000),
    }));
    await emailCampaignMutations.retryEmailCampaign(null, { id: 'c1' }, context);
    expect(mockState.started).toEqual(['c1']);
  });
});

describe('hardening', () => {
  const input = (emails: string[], extra: Record<string, unknown> = {}) => ({
    input: { templateId: 'tpl', filter, emails, ...extra },
  }) as any;

  it('strips CR/LF from the subject and caps it at 200 characters', async () => {
    const context = buildContext(userFor(['admin']));
    await emailCampaignMutations.sendEmailCampaign(null, input(['a@x.com'], { subject: `Hi\r\nBcc: e@x.com${'s'.repeat(300)}` }), context);
    const subject = context.prisma.emailCampaign.create.mock.calls[0][0].data.subject;
    expect(subject).not.toMatch(/[\r\n]/);
    expect(subject).toHaveLength(200);
  });

  it('records invalid addresses as SKIPPED "Invalid address"', async () => {
    const context = buildContext(userFor(['admin']), [
      { email: 'a@x.com', firstName: null, lastName: null, tenantId: 'rfr' },
      { email: 'broken@', firstName: null, lastName: null, tenantId: 'rfr' },
    ]);
    await emailCampaignMutations.sendEmailCampaign(null, input(['a@x.com', 'broken@', 'junk']), context);
    const rows = context.prisma.emailCampaign.create.mock.calls[0][0].data.recipients.createMany.data;
    const byEmail = Object.fromEntries(rows.map((r: any) => [r.email, r]));
    expect(byEmail['broken@']).toMatchObject({ status: 'SKIPPED', error: 'Invalid address' });
    expect(byEmail['junk']).toMatchObject({ status: 'SKIPPED', error: 'Invalid address' });
  });

  it('enforces the per-tenant daily cap and names the remaining allowance', async () => {
    const context = buildContext(userFor(['admin']));
    context.prisma.emailCampaignRecipient.count = jest.fn(async () => 300);
    await expect(
      emailCampaignMutations.sendEmailCampaign(null, input(['a@x.com']), context)
    ).rejects.toThrow(/0 more today/);
    expect(context.prisma.emailCampaign.create).not.toHaveBeenCalled();
    context.prisma.emailCampaignRecipient.count = jest.fn(async () => 299);
    await expect(emailCampaignMutations.sendEmailCampaign(null, input(['a@x.com']), context)).resolves.toBeDefined();
  });

  it('checks the cap per recipient tenant for all-tenant campaigns', async () => {
    const context = buildContext(userFor(['super_admin'], 'mec'), [
      { email: 'a@x.com', firstName: null, lastName: null, tenantId: 'rfr' },
      { email: 'b@x.com', firstName: null, lastName: null, tenantId: 'mec' },
    ]);
    context.prisma.emailCampaignRecipient.count = jest.fn(async ({ where }: any) => (where.tenantId === 'mec' ? 300 : 0));
    await expect(
      emailCampaignMutations.sendEmailCampaign(
        null,
        input(['a@x.com', 'b@x.com'], { filter: { ...filter, allTenants: true } }),
        context
      )
    ).rejects.toThrow(/more today/);
  });

  it('limits send and retry to 10 per user per hour (shared), other users unaffected', async () => {
    const context = buildContext(userFor(['admin']));
    for (let i = 0; i < 10; i += 1) {
      await emailCampaignMutations.sendEmailCampaign(null, input(['a@x.com']), context);
    }
    await expect(emailCampaignMutations.sendEmailCampaign(null, input(['a@x.com']), context)).rejects.toThrow(/too many/i);
    await expect(emailCampaignMutations.retryEmailCampaign(null, { id: 'c1' }, context)).rejects.toThrow(/too many/i);
    const other = buildContext({ ...userFor(['admin']), id: 'u2' });
    await expect(emailCampaignMutations.sendEmailCampaign(null, input(['a@x.com']), other)).resolves.toBeDefined();
  });
});
