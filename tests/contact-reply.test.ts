const mockEmail = {
  result: { sent: true, id: 'resend-1' } as { sent: boolean; id?: string; reason?: string },
  calls: [] as Array<Record<string, unknown>>,
};
jest.mock('@/libs/email', () => ({
  sendEmail: async (input: Record<string, unknown>) => {
    mockEmail.calls.push(input);
    return mockEmail.result;
  },
  brandForTenant: (tenant: { slug?: string } | null) =>
    !tenant?.slug || tenant.slug === 'rally-for-rangers' ? 'rally' : 'mec',
  getAdminNotifyEmail: () => 'info@mongolec.org',
}));

import { resetRateLimiters } from '@/libs/email-campaigns/rate-limits';
import { contactReplyMutations } from '@/graphql/resolvers/mutations/contact-reply';

function buildContext(roles = ['admin'], permissions = ['content:update']) {
  const message = {
    id: 'm1', tenantId: 'mec-id', name: 'Zed <script>', email: 'zed@x.com',
    subject: 'Hello <b>', message: 'Line1\nLine2 <img src=x onerror=1>', createdAt: new Date('2026-11-01'),
    tenant: { slug: 'mec' },
  };
  const prisma = {
    contactMessage: {
      findFirst: jest.fn(async () => message),
      update: jest.fn(async (args: any) => ({ ...message, ...args.data })),
    },
    contactMessageReply: {
      create: jest.fn(async () => ({})),
      count: jest.fn(async () => 0),
      findFirst: jest.fn(async () => null),
    },
  };
  return { prisma, user: { id: 'u1', email: 'u@x', tenantId: 'mec-id', roles, permissions } } as any;
}

const reply = (context: any) =>
  contactReplyMutations.replyToContactMessage(null, { id: 'm1', subject: 'Re: Hello', body: 'Thanks\n<b>bold</b>' }, context);

beforeEach(() => {
  resetRateLimiters();
  mockEmail.result = { sent: true, id: 'resend-1' };
  mockEmail.calls = [];
});

describe('replyToContactMessage', () => {
  it('requires content:update', async () => {
    await expect(reply(buildContext(['editor'], ['content:read']))).rejects.toThrow(/Permission required/);
  });

  it('looks the message up in the callers tenant, but lets a super admin reach any tenant', async () => {
    const admin = buildContext();
    await reply(admin);
    expect(admin.prisma.contactMessage.findFirst.mock.calls[0][0].where).toEqual({ id: 'm1', tenantId: 'mec-id' });
    const root = buildContext(['super_admin'], []);
    await reply(root);
    expect(root.prisma.contactMessage.findFirst.mock.calls[0][0].where).toEqual({ id: 'm1' });
  });

  it('sends in the tenant brand with reply_to, escapes all user text, keeps newlines, quotes the original', async () => {
    await reply(buildContext());
    const sent = mockEmail.calls[0] as any;
    expect(sent.to).toBe('zed@x.com');
    expect(sent.brand).toBe('mec');
    expect(sent.replyTo).toBe('info@mongolec.org');
    expect(sent.subject).toBe('Re: Hello');
    expect(sent.html).toContain('Thanks<br/>&lt;b&gt;bold&lt;/b&gt;');
    expect(sent.html).toContain('Zed &lt;script&gt;');
    expect(sent.html).toContain('Line1<br/>Line2 &lt;img');
    expect(sent.html).not.toContain('<script>');
    // The branded layout has its own logo <img>; what matters is that the sender's tag is escaped.
    expect(sent.html).not.toContain('<img src=x');
    expect(sent.html).not.toContain('<b>bold</b>');
  });

  it('stores the reply and marks the message REPLIED', async () => {
    const context = buildContext();
    const result = await reply(context);
    expect(context.prisma.contactMessageReply.create.mock.calls[0][0].data).toMatchObject({
      messageId: 'm1', tenantId: 'mec-id', sentById: 'u1', resendId: 'resend-1', subject: 'Re: Hello',
    });
    expect(result.status).toBe('REPLIED');
  });

  it('stores nothing and errors readably when the send fails', async () => {
    mockEmail.result = { sent: false, reason: 'Resend API error: 500' };
    const context = buildContext();
    await expect(reply(context)).rejects.toThrow(/could not be sent/);
    await expect(reply(context)).rejects.not.toThrow(/Resend|500/);
    expect(context.prisma.contactMessageReply.create).not.toHaveBeenCalled();
    expect(context.prisma.contactMessage.update).not.toHaveBeenCalled();
  });

  it('rejects a blank subject or body and unknown messages', async () => {
    const context = buildContext();
    await expect(
      contactReplyMutations.replyToContactMessage(null, { id: 'm1', subject: ' ', body: 'x' }, context)
    ).rejects.toThrow(/subject and a message/);
    context.prisma.contactMessage.findFirst = jest.fn(async () => null);
    await expect(reply(context)).rejects.toThrow(/not found/);
  });
});

describe('reply abuse limits', () => {
  it('allows at most 5 replies per message', async () => {
    const context = buildContext();
    context.prisma.contactMessageReply.count = jest.fn(async () => 5);
    await expect(reply(context)).rejects.toThrow(/at most 5 replies/);
    expect(mockEmail.calls).toHaveLength(0);
  });

  it('rejects an identical body sent to the same message within 2 minutes', async () => {
    const context = buildContext();
    context.prisma.contactMessageReply.findFirst = jest.fn(async () => ({ id: 'r0' }));
    await expect(reply(context)).rejects.toThrow(/already sent/i);
    const where = context.prisma.contactMessageReply.findFirst.mock.calls[0][0].where;
    expect(where).toMatchObject({ messageId: 'm1', body: 'Thanks\n<b>bold</b>' });
    expect(where.createdAt.gte).toBeInstanceOf(Date);
    expect(mockEmail.calls).toHaveLength(0);
  });

  it('limits a user to 30 replies an hour', async () => {
    const context = buildContext();
    for (let i = 0; i < 30; i += 1) await reply(context);
    await expect(reply(context)).rejects.toThrow(/too many/i);
  });
});
