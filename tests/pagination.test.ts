import { clampLimit, maxLimitFor, safeOrderBy, safeDirection } from '../src/utils/pagination';
import { rallyQueries } from '../src/graphql/resolvers/queries/rally';
import { storyQueries } from '../src/graphql/resolvers/queries/story';
import { nominationQueries } from '../src/graphql/resolvers/queries/nomination';

describe('pagination helpers', () => {
  it('caps and sanitises limits', () => {
    expect(clampLimit(1000)).toBe(100);
    expect(clampLimit(50)).toBe(50);
    expect(clampLimit(-1)).toBe(20);
    expect(clampLimit(2.5)).toBe(20);
    expect(clampLimit(undefined, 10)).toBe(10);
  });
  it('allow-lists sort fields', () => {
    expect(safeOrderBy('password', ['createdAt'], 'createdAt')).toBe('createdAt');
    expect(safeOrderBy('createdAt', ['createdAt'], 'x')).toBe('createdAt');
    expect(safeDirection('asc')).toBe('asc');
    expect(safeDirection('bogus')).toBe('desc');
  });
});

describe('list queries apply the caps', () => {
  const ctx = () =>
    ({
      prisma: {
        rally: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
        story: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
      },
      tenant: { id: 't1' },
    }) as any;

  it('getRallies caps limit and ignores an unknown orderBy', async () => {
    const c = ctx();
    await rallyQueries.getRallies(null, { limit: 100000, orderBy: 'tenant' }, c);
    const arg = c.prisma.rally.findMany.mock.calls[0][0];
    expect(arg.take).toBe(100);
    expect(arg.orderBy).toEqual({ createdAt: 'desc' });
  });
  it('getStories caps limit and orderBy', async () => {
    const c = ctx();
    await storyQueries.getStories(null, { limit: 5000, orderBy: 'content' }, c);
    const arg = c.prisma.story.findMany.mock.calls[0][0];
    expect(arg.take).toBe(100);
    expect(arg.orderBy).toEqual({ createdAt: 'desc' });
  });
  it('signed-in staff may load up to 1000 rows (the admin loads whole lists), visitors 100', async () => {
    expect(maxLimitFor({ user: { id: 'u' } })).toBe(1000);
    expect(maxLimitFor({ user: undefined })).toBe(100);
    const c = { ...ctx(), user: { id: 'u', tenantId: 't1', roles: ['admin'], permissions: [] } } as any;
    await rallyQueries.getRallies(null, { limit: 1000 }, c);
    expect(c.prisma.rally.findMany.mock.calls[0][0].take).toBe(1000);
    await storyQueries.getStories(null, { limit: 500 }, c);
    expect(c.prisma.story.findMany.mock.calls[0][0].take).toBe(500);
  });
  it('checkHasNominated requires a signed-in manager', async () => {
    await expect(
      nominationQueries.checkHasNominated(null, { email: 'a@b.c' }, { prisma: {}, tenant: { id: 't1' } } as any)
    ).rejects.toThrow();
  });
});
