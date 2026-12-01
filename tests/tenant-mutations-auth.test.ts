import { tenantMutations } from '../src/graphql/resolvers/mutations/tenant';
import { AuthenticationError, AuthorizationError } from '../src/utils/errors';

// Tenants are organisations: creating, renaming or deleting one affects every record under it,
// so only a signed-in super admin may do it.
function buildContext(user?: { roles: string[] }) {
  const prisma = {
    tenant: {
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn().mockResolvedValue({ id: 'tenant-1', slug: 'acme', name: 'Acme' }),
      create: jest.fn().mockResolvedValue({ id: 'tenant-new', slug: 'acme' }),
      update: jest.fn().mockResolvedValue({ id: 'tenant-1', slug: 'acme' }),
      delete: jest.fn().mockResolvedValue({ id: 'tenant-1' }),
    },
  };
  return {
    prisma,
    user: user && { id: 'user-1', tenantId: 'tenant-1', permissions: [], ...user },
  } as any;
}

const createArgs = { input: { name: 'Acme', slug: 'acme' } };
const updateArgs = { id: 'tenant-1', input: { name: 'Acme 2' } };
const deleteArgs = { id: 'tenant-1' };

describe('tenant mutations require a super admin', () => {
  it.each([
    ['createTenant', createArgs],
    ['updateTenant', updateArgs],
    ['deleteTenant', deleteArgs],
  ] as const)('%s rejects an anonymous caller without touching the database', async (name, args) => {
    const context = buildContext();
    await expect((tenantMutations as any)[name](null, args, context)).rejects.toBeInstanceOf(
      AuthenticationError
    );
    expect(context.prisma.tenant.create).not.toHaveBeenCalled();
    expect(context.prisma.tenant.update).not.toHaveBeenCalled();
    expect(context.prisma.tenant.delete).not.toHaveBeenCalled();
  });

  it.each([
    ['createTenant', createArgs],
    ['updateTenant', updateArgs],
    ['deleteTenant', deleteArgs],
  ] as const)('%s rejects a tenant admin who is not a super admin', async (name, args) => {
    const context = buildContext({ roles: ['admin'] });
    await expect((tenantMutations as any)[name](null, args, context)).rejects.toBeInstanceOf(
      AuthorizationError
    );
    expect(context.prisma.tenant.create).not.toHaveBeenCalled();
    expect(context.prisma.tenant.update).not.toHaveBeenCalled();
    expect(context.prisma.tenant.delete).not.toHaveBeenCalled();
  });

  it('createTenant works for a super admin', async () => {
    const context = buildContext({ roles: ['super_admin'] });
    await tenantMutations.createTenant(null, createArgs, context);
    expect(context.prisma.tenant.create).toHaveBeenCalledTimes(1);
  });
});
