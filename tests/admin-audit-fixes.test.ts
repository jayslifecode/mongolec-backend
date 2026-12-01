import { Prisma } from '@prisma/client';
import { partnershipMutations } from '../src/graphql/resolvers/mutations/partnership';
import { nominationMutations } from '../src/graphql/resolvers/mutations/nomination';
import { newsMutations } from '../src/graphql/resolvers/mutations/news';
import { teamMutations } from '../src/graphql/resolvers/mutations/team';
import { AuthorizationError } from '../src/utils/errors';

// Bugs found by checking every admin save button against the live API (2026-12-01).

function staff(roles: string[] = ['admin'], permissions: string[] = ['content:create', 'content:update', 'content:delete']) {
  return { id: 'user-1', tenantId: 'tenant-mec', roles, permissions };
}

describe('park partners', () => {
  function context() {
    return {
      tenant: { id: 'tenant-rfr' },
      user: staff(),
      prisma: {
        parkPartnership: {
          create: jest.fn().mockResolvedValue({ id: 'pp-1' }),
          findFirst: jest.fn().mockResolvedValue({ id: 'pp-1' }),
          update: jest.fn().mockResolvedValue({ id: 'pp-1' }),
        },
      },
    } as any;
  }

  it('create only writes real columns: no rally include, no partnershipStatus, cleared JSON as DbNull', async () => {
    const ctx = context();
    await partnershipMutations.createParkPartnership(
      null,
      { data: { parkName: { en: 'Hustai' }, country: 'MN', location: { en: 'Tuv' }, partnershipType: [], areaSize: null, keyChallenges: null } },
      ctx
    );
    const call = ctx.prisma.parkPartnership.create.mock.calls[0][0];
    expect(call.include).toBeUndefined();
    expect(call.data).not.toHaveProperty('partnershipStatus');
    expect(call.data.tenantId).toBe('tenant-rfr');
    expect(call.data.areaSize).toBe(Prisma.DbNull);
    expect(call.data.keyChallenges).toBe(Prisma.DbNull);
  });

  it('update does not include a rally relation and maps cleared JSON to DbNull', async () => {
    const ctx = context();
    await partnershipMutations.updateParkPartnership(null, { id: 'pp-1', data: { photos: null, country: 'MN' } }, ctx);
    const call = ctx.prisma.parkPartnership.update.mock.calls[0][0];
    expect(call.include).toBeUndefined();
    expect(call.data.photos).toBe(Prisma.DbNull);
  });

  it('status change writes the status column', async () => {
    const ctx = context();
    await partnershipMutations.changePartnershipStatus(null, { id: 'pp-1', status: 'COMPLETED' }, ctx);
    const call = ctx.prisma.parkPartnership.update.mock.calls[0][0];
    expect(call.data).toEqual({ status: 'COMPLETED' });
    expect(call.include).toBeUndefined();
  });
});

describe('nominations', () => {
  it('approve does not ask for a rally relation the model does not have', async () => {
    const ctx = {
      tenant: { id: 'tenant-rfr' },
      user: staff(['admin'], []),
      prisma: {
        parkNomination: {
          findFirst: jest.fn().mockResolvedValue({ id: 'n-1' }),
          update: jest.fn().mockResolvedValue({ id: 'n-1', status: 'APPROVED' }),
        },
      },
    } as any;
    await nominationMutations.approveNomination(null, { id: 'n-1' }, ctx);
    expect(ctx.prisma.parkNomination.findFirst.mock.calls[0][0].include).toBeUndefined();
    expect(ctx.prisma.parkNomination.update.mock.calls[0][0].data.status).toBe('APPROVED');
  });
});

describe('news', () => {
  function context(user = staff()) {
    return {
      tenant: { id: 'tenant-mec' },
      user,
      prisma: {
        newsArticle: {
          create: jest.fn().mockResolvedValue({ id: 'a-1' }),
          findFirst: jest.fn().mockResolvedValue({ id: 'a-1', status: 'DRAFT', tenantId: 'tenant-mec' }),
          findUnique: jest.fn().mockResolvedValue({ id: 'a-1', status: 'DRAFT', tenantId: 'tenant-mec' }),
          update: jest.fn().mockResolvedValue({ id: 'a-1' }),
          delete: jest.fn().mockResolvedValue({ id: 'a-1' }),
          count: jest.fn().mockResolvedValue(0),
        },
        newsCategory: {
          create: jest.fn().mockResolvedValue({ id: 'c-1' }),
          findFirst: jest.fn().mockResolvedValue({ id: 'c-1', tenantId: 'tenant-mec' }),
          update: jest.fn().mockResolvedValue({ id: 'c-1' }),
          delete: jest.fn().mockResolvedValue({ id: 'c-1' }),
        },
      },
    } as any;
  }
  const article = { title: { en: 'Hello' }, content: {}, priority: 'normal', status: 'draft' };

  it('create stores status and priority in the uppercase the database enums use', async () => {
    const ctx = context();
    await newsMutations.createNewsArticle(null, { input: article }, ctx);
    const data = ctx.prisma.newsArticle.create.mock.calls[0][0].data;
    expect(data.status).toBe('DRAFT');
    expect(data.priority).toBe('NORMAL');
  });

  it('create rejects an unknown status with a readable message', async () => {
    const ctx = context();
    await expect(
      newsMutations.createNewsArticle(null, { input: { ...article, status: 'live' } }, ctx)
    ).rejects.toThrow(/status/i);
    expect(ctx.prisma.newsArticle.create).not.toHaveBeenCalled();
  });

  it('update uppercases status too', async () => {
    const ctx = context();
    await newsMutations.updateNewsArticle(null, { id: 'a-1', input: { status: 'published' } }, ctx);
    expect(ctx.prisma.newsArticle.update.mock.calls[0][0].data.status).toBe('PUBLISHED');
  });

  it('staff without content permissions cannot write news', async () => {
    const ctx = context(staff(['rider'], []));
    await expect(newsMutations.createNewsArticle(null, { input: article }, ctx)).rejects.toBeInstanceOf(AuthorizationError);
    expect(ctx.prisma.newsArticle.create).not.toHaveBeenCalled();
  });

  it('update and delete only find articles in the request organisation', async () => {
    const ctx = context();
    ctx.prisma.newsArticle.findFirst.mockResolvedValue(null);
    await expect(newsMutations.updateNewsArticle(null, { id: 'other-org', input: { status: 'DRAFT' } }, ctx)).rejects.toThrow(/not found/i);
    await expect(newsMutations.deleteNewsArticle(null, { id: 'other-org' }, ctx)).rejects.toThrow(/not found/i);
    expect(ctx.prisma.newsArticle.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'other-org', tenantId: 'tenant-mec' });
    expect(ctx.prisma.newsArticle.update).not.toHaveBeenCalled();
    expect(ctx.prisma.newsArticle.delete).not.toHaveBeenCalled();
  });

  it('deleting a category that still has articles reports the reason instead of returning false', async () => {
    const ctx = context();
    ctx.prisma.newsArticle.count.mockResolvedValue(2);
    await expect(newsMutations.deleteNewsCategory(null, { id: 'c-1' }, ctx)).rejects.toThrow(/existing articles/);
    expect(ctx.prisma.newsCategory.delete).not.toHaveBeenCalled();
  });
});

describe('contact message status', () => {
  it('a super admin can change the status of another organisation\'s message, like the list shows', async () => {
    const ctx = {
      tenant: { id: 'tenant-rfr' },
      user: staff(['super_admin'], ['content:update']),
      prisma: {
        contactMessage: {
          findFirst: jest.fn().mockResolvedValue({ id: 'm-1', tenantId: 'tenant-rfr' }),
          update: jest.fn().mockResolvedValue({ id: 'm-1', status: 'READ' }),
        },
      },
    } as any;
    await teamMutations.changeContactMessageStatus(null, { id: 'm-1', status: 'READ' }, ctx);
    expect(ctx.prisma.contactMessage.findFirst.mock.calls[0][0].where).toEqual({ id: 'm-1' });
  });

  it('a tenant admin is still limited to their own organisation', async () => {
    const ctx = {
      tenant: { id: 'tenant-mec' },
      user: staff(['admin'], ['content:update']),
      prisma: {
        contactMessage: {
          findFirst: jest.fn().mockResolvedValue({ id: 'm-1' }),
          update: jest.fn().mockResolvedValue({ id: 'm-1' }),
        },
      },
    } as any;
    await teamMutations.changeContactMessageStatus(null, { id: 'm-1', status: 'READ' }, ctx);
    expect(ctx.prisma.contactMessage.findFirst.mock.calls[0][0].where).toEqual({ id: 'm-1', tenantId: 'tenant-mec' });
  });
});

describe('clearing an optional JSON section saves instead of failing', () => {
  it('a rally saved with empty acceptance terms stores SQL NULL', async () => {
    const { rallyMutations } = await import('../src/graphql/resolvers/mutations/rally');
    const ctx = {
      user: { id: 'u1', tenantId: 't1', roles: ['admin'], permissions: ['rally:create', 'rally:update'] },
      tenant: { id: 't1' },
      prisma: {
        rally: {
          findUnique: jest.fn().mockResolvedValue(null),
          findFirst: jest.fn().mockResolvedValue({ id: 'r1', slug: 'test', tenantId: 't1', startDate: new Date('2030-08-01'), endDate: new Date('2030-08-10') }),
          create: jest.fn(async ({ data }: any) => ({ id: 'r1', ...data })),
          update: jest.fn(async ({ data }: any) => ({ id: 'r1', ...data })),
        },
      },
    } as any;
    const input = {
      title: { en: 'Test' }, slug: 'test', description: { en: '' }, location: { en: '' }, duration: 5,
      targetAudience: { en: '' }, impactOverview: { en: '' }, conservationActivities: { en: '' },
      rangerPartnerships: { en: '' }, startDate: '2030-08-01T00:00:00.000Z', endDate: '2030-08-10T00:00:00.000Z',
      acceptanceTerms: null,
    };
    await rallyMutations.createRally(null, { data: input }, ctx);
    expect(ctx.prisma.rally.create.mock.calls[0][0].data.acceptanceTerms).toBe(Prisma.DbNull);
    await rallyMutations.updateRally(null, { id: 'r1', data: { acceptanceTerms: null } }, ctx);
    expect(ctx.prisma.rally.update.mock.calls[0][0].data.acceptanceTerms).toBe(Prisma.DbNull);
  });

  it('a product saved without a gallery or options stores SQL NULL', async () => {
    const { merchMutations } = await import('../src/graphql/resolvers/mutations/merch');
    const ctx = {
      prisma: {
        merchProduct: {
          create: jest.fn().mockResolvedValue({ id: 'p1', productVariants: [] }),
          update: jest.fn().mockResolvedValue({ id: 'p1', productVariants: [] }),
          findUnique: jest.fn().mockResolvedValue({ id: 'p1', status: 'DRAFT' }),
          findFirst: jest.fn().mockResolvedValue({ id: 'p1', status: 'DRAFT', tenantId: 'tenant-1' }),
        },
        $transaction: jest.fn(async (fn: any) => fn(ctx.prisma)),
      },
      user: { id: 'a', permissions: ['merch:create', 'merch:update'], tenantId: 'tenant-1' },
      tenant: { id: 'tenant-1' },
    } as any;
    await merchMutations.createMerchProduct(
      {},
      { input: { name: { en: 'X' }, slug: 'x', price: 10, status: 'DRAFT', images: null, options: null } } as any,
      ctx
    );
    const created = ctx.prisma.merchProduct.create.mock.calls[0][0].data;
    expect(created.images).toBe(Prisma.DbNull);
    expect(created.options).toBe(Prisma.DbNull);
    await merchMutations.updateMerchProduct({}, { id: 'p1', input: { images: null } } as any, ctx);
    expect(ctx.prisma.merchProduct.update.mock.calls[0][0].data.images).toBe(Prisma.DbNull);
  });
});

describe('news article author and featured image', () => {
  function context(media: { id: string; url: string } | null = null) {
    return {
      tenant: { id: 'tenant-mec' },
      user: { id: 'user-9', tenantId: 'tenant-mec', roles: ['admin'], permissions: ['content:create', 'content:update'] },
      prisma: {
        newsArticle: {
          create: jest.fn().mockResolvedValue({ id: 'a-1' }),
          findFirst: jest.fn().mockResolvedValue({ id: 'a-1', status: 'DRAFT', tenantId: 'tenant-mec' }),
          update: jest.fn().mockResolvedValue({ id: 'a-1' }),
        },
        media: {
          findFirst: jest.fn().mockResolvedValue(media),
          create: jest.fn().mockResolvedValue({ id: 'media-new' }),
          findUnique: jest.fn().mockResolvedValue({ url: 'https://cdn.example/stored.jpg' }),
        },
      },
    } as any;
  }
  const article = { title: { en: 'Hello' }, content: {}, priority: 'NORMAL', status: 'DRAFT' };

  it('create records who wrote it (createdById is required)', async () => {
    const ctx = context();
    await newsMutations.createNewsArticle(null, { input: article }, ctx);
    expect(ctx.prisma.newsArticle.create.mock.calls[0][0].data.createdById).toBe('user-9');
  });

  it('create links an existing media row for the featured image URL instead of writing a string', async () => {
    const ctx = context({ id: 'media-1', url: 'https://cdn.example/a.jpg' });
    await newsMutations.createNewsArticle(null, { input: { ...article, featuredImage: 'https://cdn.example/a.jpg' } }, ctx);
    const data = ctx.prisma.newsArticle.create.mock.calls[0][0].data;
    expect(data).not.toHaveProperty('featuredImage');
    expect(data.featuredImageId).toBe('media-1');
    expect(ctx.prisma.media.findFirst.mock.calls[0][0].where).toMatchObject({ url: 'https://cdn.example/a.jpg', tenantId: 'tenant-mec' });
  });

  it('create registers an uploaded image as media when it is not known yet', async () => {
    const ctx = context(null);
    await newsMutations.createNewsArticle(null, { input: { ...article, featuredImage: 'https://cdn.example/uploads/b.webp' } }, ctx);
    const media = ctx.prisma.media.create.mock.calls[0][0].data;
    expect(media).toMatchObject({ url: 'https://cdn.example/uploads/b.webp', filename: 'b.webp', mimeType: 'image/webp', tenantId: 'tenant-mec', uploadedById: 'user-9' });
    expect(ctx.prisma.newsArticle.create.mock.calls[0][0].data.featuredImageId).toBe('media-new');
  });

  it('update records the editor and clears the image when the field is emptied', async () => {
    const ctx = context();
    await newsMutations.updateNewsArticle(null, { id: 'a-1', input: { featuredImage: '' } }, ctx);
    const data = ctx.prisma.newsArticle.update.mock.calls[0][0].data;
    expect(data.updatedById).toBe('user-9');
    expect(data.featuredImageId).toBeNull();
    expect(data).not.toHaveProperty('featuredImage');
  });

  it('refuses to write news when no organisation can be worked out', async () => {
    const ctx = context();
    ctx.tenant = undefined;
    ctx.user.tenantId = undefined;
    await expect(newsMutations.createNewsArticle(null, { input: article }, ctx)).rejects.toThrow(/organisation|tenant/i);
  });

  it('reads the featured image back as its URL', async () => {
    const { NewsArticleFields } = await import('../src/libs/news-featured-image');
    const ctx = context();
    expect(await NewsArticleFields.featuredImage({ featuredImage: { url: 'https://cdn.example/x.jpg' } }, {}, ctx)).toBe('https://cdn.example/x.jpg');
    expect(await NewsArticleFields.featuredImage({ featuredImageId: 'media-1' }, {}, ctx)).toBe('https://cdn.example/stored.jpg');
    expect(await NewsArticleFields.featuredImage({ featuredImageId: null }, {}, ctx)).toBeNull();
  });
});
