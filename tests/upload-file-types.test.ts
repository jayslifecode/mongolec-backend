// A plain function, not jest.fn(): the jest config resets mock implementations per test.
const mockSignCalls: unknown[][] = [];
jest.mock('../src/libs/file-storage', () => ({
  getPresignedUploadUrl: async (fileType: string, size?: number) => {
    mockSignCalls.push([fileType, size]);
    return {
    uploadUrl: `https://upload.example/${fileType}`,
    fileUrl: 'https://files.example/uploads/x',
    };
  },
}));

import { uploadResolvers } from '../src/graphql/resolvers/mutations/upload';
import { AppError } from '../src/types';

// Upload links are only handed out for files the sites can show: common web images and
// MP4/WebM video. Anything else (HTML, SVG with scripts, PDFs, executables) is refused.
const createLink = uploadResolvers.Mutation.createPresignedUploadUrl;
const signedIn = { user: { id: 'u1', roles: ['admin'], permissions: ['media:create'] } } as any;

describe('createPresignedUploadUrl file types', () => {
  it.each(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'video/mp4', 'video/webm'])(
    'hands out a link for %s',
    async fileType => {
      await expect(createLink(null, { fileType }, signedIn)).resolves.toHaveProperty('uploadUrl');
    }
  );

  it.each(['text/html', 'image/svg+xml', 'application/pdf', 'application/x-msdownload', 'video/quicktime', 'IMAGE/JPEG '])(
    'refuses %s with a clear message',
    async fileType => {
      await expect(createLink(null, { fileType }, signedIn)).rejects.toThrow(AppError);
      await expect(createLink(null, { fileType }, signedIn)).rejects.toThrow(/images.*MP4/i);
    }
  );

  it('still refuses logged-out callers', async () => {
    await expect(createLink(null, { fileType: 'image/jpeg' }, { user: null } as any)).rejects.toThrow(
      /Authentication required/
    );
  });
});

describe('createPresignedUploadUrl authorization and size', () => {
  const MB = 1024 * 1024;

  it('refuses a signed-in user without any staff permission', async () => {
    const plain = { user: { id: 'u2', roles: ['user'], permissions: [] } } as any;
    await expect(createLink(null, { fileType: 'image/jpeg' }, plain)).rejects.toThrow(/Permission required/);
  });

  it('accepts any of the staff content permissions and super admins', async () => {
    const merch = { user: { id: 'u3', roles: [], permissions: ['merch:create'] } } as any;
    const sup = { user: { id: 'u4', roles: ['super_admin'], permissions: [] } } as any;
    await expect(createLink(null, { fileType: 'image/png' }, merch)).resolves.toBeDefined();
    await expect(createLink(null, { fileType: 'image/png' }, sup)).resolves.toBeDefined();
  });

  it.each([
    ['image/jpeg', 10 * MB + 1],
    ['video/mp4', 200 * MB + 1],
    ['image/jpeg', 0],
    ['image/jpeg', -5],
    ['image/jpeg', 1.5],
  ])('refuses %s of %p bytes', async (fileType, size) => {
    await expect(createLink(null, { fileType, size } as any, signedIn)).rejects.toThrow(/size/i);
  });

  it('signs the declared size, and still works without one', async () => {
    mockSignCalls.length = 0;
    await createLink(null, { fileType: 'video/mp4', size: 150 * MB } as any, signedIn);
    await createLink(null, { fileType: 'image/png' }, signedIn);
    expect(mockSignCalls).toEqual([
      ['video/mp4', 150 * MB],
      ['image/png', undefined],
    ]);
  });
});
