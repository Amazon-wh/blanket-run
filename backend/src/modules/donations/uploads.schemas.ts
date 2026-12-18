import { z } from 'zod';
import { ALLOWED_UPLOAD_MIME_TYPES } from './uploads.types';

export const MAX_UPLOAD_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MiB

export const createUploadUrlSchema = z
  .object({
    contentType: z.enum(ALLOWED_UPLOAD_MIME_TYPES),
    fileSizeBytes: z
      .number()
      .int('fileSizeBytes must be an integer')
      .min(1, 'fileSizeBytes must be at least 1 byte')
      .max(
        MAX_UPLOAD_FILE_SIZE_BYTES,
        `fileSizeBytes must not exceed ${MAX_UPLOAD_FILE_SIZE_BYTES} bytes`,
      ),
  })
  .strict();
