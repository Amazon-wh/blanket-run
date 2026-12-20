import { randomUUID } from 'node:crypto';
import {
  GetObjectCommand,
  PutObjectCommand,
  PutObjectTaggingCommand,
  S3ServiceException,
  type S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { getS3Client } from '../../config/aws';
import { getEnv } from '../../config/env';
import type { AuthenticatedUser } from '../../types/common.types';
import { ApiError } from '../../utils/ApiError';
import type {
  AllowedUploadMimeType,
  CreateUploadUrlInput,
  UploadUrlResult,
} from './uploads.types';

export const UPLOAD_URL_EXPIRES_IN_SECONDS = 300;
export const UPLOAD_STATUS_TAG_KEY = 'upload-status';
export const UPLOAD_STATUS_PENDING = 'pending';
export const UPLOAD_STATUS_ATTACHED = 'attached';
export const PENDING_UPLOAD_TAGGING = `${UPLOAD_STATUS_TAG_KEY}=${UPLOAD_STATUS_PENDING}`;

const MIME_TO_EXTENSION: Record<AllowedUploadMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export type PresignPutObjectFn = (
  client: S3Client,
  command: PutObjectCommand,
  options: {
    expiresIn: number;
    signableHeaders?: Set<string>;
    unhoistableHeaders?: Set<string>;
  },
) => Promise<string>;

export interface DonationUploadServiceOptions {
  s3Client?: S3Client;
  bucketName?: string;
  presignPutObject?: PresignPutObjectFn;
  expiresInSeconds?: number;
}

function sanitizeKeySegment(segment: string): string {
  const cleaned = segment.replace(/[^A-Za-z0-9._-]/g, '_');
  return cleaned || 'unknown';
}

export function getDonorUploadPrefix(userId: string): string {
  return `donations/${sanitizeKeySegment(userId)}/`;
}

function isS3NotFoundError(error: unknown): boolean {
  return (
    (error instanceof S3ServiceException &&
      (error.name === 'NoSuchKey' ||
        error.name === 'NotFound' ||
        error.$metadata.httpStatusCode === 404)) ||
    (typeof error === 'object' &&
      error !== null &&
      'name' in error &&
      (error.name === 'NoSuchKey' || error.name === 'NotFound'))
  );
}

export class DonationUploadService {
  private readonly s3Client?: S3Client;
  private readonly bucketName?: string;
  private readonly presignPutObject: PresignPutObjectFn;
  private readonly expiresInSeconds: number;

  constructor(options?: DonationUploadServiceOptions) {
    this.s3Client = options?.s3Client;
    this.bucketName = options?.bucketName;
    this.presignPutObject = options?.presignPutObject ?? getSignedUrl;
    this.expiresInSeconds = options?.expiresInSeconds ?? UPLOAD_URL_EXPIRES_IN_SECONDS;
  }

  private resolveBucket(): string {
    const bucket = this.bucketName ?? getEnv().UPLOAD_BUCKET;
    if (!bucket) {
      throw ApiError.serviceUnavailable('Donation photo upload service is not configured');
    }
    return bucket;
  }

  async createReadLink(objectKey: string): Promise<string> {
    return getSignedUrl(this.s3Client ?? getS3Client(), new GetObjectCommand({
      Bucket: this.resolveBucket(), Key: objectKey, ResponseCacheControl: 'private, no-store',
    }), { expiresIn: 300 });
  }

  async readOverviewImage(objectKey: string): Promise<{ bytes: Uint8Array; format: 'jpeg' | 'png' | 'webp' }> {
    const maxBytes = 3_500_000;
    try {
      const image = await (this.s3Client ?? getS3Client()).send(new GetObjectCommand({
        Bucket: this.resolveBucket(), Key: objectKey, Range: `bytes=0-${maxBytes}`,
      }), { abortSignal: AbortSignal.timeout(4000) });
      const format = image.ContentType === 'image/jpeg' ? 'jpeg'
        : image.ContentType === 'image/png' ? 'png'
        : image.ContentType === 'image/webp' ? 'webp' : null;
      if (format && image.Body && image.ContentLength && image.ContentLength <= maxBytes) {
        const bytes = await image.Body.transformToByteArray();
        return { bytes, format };
      }
      await image.Body?.transformToWebStream().cancel();
    } catch (error) {
      if (!isS3NotFoundError(error)) throw ApiError.serviceUnavailable('Could not read the uploaded photo');
    }
    throw ApiError.badRequest('Attach a complete JPEG, PNG or WebP photo before requesting an overview');
  }

  async createUploadUrl(
    user: AuthenticatedUser,
    input: CreateUploadUrlInput,
  ): Promise<UploadUrlResult> {
    if (user.role !== 'DONOR') {
      throw ApiError.forbidden('Only donors can request donation upload URLs');
    }

    const bucket = this.resolveBucket();
    const extension = MIME_TO_EXTENSION[input.contentType];
    const objectKey = `${getDonorUploadPrefix(user.userId)}${randomUUID()}.${extension}`;

    // Bind ContentType, ContentLength, x-amz-tagging, and If-None-Match: * into the
    // signed PUT request so uploads start as upload-status=pending and cannot overwrite
    // an already-uploaded or attached object using a still-valid presigned URL.
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: objectKey,
      ContentType: input.contentType,
      ContentLength: input.fileSizeBytes,
      Tagging: PENDING_UPLOAD_TAGGING,
      IfNoneMatch: '*',
    });

    const client = this.s3Client ?? getS3Client();
    const uploadUrl = await this.presignPutObject(client, command, {
      expiresIn: this.expiresInSeconds,
      signableHeaders: new Set(['content-type', 'x-amz-tagging', 'if-none-match']),
      unhoistableHeaders: new Set(['x-amz-tagging', 'if-none-match']),
    });

    return {
      uploadUrl,
      objectKey,
      expiresInSeconds: this.expiresInSeconds,
      requiredHeaders: {
        'x-amz-tagging': PENDING_UPLOAD_TAGGING,
        'if-none-match': '*',
      },
    };
  }

  private async setObjectUploadStatus(
    bucket: string,
    objectKey: string,
    status: typeof UPLOAD_STATUS_PENDING | typeof UPLOAD_STATUS_ATTACHED,
  ): Promise<void> {
    const client = this.s3Client ?? getS3Client();
    await client.send(
      new PutObjectTaggingCommand({
        Bucket: bucket,
        Key: objectKey,
        Tagging: {
          TagSet: [{ Key: UPLOAD_STATUS_TAG_KEY, Value: status }],
        },
      }),
    );
  }

  async restorePendingTags(objectKeys: string[]): Promise<void> {
    if (objectKeys.length === 0) {
      return;
    }

    const bucket = this.resolveBucket();
    await Promise.allSettled(
      objectKeys.map((objectKey) =>
        this.setObjectUploadStatus(bucket, objectKey, UPLOAD_STATUS_PENDING),
      ),
    );
  }

  async markObjectsAttached(objectKeys: string[]): Promise<void> {
    if (objectKeys.length === 0) {
      return;
    }

    const bucket = this.resolveBucket();
    const taggedKeys: string[] = [];

    for (const objectKey of objectKeys) {
      try {
        await this.setObjectUploadStatus(bucket, objectKey, UPLOAD_STATUS_ATTACHED);
        taggedKeys.push(objectKey);
      } catch (error) {
        if (taggedKeys.length > 0) {
          await this.restorePendingTags(taggedKeys);
        }
        if (isS3NotFoundError(error)) {
          throw ApiError.validationError(
            `Referenced donation photo does not exist: ${objectKey}`,
          );
        }
        throw error;
      }
    }
  }
}
