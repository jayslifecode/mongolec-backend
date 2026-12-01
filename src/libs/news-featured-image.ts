import type { GraphQLContext } from '@/types';

/**
 * The GraphQL API treats a news article's featured image as a URL string, but the database
 * stores it as a link to a Media row (`featuredImageId`). These helpers translate both ways,
 * so the admin can keep sending the uploaded image's URL.
 */

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
};

function describeUrl(url: string): { filename: string; path: string; mimeType: string } {
  let pathname = url;
  try {
    pathname = new URL(url).pathname;
  } catch {
    // Not an absolute URL: use it as the path as-is.
  }
  const filename = decodeURIComponent(pathname.split('/').filter(Boolean).pop() ?? 'image');
  const extension = filename.split('.').pop()?.toLowerCase() ?? '';
  return { filename, path: pathname, mimeType: MIME_BY_EXTENSION[extension] ?? 'application/octet-stream' };
}

/**
 * Media id for an image URL: the existing Media row with that URL in the organisation, or a
 * new one (the file itself was already uploaded to storage by the admin). Empty → null.
 */
export async function featuredImageIdFor(
  context: GraphQLContext,
  url: string | null | undefined,
  tenantId: string
): Promise<string | null> {
  const trimmed = url?.trim();
  if (!trimmed) return null;

  const existing = await context.prisma.media.findFirst({
    where: { url: trimmed, tenantId, deletedAt: null },
    select: { id: true },
  });
  if (existing) return existing.id;

  const { filename, path, mimeType } = describeUrl(trimmed);
  const created = await context.prisma.media.create({
    data: {
      url: trimmed,
      filename,
      originalName: filename,
      path,
      mimeType,
      size: 0, // unknown: the browser uploaded the file straight to storage
      tenantId,
      uploadedById: context.user!.id,
    },
    select: { id: true },
  });
  return created.id;
}

/** `NewsArticle.featuredImage` returns the image URL whether or not the relation was loaded. */
export const NewsArticleFields = {
  featuredImage: async (
    parent: { featuredImage?: { url?: string } | string | null; featuredImageId?: string | null },
    _args: unknown,
    context: GraphQLContext
  ): Promise<string | null> => {
    if (typeof parent.featuredImage === 'string') return parent.featuredImage;
    if (parent.featuredImage?.url) return parent.featuredImage.url;
    if (!parent.featuredImageId) return null;
    const media = await context.prisma.media.findUnique({
      where: { id: parent.featuredImageId },
      select: { url: true },
    });
    return media?.url ?? null;
  },
};
