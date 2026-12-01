import { userMutations } from '../src/graphql/resolvers/mutations/user';

const mockDeleted: string[] = [];
jest.mock('../src/database/redis', () => ({
  redisClient: {
    isHealthy: () => false,
    get: async () => null,
    set: async () => false,
    del: async (key: string) => {
      mockDeleted.push(key);
      return true;
    },
  },
}));

function ctx() {
  const target = { id: 'target', email: 't@x.org', tenantId: 't1', isActive: true, rejectedAt: null };
  return {
    prisma: {
      user: {
        findUnique: jest.fn().mockResolvedValue({ ...target, isActive: false }),
        update: jest.fn().mockResolvedValue({ ...target, password: 'x' }),
      },
    },
    user: { id: 'admin', email: 'a@x.org', tenantId: 't1', roles: ['admin'], permissions: ['user:manage'] },
  } as any;
}

beforeEach(() => {
  mockDeleted.length = 0;
});

describe('user status changes drop the cached auth entry', () => {
  it.each([
    ['approveUser', {}],
    ['rejectUser', { reason: 'no' }],
    ['activateUser', {}],
  ] as const)('%s', async (name, extra) => {
    const c = ctx();
    await (userMutations as any)[name]({}, { userId: 'target', ...extra }, c);
    expect(mockDeleted).toContain('auth:user:target');
  });

  it('deactivateUser', async () => {
    const c = ctx();
    c.prisma.user.findUnique.mockResolvedValue({ id: 'target', tenantId: 't1', isActive: true, email: 't@x.org' });
    await userMutations.deactivateUser({}, { userId: 'target', reason: 'x' }, c);
    expect(mockDeleted).toContain('auth:user:target');
  });
});
