import { tenantScope, writeTenantId, isSuperAdmin } from '../src/utils/tenant-scope';
import { ValidationError } from '../src/utils/errors';

const admin = (extra: any = {}) =>
  ({ user: { id: 'u', tenantId: 'mec', roles: ['admin'] }, tenant: { id: 'mec' }, ...extra }) as any;
const superAdmin = (extra: any = {}) =>
  ({ user: { id: 'u', tenantId: 'mec', roles: ['super_admin'] }, tenant: { id: 'mec' }, ...extra }) as any;

describe('tenant-scope', () => {
  it('confines a tenant admin to the request tenant and ignores a client tenantId', () => {
    expect(tenantScope(admin(), 'other')).toEqual({ tenantId: 'mec' });
  });

  it('falls back to the user tenant when the request has no tenant', () => {
    expect(tenantScope(admin({ tenant: undefined }))).toEqual({ tenantId: 'mec' });
  });

  it('throws for a non-super-admin without any tenant', () => {
    const ctx = { user: { id: 'u', roles: ['admin'] } } as any;
    expect(() => tenantScope(ctx)).toThrow(ValidationError);
  });

  it('gives a super admin no restriction, or the tenant they chose', () => {
    expect(tenantScope(superAdmin())).toEqual({});
    expect(tenantScope(superAdmin(), 'rally')).toEqual({ tenantId: 'rally' });
  });

  it('writeTenantId lets only a super admin override the tenant', () => {
    expect(writeTenantId(admin(), 'other')).toBe('mec');
    expect(writeTenantId(superAdmin(), 'rally')).toBe('rally');
    expect(writeTenantId(superAdmin())).toBe('mec');
  });

  it('isSuperAdmin is false for anonymous callers', () => {
    expect(isSuperAdmin({} as any)).toBe(false);
  });
});
