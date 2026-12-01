import { Prisma } from '@prisma/client';
import { withJsonNulls } from '../src/utils/prisma-json';

describe('withJsonNulls', () => {
  it('turns null in an optional JSON column into DbNull', () => {
    const out = withJsonNulls('MerchProduct', { images: null, options: null });
    expect(out.images).toBe(Prisma.DbNull);
    expect(out.options).toBe(Prisma.DbNull);
  });

  it('leaves non-JSON columns, real values and undefined alone', () => {
    const images = ['a.jpg'];
    const out = withJsonNulls('MerchProduct', { images, slug: null, metaTitle: undefined });
    expect(out.images).toBe(images);
    expect(out.slug).toBeNull();
    expect(out.metaTitle).toBeUndefined();
  });

  it('does not change the object it was given', () => {
    const input = { acceptanceTerms: null };
    withJsonNulls('Rally', input);
    expect(input.acceptanceTerms).toBeNull();
  });
});
