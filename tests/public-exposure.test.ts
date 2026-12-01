import { rallyQueries } from '../src/graphql/resolvers/queries/rally';
import { storyQueries } from '../src/graphql/resolvers/queries/story';
import { contentQueries } from '../src/graphql/resolvers/queries/content';
import { newsQueries } from '../src/graphql/resolvers/queries/news';
import { merchQueries } from '../src/graphql/resolvers/queries/merch';
import { partnershipQueries } from '../src/graphql/resolvers/queries/partnership';
import { publicFieldGuards } from '../src/graphql/resolvers/public-field-guards';

const emptyPage = { rallies: [], stories: [] };
function model(extra: any = {}) {
  return {
    findMany: jest.fn().mockResolvedValue([]),
    findFirst: jest.fn().mockResolvedValue(null),
    findUnique: jest.fn().mockResolvedValue(null),
    count: jest.fn().mockResolvedValue(0),
    ...extra,
  };
}
function ctx(opts: { user?: any; tenant?: any } = {}) {
  return {
    prisma: {
      rally: model(), story: model(), content: model(), newsArticle: model(),
      merchProduct: model(), parkPartnership: model(), tenant: model(),
    },
    user: opts.user,
    tenant: 'tenant' in opts ? opts.tenant : { id: 't1' },
  } as any;
}
const staff = { id: 'u', tenantId: 't1', roles: ['admin'], permissions: [] };

describe('staff emails are not exposed publicly', () => {
  it('getRallies selects no email on createdBy/updatedBy', async () => {
    const c = ctx();
    await rallyQueries.getRallies(null, {}, c);
    const inc = c.prisma.rally.findMany.mock.calls[0][0].include;
    expect(inc.createdBy.select.email).toBeUndefined();
    expect(inc.updatedBy.select.email).toBeUndefined();
  });
  it('getRally selects no email', async () => {
    const c = ctx();
    c.prisma.rally.findFirst.mockResolvedValue({ id: 'r' });
    await rallyQueries.getRally(null, { slug: 's' }, c);
    const inc = c.prisma.rally.findFirst.mock.calls[0][0].include;
    expect(inc.createdBy.select.email).toBeUndefined();
    expect(inc.updatedBy.select.email).toBeUndefined();
  });
  it('getStories selects no email', async () => {
    const c = ctx();
    await storyQueries.getStories(null, {}, c);
    expect(c.prisma.story.findMany.mock.calls[0][0].include.createdBy.select.email).toBeUndefined();
  });
});

describe('anonymous callers only see published data', () => {
  it('getStories forces PUBLISHED even if DRAFT is requested', async () => {
    const c = ctx();
    await storyQueries.getStories(null, { status: 'DRAFT' }, c);
    expect(c.prisma.story.findMany.mock.calls[0][0].where.status).toBe('PUBLISHED');
  });
  it('getStories keeps the status filter for staff', async () => {
    const c = ctx({ user: staff });
    await storyQueries.getStories(null, { status: 'DRAFT' }, c);
    expect(c.prisma.story.findMany.mock.calls[0][0].where.status).toBe('DRAFT');
  });
  it('getContent forces PUBLISHED and the request tenant for anonymous callers', async () => {
    const c = ctx();
    await contentQueries.getContent(null, { status: 'DRAFT' }, c);
    expect(c.prisma.content.findMany.mock.calls[0][0].where).toMatchObject({ status: 'PUBLISHED', tenantId: 't1' });
  });
  it('getContentById hides non-published content from anonymous callers', async () => {
    const c = ctx();
    c.prisma.content.findFirst.mockResolvedValue(null);
    await expect(contentQueries.getContentById(null, { id: 'x' }, c)).rejects.toThrow();
    expect(c.prisma.content.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'x', status: 'PUBLISHED' });
  });
  it('getNewsArticles forces PUBLISHED for anonymous callers', async () => {
    const c = ctx();
    await newsQueries.getNewsArticles(null, { status: 'DRAFT' }, c);
    expect(c.prisma.newsArticle.findMany.mock.calls[0][0].where.status).toBe('PUBLISHED');
  });
  it('getNewsArticleById returns null for a draft when anonymous', async () => {
    const c = ctx();
    c.prisma.newsArticle.findFirst.mockResolvedValue(null);
    expect(await newsQueries.getNewsArticleById(null, { id: 'n' }, c)).toBeNull();
    expect(c.prisma.newsArticle.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'n', status: 'PUBLISHED' });
  });
  it('getMerchProducts forces ACTIVE for anonymous callers', async () => {
    const c = ctx();
    await merchQueries.getMerchProducts(null, { status: 'DRAFT' }, c);
    expect(c.prisma.merchProduct.findMany.mock.calls[0][0].where.status).toBe('ACTIVE');
  });
  it('getMerchProductById hides a draft product from anonymous callers', async () => {
    const c = ctx();
    c.prisma.merchProduct.findUnique.mockResolvedValue({ id: 'p', status: 'DRAFT', deletedAt: null, name: { en: 'a' }, productVariants: [] });
    expect(await merchQueries.getMerchProductById(null, { id: 'p' }, c)).toBeNull();
  });
  it('getMerchProductById still opens a sold-out product from a shared link', async () => {
    const c = ctx();
    c.prisma.merchProduct.findUnique.mockResolvedValue({ id: 'p', status: 'OUT_OF_STOCK', deletedAt: null, name: { en: 'a' }, productVariants: [] });
    expect(await merchQueries.getMerchProductById(null, { id: 'p' }, c)).not.toBeNull();
  });
});

describe('internal fields are hidden from anonymous callers', () => {
  const g: any = publicFieldGuards;
  it.each([
    ['MerchProduct', 'costPrice'], ['MerchProduct', 'minStock'], ['MerchProduct', 'maxStock'],
    ['ParkPartnership', 'contactPerson'], ['ParkPartnership', 'contactEmail'], ['ParkPartnership', 'contactPhone'],
  ])('%s.%s is null when anonymous and the value for staff', (type, field) => {
    const parent = { [field]: 'v' };
    expect(g[type][field](parent, {}, { user: undefined })).toBeNull();
    expect(g[type][field](parent, {}, { user: staff })).toBe('v');
  });
});

describe('public queries return nothing when no tenant was resolved', () => {
  it('rallies, stories and partnerships', async () => {
    const c = ctx({ tenant: undefined });
    const rallies = await rallyQueries.getRallies(null, {}, c);
    expect(rallies.rallies).toEqual([]);
    expect(c.prisma.rally.findMany).not.toHaveBeenCalled();
    const stories = await storyQueries.getStories(null, {}, c);
    expect(stories.stories).toEqual([]);
    await expect(rallyQueries.getRally(null, { slug: 's' }, c)).rejects.toThrow('Rally not found');
    await expect(storyQueries.getStory(null, { slug: 's' }, c)).rejects.toThrow('Story not found');
    expect(await partnershipQueries.getParkPartnerships(null, {}, c)).toEqual([]);
    expect(c.prisma.story.findMany).not.toHaveBeenCalled();
    expect(c.prisma.parkPartnership.findMany).not.toHaveBeenCalled();
    expect(emptyPage).toBeDefined();
  });
});

describe('news queries are tenant scoped', () => {
  const c0 = () => {
    const c = ctx();
    c.prisma.newsCategory = model();
    return c;
  };
  it('anonymous callers are confined to the request tenant and published articles', async () => {
    const c = c0();
    await newsQueries.getNewsArticles(null, {}, c);
    expect(c.prisma.newsArticle.findMany.mock.calls[0][0].where).toMatchObject({ tenantId: 't1', status: 'PUBLISHED' });
    await newsQueries.getNewsArticleById(null, { id: 'n' }, c);
    expect(c.prisma.newsArticle.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'n', tenantId: 't1' });
  });
  it('a tenant admin is confined to their tenant, a super admin is not', async () => {
    const admin = { ...ctx({ user: staff }), tenant: undefined } as any;
    admin.prisma.newsCategory = model();
    await newsQueries.getNewsArticles(null, {}, admin);
    expect(admin.prisma.newsArticle.findMany.mock.calls[0][0].where.tenantId).toBe('t1');
    await newsQueries.getNewsCategories(null, {}, admin);
    expect(admin.prisma.newsCategory.findMany.mock.calls[0][0].where.tenantId).toBe('t1');
    const sup = ctx({ user: { ...staff, roles: ['super_admin'] } });
    sup.prisma.newsCategory = model();
    await newsQueries.getNewsCategories(null, {}, sup);
    expect(sup.prisma.newsCategory.findMany.mock.calls[0][0].where.tenantId).toBeUndefined();
  });
  it('returns nothing when no tenant can be resolved', async () => {
    const c = ctx({ tenant: undefined });
    c.prisma.newsCategory = model();
    expect(await newsQueries.getNewsArticles(null, {}, c)).toEqual([]);
    expect(await newsQueries.getNewsArticleById(null, { id: 'n' }, c)).toBeNull();
    expect(await newsQueries.getNewsCategories(null, {}, c)).toEqual([]);
    expect(await newsQueries.getNewsCategoryById(null, { id: 'k' }, c)).toBeNull();
    expect(c.prisma.newsArticle.findMany).not.toHaveBeenCalled();
    expect(c.prisma.newsCategory.findMany).not.toHaveBeenCalled();
  });
  it('category by id is scoped', async () => {
    const c = c0();
    await newsQueries.getNewsCategoryById(null, { id: 'k' }, c);
    expect(c.prisma.newsCategory.findFirst.mock.calls[0][0].where).toEqual({ id: 'k', tenantId: 't1' });
  });
});

describe('getPartnershipStats', () => {
  it('uses valid PartnershipStatus values and no rallyId column', async () => {
    const c = ctx();
    c.prisma.parkPartnership.groupBy = jest.fn().mockResolvedValue([{ country: 'MN' }]);
    c.prisma.parkPartnership.count.mockResolvedValue(2);
    const res = await partnershipQueries.getPartnershipStats(null, { rallyId: 'r1' }, c);
    const calls = c.prisma.parkPartnership.count.mock.calls.map((x: any) => x[0].where);
    const statuses = calls.map((w: any) => w.status).filter(Boolean);
    expect(statuses.sort()).toEqual(['ACTIVE', 'COMPLETED', 'PROPOSED']);
    for (const w of calls) expect(w).not.toHaveProperty('rallyId');
    expect(res).toMatchObject({ totalPartnerships: 2, uniqueCountryCount: 1 });
  });
  it('returns zeros without a tenant', async () => {
    const c = ctx({ tenant: undefined });
    const res = await partnershipQueries.getPartnershipStats(null, {}, c);
    expect(res.totalPartnerships).toBe(0);
  });
});
