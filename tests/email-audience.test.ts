import { resolveAudience } from '@/libs/email-campaigns/audience';
import { resolveTenantScope } from '@/libs/email-campaigns/scope';

function buildPrisma(overrides: Record<string, unknown[]> = {}) {
  const data = {
    newsletter: [
      { email: 'Ann@x.com', firstName: 'Ann', lastName: 'Lee', tenantId: 'rfr' },
      { email: 'bob@x.com', firstName: null, lastName: null, tenantId: 'rfr' },
      { email: 'mec@x.com', firstName: 'Mec', lastName: null, tenantId: 'mec' },
    ],
    applicants: [
      { email: 'ann@x.com', firstName: 'Annie', lastName: 'L', tenantId: 'rfr' },
      { email: 'cara@x.com', firstName: 'Cara', lastName: 'D', tenantId: 'rfr' },
    ],
    orders: [
      { email: 'dan@x.com', customerName: 'Dan Smith', tenantId: 'mec' },
      { email: 'ANN@x.com', customerName: 'Ann Lee', tenantId: 'rfr' },
    ],
    messages: [{ email: 'eve@x.com', name: 'Eve Adams', tenantId: 'rfr' }],
    optOuts: [{ tenantId: 'rfr', email: 'bob@x.com' }],
    ...overrides,
  };
  return {
    newsletterSubscription: { findMany: jest.fn(async () => data.newsletter) },
    rallyApplication: { findMany: jest.fn(async () => data.applicants) },
    merchOrder: { findMany: jest.fn(async () => data.orders) },
    contactMessage: { findMany: jest.fn(async () => data.messages) },
    emailOptOut: { findMany: jest.fn(async () => data.optOuts) },
    tenant: {
      findMany: jest.fn(async () => [
        { id: 'rfr', name: 'Rally for Rangers' },
        { id: 'mec', name: 'MEC' },
      ]),
    },
  };
}

describe('resolveAudience', () => {
  it('NEWSLETTER queries only ACTIVE, non-deleted subscribers of the tenant', async () => {
    const prisma = buildPrisma();
    await resolveAudience(prisma as any, { tenantId: 'rfr' }, { audience: 'NEWSLETTER' });
    expect(prisma.newsletterSubscription.findMany.mock.calls[0][0].where).toEqual({
      tenantId: 'rfr',
      status: 'ACTIVE',
      deletedAt: null,
    });
  });

  it('lower-cases emails and flags opted-out people', async () => {
    const result = await resolveAudience(
      buildPrisma() as any,
      { tenantId: 'rfr' },
      { audience: 'NEWSLETTER' }
    );
    const bob = result.recipients.find(r => r.email === 'bob@x.com');
    expect(bob?.optedOut).toBe(true);
    expect(result.recipients.find(r => r.email === 'ann@x.com')?.optedOut).toBe(false);
    expect(result.optedOutCount).toBe(1);
  });

  it('APPLICANTS applies rally and status filters and excludes deleted', async () => {
    const prisma = buildPrisma();
    await resolveAudience(
      prisma as any,
      { tenantId: 'rfr' },
      { audience: 'APPLICANTS', rallyId: 'r1', applicationStatus: 'APPROVED' }
    );
    expect(prisma.rallyApplication.findMany.mock.calls[0][0].where).toEqual({
      tenantId: 'rfr',
      deletedAt: null,
      rallyId: 'r1',
      status: 'APPROVED',
    });
  });

  it('CUSTOMERS takes the first word of customerName and skips null emails in the query', async () => {
    const prisma = buildPrisma();
    const result = await resolveAudience(prisma as any, { tenantId: 'mec' }, { audience: 'CUSTOMERS' });
    expect(prisma.merchOrder.findMany.mock.calls[0][0].where.email).toEqual({ not: null });
    expect(result.recipients.find(r => r.email === 'dan@x.com')?.firstName).toBe('Dan');
  });

  it('EVERYONE unions the four sources, dedupes per organisation and lists sources', async () => {
    const result = await resolveAudience(
      buildPrisma() as any,
      { tenantId: 'rfr' },
      { audience: 'EVERYONE', rallyId: 'ignored' }
    );
    const ann = result.recipients.filter(r => r.email === 'ann@x.com');
    expect(ann).toHaveLength(1);
    expect(ann[0].sources).toEqual(['NEWSLETTER', 'APPLICANTS', 'CUSTOMERS']);
    expect(ann[0].firstName).toBe('Ann');
    expect(ann[0].tenantName).toBe('Rally for Rangers');
    expect(result.total).toBe(6);
  });

  it('does not apply the applicant filters to EVERYONE', async () => {
    const prisma = buildPrisma();
    await resolveAudience(prisma as any, { tenantId: 'rfr' }, { audience: 'EVERYONE', rallyId: 'r1' });
    expect(prisma.rallyApplication.findMany.mock.calls[0][0].where).toEqual({
      tenantId: 'rfr',
      deletedAt: null,
    });
  });

  it('allTenants (null scope) does not filter by tenant and keeps tenants separate', async () => {
    const prisma = buildPrisma();
    const result = await resolveAudience(prisma as any, { tenantId: null }, { audience: 'NEWSLETTER' });
    expect(prisma.newsletterSubscription.findMany.mock.calls[0][0].where.tenantId).toBeUndefined();
    expect(result.recipients.map(r => r.tenantId).sort()).toEqual(['mec', 'rfr', 'rfr']);
  });

  it('search matches email or name case-insensitively', async () => {
    const result = await resolveAudience(
      buildPrisma() as any,
      { tenantId: 'rfr' },
      { audience: 'NEWSLETTER', search: 'ANN' }
    );
    expect(result.recipients.map(r => r.email)).toEqual(['ann@x.com']);
    expect(result.total).toBe(1);
  });
});

describe('resolveTenantScope', () => {
  const rallyManager = { id: 'u', email: 'u@x', tenantId: 'rfr', roles: ['rally_manager'], permissions: [] };
  const superAdmin = { ...rallyManager, tenantId: 'mec', roles: ['super_admin'] };

  it('keeps a non-super-admin in their own tenant', () => {
    expect(resolveTenantScope({ user: rallyManager }, { audience: 'EVERYONE' } as any)).toEqual({ tenantId: 'rfr' });
  });

  it('rejects another tenant or allTenants from a non-super-admin', () => {
    expect(() => resolveTenantScope({ user: rallyManager }, { tenantId: 'mec' })).toThrow(/super admin/i);
    expect(() => resolveTenantScope({ user: rallyManager }, { allTenants: true })).toThrow(/super admin/i);
  });

  it('lets a super admin pick a tenant, all tenants, or default to the request tenant', () => {
    expect(resolveTenantScope({ user: superAdmin }, { tenantId: 'rfr' })).toEqual({ tenantId: 'rfr' });
    expect(resolveTenantScope({ user: superAdmin }, { allTenants: true })).toEqual({ tenantId: null });
    expect(resolveTenantScope({ user: superAdmin, tenant: { id: 'rfr' } as any }, {})).toEqual({ tenantId: 'rfr' });
    expect(resolveTenantScope({ user: superAdmin }, {})).toEqual({ tenantId: 'mec' });
  });
});
