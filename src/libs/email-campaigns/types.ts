export type EmailAudience = 'NEWSLETTER' | 'APPLICANTS' | 'CUSTOMERS' | 'CONTACTS' | 'EVERYONE';

export interface EmailAudienceFilter {
  audience: EmailAudience;
  tenantId?: string | null;
  allTenants?: boolean | null;
  rallyId?: string | null;
  applicationStatus?: string | null;
  search?: string | null;
}

export interface EmailRecipient {
  email: string;
  firstName: string | null;
  lastName: string | null;
  tenantId: string;
  tenantName: string | null;
  sources: Exclude<EmailAudience, 'EVERYONE'>[];
  optedOut: boolean;
}

export interface EmailRecipientList {
  recipients: EmailRecipient[];
  total: number;
  optedOutCount: number;
}

/** Which organisation(s) a request reaches: a tenant id, or null for all organisations. */
export interface TenantScope {
  tenantId: string | null;
}
