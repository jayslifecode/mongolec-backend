import { getPresignedUploadUrl, PresignedUrlResponse } from '../../../libs/file-storage';
import { AppError, ErrorType, GraphQLContext } from '../../../types';
import { hasPermission } from '../../../utils/permissions';
import { AuthorizationError } from '../../../utils/errors';

const MB = 1024 * 1024;
const MAX_IMAGE_BYTES = 10 * MB;
const MAX_VIDEO_BYTES = 200 * MB;

/** Staff permissions that legitimately upload media; any one of them is enough. */
const UPLOAD_PERMISSIONS = [
  'media:create',
  'content:create',
  'content:update',
  'merch:create',
  'merch:update',
  'rally:create',
  'rally:update',
] as const;

/**
 * File types the sites can show. Upload links are public-read, so anything a browser would
 * run or render as a page (HTML, SVG with scripts) or that nothing displays (PDF, .exe,
 * QuickTime) is refused. Video is MP4 or WebM: MP4 plays everywhere, including iPhones.
 */
export const UPLOADABLE_FILE_TYPES: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'video/mp4',
  'video/webm',
]);

export const uploadResolvers = {
  Mutation: {
    createPresignedUploadUrl: async (
      _: any,
      { fileType, size }: { fileType: string; size?: number | null },
      context: GraphQLContext
    ): Promise<PresignedUrlResponse> => {
      if (!context.user) {
        throw new AppError('Authentication required', ErrorType.AUTHENTICATION_ERROR, 401);
      }
      if (!UPLOAD_PERMISSIONS.some(permission => hasPermission(context.user, permission))) {
        throw new AuthorizationError(UPLOAD_PERMISSIONS[0]);
      }
      if (!fileType) {
        throw new AppError("A 'fileType' argument is required.", ErrorType.VALIDATION_ERROR, 400);
      }
      if (!UPLOADABLE_FILE_TYPES.has(fileType)) {
        throw new AppError(
          'Only images (JPEG, PNG, WebP, GIF, AVIF) and MP4 or WebM videos can be uploaded.',
          ErrorType.VALIDATION_ERROR,
          400
        );
      }
      if (size !== undefined && size !== null) {
        const maxBytes = fileType.startsWith('video/') ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
        if (!Number.isInteger(size) || size < 1 || size > maxBytes) {
          throw new AppError(
            `Invalid file size: it must be between 1 byte and ${maxBytes / MB} MB.`,
            ErrorType.VALIDATION_ERROR,
            400
          );
        }
      }
      return getPresignedUploadUrl(fileType, size ?? undefined);
    },
  },
};
