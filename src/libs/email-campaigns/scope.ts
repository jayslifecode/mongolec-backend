import type { GraphQLContext } from '@/types';
import { AuthenticationError, AuthorizationError, ValidationError } from '@/utils/errors';
import type { EmailAudienceFilter, TenantScope } from './types';

const SUPER_ADMIN_ROLE = 'super_admin';

export function isSuperAdmin(context: Pick<GraphQLContext, 'user'>): boolean {
  return context.user?.roles?.includes(SUPER_ADMIN_ROLE) ?? false;
}

/**
 * Non-super-admins always work in their own organisation; asking for another one (or all of
 * them) is an error. A super admin picks one organisation, all of them, or defaults to their
 * request tenant.
 */
export function resolveTenantScope(
  context: Pick<GraphQLContext, 'user' | 'tenant'>,
  filter: Pick<EmailAudienceFilter, 'tenantId' | 'allTenants'>
): TenantScope {
  const user = context.user;
  if (!user) throw new AuthenticationError('Authentication required');

  if (!isSuperAdmin(context)) {
    const otherTenant = filter.tenantId && filter.tenantId !== user.tenantId;
    if (otherTenant || filter.allTenants) {
      throw new AuthorizationError('super_admin (only super admins can email other organisations)');
    }
    return { tenantId: user.tenantId };
  }

  if (filter.allTenants) return { tenantId: null };
  const tenantId = filter.tenantId || context.tenant?.id || user.tenantId;
  if (!tenantId) throw new ValidationError('Choose an organisation to email.');
  return { tenantId };
}
