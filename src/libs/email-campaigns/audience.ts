import type { GraphQLContext } from '@/types';
import type {
  EmailAudienceFilter,
  EmailRecipient,
  EmailRecipientList,
  TenantScope,
} from './types';

type Prisma = GraphQLContext['prisma'];
type Source = EmailRecipient['sources'][number];

interface RawPerson {
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  tenantId: string;
}

/** The first word of a full name ("Ann Lee" -> "Ann"); null when blank. */
function firstWord(fullName: string | null | undefined): string | null {
  const word = fullName?.trim().split(/\s+/)[0];
  return word || null;
}

async function loadSource(
  prisma: Prisma,
  source: Source,
  scope: TenantScope,
  filter: EmailAudienceFilter,
  isOnlyApplicants: boolean
): Promise<RawPerson[]> {
  const tenant = scope.tenantId ? { tenantId: scope.tenantId } : {};

  if (source === 'NEWSLETTER') {
    return prisma.newsletterSubscription.findMany({
      where: { ...tenant, status: 'ACTIVE', deletedAt: null },
      select: { email: true, firstName: true, lastName: true, tenantId: true },
    });
  }
  if (source === 'APPLICANTS') {
    const applicantFilters = isOnlyApplicants
      ? {
          ...(filter.rallyId && { rallyId: filter.rallyId }),
          ...(filter.applicationStatus && { status: filter.applicationStatus as never }),
        }
      : {};
    return prisma.rallyApplication.findMany({
      where: { ...tenant, deletedAt: null, ...applicantFilters },
      select: { email: true, firstName: true, lastName: true, tenantId: true },
    });
  }
  if (source === 'CUSTOMERS') {
    const orders = await prisma.merchOrder.findMany({
      where: { ...tenant, email: { not: null } },
      select: { email: true, customerName: true, tenantId: true },
    });
    return orders.map(order => ({
      email: order.email,
      firstName: firstWord(order.customerName),
      lastName: null,
      tenantId: order.tenantId,
    }));
  }
  const messages = await prisma.contactMessage.findMany({
    where: tenant,
    select: { email: true, name: true, tenantId: true },
  });
  return messages.map(message => ({
    email: message.email,
    firstName: firstWord(message.name),
    lastName: null,
    tenantId: message.tenantId,
  }));
}

function sourcesFor(audience: EmailAudienceFilter['audience']): Source[] {
  return audience === 'EVERYONE'
    ? ['NEWSLETTER', 'APPLICANTS', 'CUSTOMERS', 'CONTACTS']
    : [audience];
}

function matchesSearch(person: EmailRecipient, search: string): boolean {
  const needle = search.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [person.email, person.firstName, person.lastName].filter(Boolean).join(' ');
  return haystack.toLowerCase().includes(needle);
}

/**
 * Everyone an organisation can email for an audience, deduplicated by lower-cased email within
 * each organisation. People who opted out are included (optedOut: true) so the admin can see
 * them, and must never be sent to.
 */
export async function resolveAudience(
  prisma: Prisma,
  scope: TenantScope,
  filter: EmailAudienceFilter
): Promise<EmailRecipientList> {
  const sources = sourcesFor(filter.audience);
  const loaded = await Promise.all(
    sources.map(source => loadSource(prisma, source, scope, filter, filter.audience === 'APPLICANTS'))
  );

  const byKey = new Map<string, EmailRecipient>();
  sources.forEach((source, index) => {
    for (const person of loaded[index]) {
      const email = person.email?.trim().toLowerCase();
      if (!email) continue;
      const key = `${person.tenantId}:${email}`;
      const existing = byKey.get(key);
      if (existing) {
        if (!existing.sources.includes(source)) existing.sources.push(source);
        existing.firstName = existing.firstName ?? (person.firstName?.trim() || null);
        existing.lastName = existing.lastName ?? (person.lastName?.trim() || null);
        continue;
      }
      byKey.set(key, {
        email,
        firstName: person.firstName?.trim() || null,
        lastName: person.lastName?.trim() || null,
        tenantId: person.tenantId,
        tenantName: null,
        sources: [source],
        optedOut: false,
      });
    }
  });

  const tenantIds = Array.from(new Set(Array.from(byKey.values(), person => person.tenantId)));
  const [optOuts, tenants] = await Promise.all([
    prisma.emailOptOut.findMany({
      where: scope.tenantId ? { tenantId: scope.tenantId } : { tenantId: { in: tenantIds } },
      select: { tenantId: true, email: true },
    }),
    prisma.tenant.findMany({ where: { id: { in: tenantIds } }, select: { id: true, name: true } }),
  ]);
  const optedOutKeys = new Set(optOuts.map(row => `${row.tenantId}:${row.email.toLowerCase()}`));
  const tenantNames = new Map(tenants.map(tenant => [tenant.id, tenant.name]));

  const recipients = Array.from(byKey.entries())
    .map(([key, person]) => ({
      ...person,
      tenantName: tenantNames.get(person.tenantId) ?? null,
      optedOut: optedOutKeys.has(key),
    }))
    .filter(person => !filter.search || matchesSearch(person, filter.search))
    .sort((a, b) => a.email.localeCompare(b.email));

  return {
    recipients,
    total: recipients.length,
    optedOutCount: recipients.filter(person => person.optedOut).length,
  };
}
