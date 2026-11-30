import { runEmailCampaign } from '@/libs/email-campaigns/sender';
import * as resend from '@/libs/resend-templates';

const mockState: {
  template: resend.ResendTemplateDetail | null;
  keys: Array<string | undefined>;
  send: (items: resend.BatchEmailItem[], key?: string) => Promise<resend.BatchSendResult>;
} = {
  template: null,
  keys: [],
  send: async () => ({ ok: true, ids: [] }),
};

jest.mock('@/libs/resend-templates', () => ({
  getTemplate: async () => mockState.template,
  sendBatch: async (items: unknown[], key?: string) =>
    mockState.send(items as resend.BatchEmailItem[], key),
}));

const DEFAULT_TEMPLATE: resend.ResendTemplateDetail = {
  id: 'tpl', name: 'T', subject: 'S', html: '', status: 'published', variables: ['RECIPIENT_NAME', 'UNSUBSCRIBE_LINK'],
};

type Row = { id: string; email: string; firstName: string | null; tenantId: string; status: string };

function build(count: number, optedOut: string[] = [], overrides: Partial<Row>[] = []) {
  const rows: Row[] = Array.from({ length: count }, (_, i) => ({
    id: `r${String(i).padStart(4, '0')}`,
    email: `p${i}@x.com`,
    firstName: i === 0 ? 'Ann' : null,
    tenantId: i % 2 === 0 ? 'rfr' : 'mec',
    status: 'PENDING',
    ...overrides[i],
  }));
  const campaignUpdate = jest.fn(async (args: any) => args);
  const progressUpdate = jest.fn(async () => ({ count: 1 }));
  const prisma = {
    emailCampaign: {
      findUnique: async () => ({ id: 'c1', templateId: 'tpl', subject: 'Hello' }),
      update: campaignUpdate,
      updateMany: progressUpdate,
    },
    emailCampaignRecipient: {
      findMany: async () => rows.filter(r => r.status === 'PENDING'),
      updateMany: jest.fn(async ({ where, data }: any) => {
        rows.filter(r => where.id.in.includes(r.id)).forEach(r => Object.assign(r, data));
      }),
      update: jest.fn(async ({ where, data }: any) => {
        Object.assign(rows.find(r => r.id === where.id)!, data);
      }),
      groupBy: async () => {
        const counts = new Map<string, number>();
        rows.forEach(r => counts.set(r.status, (counts.get(r.status) ?? 0) + 1));
        return Array.from(counts, ([status, n]) => ({ status, _count: { _all: n } }));
      },
    },
    emailOptOut: {
      findMany: async () => optedOut.map(email => ({ tenantId: 'rfr', email })),
    },
    tenant: {
      findMany: async () => [{ id: 'rfr', slug: 'rally-for-rangers' }, { id: 'mec', slug: 'mec' }],
    },
  };
  return { rows, prisma, campaignUpdate, progressUpdate };
}

function mockSend(impl: (items: resend.BatchEmailItem[], call: number) => resend.BatchSendResult) {
  let call = 0;
  const calls: resend.BatchEmailItem[][] = [];
  mockState.keys = [];
  mockState.send = async (items, key) => {
    calls.push(items);
    mockState.keys.push(key);
    call += 1;
    return impl(items, call);
  };
  return calls;
}

const ok = (items: resend.BatchEmailItem[]): resend.BatchSendResult => ({
  ok: true,
  ids: items.map((_, i) => `id${i}`),
});

describe('runEmailCampaign', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = 'test-secret-key-for-testing-purposes-only-32chars';
    mockState.template = DEFAULT_TEMPLATE;
  });

  it('splits 250 recipients into batches of 100, 100 and 50 and finishes SENT', async () => {
    const { prisma, rows, campaignUpdate } = build(250);
    const calls = mockSend(ok);
    await runEmailCampaign(prisma as any, 'c1', { delayMs: 0 });
    expect(calls.map(c => c.length)).toEqual([100, 100, 50]);
    expect(rows.every(r => r.status === 'SENT')).toBe(true);
    const data = campaignUpdate.mock.calls[0][0].data;
    expect(data).toMatchObject({ status: 'SENT', sentCount: 250, failedCount: 0 });
    expect(data.completedAt).toBeInstanceOf(Date);
  });

  it('builds each item with brand sender, reply-to, template variables and unsubscribe headers', async () => {
    const { prisma } = build(2);
    const calls = mockSend(ok);
    await runEmailCampaign(prisma as any, 'c1', { delayMs: 0 });
    const [first, second] = calls[0];
    expect(first.from).toBe('Rally for Rangers <info@mongolec.org>');
    expect(second.from).toBe('Mongol Ecology Center <info@mongolec.org>');
    expect(first.subject).toBe('Hello');
    expect(first.reply_to).toBe('info@mongolec.org');
    expect(first.template.variables.RECIPIENT_NAME).toBe('Ann');
    expect(second.template.variables.RECIPIENT_NAME).toBe('there');
    expect(first.template.variables.UNSUBSCRIBE_LINK).toContain('/email/unsubscribe?t=');
    expect(first.headers).toEqual({
      'List-Unsubscribe': `<${first.template.variables.UNSUBSCRIBE_LINK}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
  });

  it('sends only variables the template declares', async () => {
    const { prisma } = build(1);
    mockState.template = { ...DEFAULT_TEMPLATE, variables: ['UNSUBSCRIBE_LINK'] };
    const calls = mockSend(ok);
    await runEmailCampaign(prisma as any, 'c1', { delayMs: 0 });
    expect(Object.keys(calls[0][0].template.variables)).toEqual(['UNSUBSCRIBE_LINK']);
  });

  it('stops on a quota error, leaves the rest PENDING and finishes PARTIAL', async () => {
    const { prisma, rows, campaignUpdate } = build(250);
    const calls = mockSend((items, call) =>
      call === 1 ? ok(items) : { ok: false, error: 'Daily quota exceeded', stop: true }
    );
    await runEmailCampaign(prisma as any, 'c1', { delayMs: 0 });
    expect(calls).toHaveLength(2);
    const data = campaignUpdate.mock.calls[0][0].data;
    expect(data.status).toBe('PARTIAL');
    expect(data.sentCount).toBe(100);
    expect(data.errorMessage).toMatch(/sending limit/i);
    expect(data.errorMessage).not.toContain('Daily quota exceeded');
    expect(rows.filter(r => r.status === 'PENDING')).toHaveLength(150);
    expect(rows.filter(r => r.status === 'FAILED')).toHaveLength(0);
  });

  it('finishes FAILED when nothing was sent, and continues past a non-quota batch error', async () => {
    const { prisma, campaignUpdate } = build(150);
    const calls = mockSend(() => ({ ok: false, error: 'bad', stop: false }));
    await runEmailCampaign(prisma as any, 'c1', { delayMs: 0 });
    expect(calls).toHaveLength(2);
    expect(campaignUpdate.mock.calls[0][0].data).toMatchObject({ status: 'FAILED', failedCount: 150 });
  });

  it('only sends PENDING rows, so a retry resumes the unsent ones', async () => {
    const { prisma, rows, campaignUpdate } = build(120);
    rows.slice(0, 100).forEach(r => (r.status = 'SENT'));
    const calls = mockSend(ok);
    await runEmailCampaign(prisma as any, 'c1', { delayMs: 0 });
    expect(calls.map(c => c.length)).toEqual([20]);
    expect(campaignUpdate.mock.calls[0][0].data).toMatchObject({ status: 'SENT', sentCount: 120 });
  });

  it('skips people who unsubscribed after the campaign was created', async () => {
    const { prisma, rows } = build(2, ['p0@x.com']);
    const calls = mockSend(ok);
    await runEmailCampaign(prisma as any, 'c1', { delayMs: 0 });
    expect(calls[0]).toHaveLength(1);
    expect(rows[0].status).toBe('SKIPPED');
  });

  it('never throws, and records the error, when the template is gone', async () => {
    const { prisma, campaignUpdate } = build(1);
    mockState.template = null;
    mockSend(ok);
    await expect(runEmailCampaign(prisma as any, 'c1', { delayMs: 0 })).resolves.toBeUndefined();
    expect(campaignUpdate.mock.calls[0][0].data.errorMessage).toContain('no longer exists');
  });

  it('passes a stable Idempotency-Key per batch, different for other batches and campaigns', async () => {
    const first = build(150);
    mockSend(ok);
    await runEmailCampaign(first.prisma as any, 'c1', { delayMs: 0 });
    const [k1, k2] = mockState.keys;
    expect(k1).toBeTruthy();
    expect(k1).not.toBe(k2);
    expect(String(k1).length).toBeLessThanOrEqual(256);

    const again = build(150);
    mockSend(ok);
    await runEmailCampaign(again.prisma as any, 'c1', { delayMs: 0 });
    expect(mockState.keys).toEqual([k1, k2]);

    const other = build(150);
    other.prisma.emailCampaign.findUnique = async () => ({ id: 'c2', templateId: 'tpl', subject: 'Hello' }) as never;
    mockSend(ok);
    await runEmailCampaign(other.prisma as any, 'c2', { delayMs: 0 });
    expect(mockState.keys[0]).not.toBe(k1);
  });

  it('escapes, trims and caps RECIPIENT_NAME', async () => {
    const { prisma } = build(3, [], [
      { firstName: '<b>Ann</b>' },
      { firstName: 'x'.repeat(90) },
      { firstName: '\u0001  ' },
    ]);
    const calls = mockSend(ok);
    await runEmailCampaign(prisma as any, 'c1', { delayMs: 0 });
    const names = calls[0].map(item => item.template.variables.RECIPIENT_NAME);
    expect(names).toEqual(['&lt;b&gt;Ann&lt;/b&gt;', 'x'.repeat(50), 'there']);
  });

  it('marks invalid addresses SKIPPED without sending them', async () => {
    const { prisma, rows } = build(3, [], [{ email: 'not-an-email' }, { email: `${'a'.repeat(250)}@x.com` }]);
    const calls = mockSend(ok);
    await runEmailCampaign(prisma as any, 'c1', { delayMs: 0 });
    expect(calls[0]).toHaveLength(1);
    expect(rows.slice(0, 2).map(r => r.status)).toEqual(['SKIPPED', 'SKIPPED']);
    expect((rows[0] as Row & { error?: string }).error).toBe('Invalid address');
  });

  it('retries a 422 batch one email at a time so only the bad one FAILS', async () => {
    const { prisma, rows, campaignUpdate } = build(3);
    const calls = mockSend((items, call) => {
      if (call === 1) return { ok: false, error: 'Invalid `to` field', stop: false, status: 422 };
      return items[0].to[0] === 'p1@x.com'
        ? { ok: false, error: 'Invalid `to` field', stop: false, status: 422 }
        : { ok: true, ids: ['single'] };
    });
    await runEmailCampaign(prisma as any, 'c1', { delayMs: 0 });
    expect(calls.map(c => c.length)).toEqual([3, 1, 1, 1]);
    expect(rows.map(r => r.status)).toEqual(['SENT', 'FAILED', 'SENT']);
    expect(campaignUpdate.mock.calls[0][0].data).toMatchObject({ status: 'PARTIAL', sentCount: 2, failedCount: 1 });
    expect(mockState.keys[1]).not.toBe(mockState.keys[2]);
  });

  it('stores generic row errors, never the raw Resend message', async () => {
    const { prisma, rows } = build(1);
    mockSend(() => ({ ok: false, error: 'secret detail about template abc', stop: false, status: 500 }));
    await runEmailCampaign(prisma as any, 'c1', { delayMs: 0 });
    expect((rows[0] as Row & { error?: string }).error).toBe('Email service error');
  });

  it('records progress (lastProgressAt) after every batch', async () => {
    const { prisma, progressUpdate } = build(250);
    mockSend(ok);
    await runEmailCampaign(prisma as any, 'c1', { delayMs: 0 });
    expect(progressUpdate).toHaveBeenCalledTimes(3);
    expect(progressUpdate.mock.calls[0][0].data.lastProgressAt).toBeInstanceOf(Date);
  });
});
