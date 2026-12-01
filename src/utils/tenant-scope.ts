import type { GraphQLContext } from '@/types';
import { ValidationError } from '@/utils/errors';

const SUPER_ADMIN_ROLE = 'super_admin';

export interface TenantScope {
  tenantId?: string;
}

export function isSuperAdmin(context: Pick<GraphQLContext, 'user'>): boolean {
  return context.user?.roles?.includes(SUPER_ADMIN_ROLE) ?? false;
}

/**
 * The tenant a request works in: the tenant the request resolved to (a super_admin may name
 * another one via X-Tenant-ID, see request-tenant.ts), else the signed-in user's own.
 */
export function requestTenantId(context: Pick<GraphQLContext, 'user' | 'tenant'>): string | undefined {
  return context.tenant?.id ?? context.user?.tenantId;
}

/**
 * Prisma `where` fragment confining a query to the caller's tenant.
 *
 * - Non-super-admins are always confined to their request tenant; `explicitTenantId`
 *   (a client-supplied argument) is ignored.
 * - A super_admin gets `explicitTenantId` when given, otherwise no restriction.
 * Throws rather than returning an empty (= unrestricted) scope for a non-super-admin.
 */
export function tenantScope(
  context: Pick<GraphQLContext, 'user' | 'tenant'>,
  explicitTenantId?: string | null
): TenantScope {
  if (isSuperAdmin(context)) {
    return explicitTenantId ? { tenantId: explicitTenantId } : {};
  }
  const tenantId = requestTenantId(context);
  if (!tenantId) throw new ValidationError('Tenant could not be determined for this request');
  return { tenantId };
}

/**
 * Tenant a new record is filed under: the explicit choice for a super_admin, otherwise the
 * request tenant.
 */
export function writeTenantId(
  context: Pick<GraphQLContext, 'user' | 'tenant'>,
  explicitTenantId?: string | null
): string {
  const tenantId =
    isSuperAdmin(context) && explicitTenantId ? explicitTenantId : requestTenantId(context);
  if (!tenantId) throw new ValidationError('Tenant could not be determined for this request');
  return tenantId;
}

/**
 * Like tenantScope, but for public reads: returns null when no tenant can be resolved so the
 * caller can answer with nothing instead of querying every tenant (Prisma drops an `undefined`
 * where-key). A super_admin is never confined.
 */
export function optionalTenantScope(
  context: Pick<GraphQLContext, 'user' | 'tenant'>
): TenantScope | null {
  if (isSuperAdmin(context)) return {};
  const tenantId = requestTenantId(context);
  return tenantId ? { tenantId } : null;
}
