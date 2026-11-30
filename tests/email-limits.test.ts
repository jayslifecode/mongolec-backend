import {
  assertDailyAllowance,
  createRateLimiter,
  dailyLimitPerTenant,
  isValidEmail,
  sanitizeRecipientName,
  sanitizeSubject,
} from '@/libs/email-campaigns/limits';

describe('isValidEmail', () => {
  it('accepts normal addresses and rejects malformed or over-long ones', () => {
    expect(isValidEmail('ann@example.com')).toBe(true);
    expect(isValidEmail('a.b+c@sub.example.org')).toBe(true);
    for (const bad of ['', 'no-at.com', 'a@b', 'a b@c.com', 'a@@b.com', '@b.com', 'a@b.']) {
      expect(isValidEmail(bad)).toBe(false);
    }
    expect(isValidEmail(`${'a'.repeat(250)}@b.co`)).toBe(false);
  });
});

describe('sanitizeRecipientName', () => {
  it('escapes HTML, strips control characters and caps at 50 characters', () => {
    expect(sanitizeRecipientName('<img src=x onerror=1>')).toBe('&lt;img src=x onerror=1&gt;');
    expect(sanitizeRecipientName('An\u0000n\r\n\u0007')).toBe('Ann');
    expect(sanitizeRecipientName('x'.repeat(80))).toBe('x'.repeat(50));
  });

  it('falls back to "there" when nothing usable is left', () => {
    expect(sanitizeRecipientName(null)).toBe('there');
    expect(sanitizeRecipientName('  \u0001 ')).toBe('there');
  });
});

describe('sanitizeSubject', () => {
  it('strips CR/LF and caps at 200 characters', () => {
    expect(sanitizeSubject('Hi\r\nBcc: evil@x.com')).toBe('Hi Bcc: evil@x.com');
    expect(sanitizeSubject('s'.repeat(300))).toHaveLength(200);
  });
});

describe('createRateLimiter', () => {
  it('allows max calls per key per window, then refuses, then recovers', () => {
    let now = 1000;
    const limiter = createRateLimiter({ max: 2, windowMs: 1000, now: () => now });
    expect(limiter.consume('u1')).toBe(true);
    expect(limiter.consume('u1')).toBe(true);
    expect(limiter.consume('u1')).toBe(false);
    expect(limiter.consume('u2')).toBe(true);
    now += 1001;
    expect(limiter.consume('u1')).toBe(true);
  });
});

describe('daily tenant allowance', () => {
  afterEach(() => delete process.env.EMAIL_CAMPAIGN_DAILY_LIMIT_PER_TENANT);

  it('defaults to 300 and is overridable by env', () => {
    expect(dailyLimitPerTenant()).toBe(300);
    process.env.EMAIL_CAMPAIGN_DAILY_LIMIT_PER_TENANT = '50';
    expect(dailyLimitPerTenant()).toBe(50);
    process.env.EMAIL_CAMPAIGN_DAILY_LIMIT_PER_TENANT = 'junk';
    expect(dailyLimitPerTenant()).toBe(300);
  });

  const prismaWithUsed = (used: number) => ({
    emailCampaignRecipient: { count: jest.fn(async () => used) },
  });

  it('counts todays (UTC) non-skipped rows per tenant', async () => {
    const prisma = prismaWithUsed(10);
    await assertDailyAllowance(
      prisma as any,
      [{ tenantId: 'rfr', tenantName: 'RFR', count: 5 }],
      new Date('2026-11-30T15:00:00Z')
    );
    const where = prisma.emailCampaignRecipient.count.mock.calls[0][0].where;
    expect(where.tenantId).toBe('rfr');
    expect(where.status).toEqual({ not: 'SKIPPED' });
    expect(where.campaign.createdAt.gte.toISOString()).toBe('2026-11-30T00:00:00.000Z');
  });

  it('rejects when over the cap and names the remaining allowance', async () => {
    const prisma = prismaWithUsed(290);
    await expect(
      assertDailyAllowance(prisma as any, [{ tenantId: 'rfr', tenantName: 'RFR', count: 20 }])
    ).rejects.toThrow(/RFR.*10 more/);
  });

  it('allows exactly up to the cap, and checks each recipient tenant', async () => {
    await expect(
      assertDailyAllowance(prismaWithUsed(280) as any, [{ tenantId: 'a', tenantName: 'A', count: 20 }])
    ).resolves.toBeUndefined();
    const prisma = { emailCampaignRecipient: { count: jest.fn(async ({ where }: any) => (where.tenantId === 'b' ? 299 : 0)) } };
    await expect(
      assertDailyAllowance(prisma as any, [
        { tenantId: 'a', tenantName: 'A', count: 5 },
        { tenantId: 'b', tenantName: 'B', count: 5 },
      ])
    ).rejects.toThrow(/B.*1 more/);
  });
});
