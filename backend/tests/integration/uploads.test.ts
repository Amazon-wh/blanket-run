import { S3Client } from '@aws-sdk/client-s3';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { resetEnvCache } from '../../src/config/env';
import {
  DonationUploadService,
  UPLOAD_URL_EXPIRES_IN_SECONDS,
} from '../../src/modules/donations/uploads.service';
import { MAX_UPLOAD_FILE_SIZE_BYTES } from '../../src/modules/donations/uploads.schemas';
import { createTestHarness } from '../helpers/testApp';

describe('Donation S3 Upload URL Integration & Unit Tests', () => {
  const originalUploadBucket = process.env.UPLOAD_BUCKET;

  afterEach(() => {
    if (originalUploadBucket === undefined) {
      delete process.env.UPLOAD_BUCKET;
    } else {
      process.env.UPLOAD_BUCKET = originalUploadBucket;
    }
    resetEnvCache();
  });

  function createS3UploadHarness(bucketName?: string) {
    const s3Client = new S3Client({
      region: 'ap-south-1',
      credentials: { accessKeyId: 'test-access-key', secretAccessKey: 'test-secret-key' },
      requestChecksumCalculation: 'WHEN_REQUIRED',
    });
    const uploadService = new DonationUploadService({
      s3Client,
      bucketName,
    });
    return createTestHarness({ uploadService });
  }

  it('generates a short-lived SigV4 presigned PUT URL enforcing Content-Type and Content-Length', async () => {
    const harness = await createS3UploadHarness('blanket-run-test-uploads');
    const donorToken = await harness.signToken('DONOR', 'donor-42');

    const cases = [
      { contentType: 'image/jpeg', ext: 'jpg', size: 1024 },
      { contentType: 'image/png', ext: 'png', size: 20480 },
      { contentType: 'image/webp', ext: 'webp', size: MAX_UPLOAD_FILE_SIZE_BYTES },
    ] as const;

    for (const testCase of cases) {
      const res = await request(harness.app)
        .post('/api/v1/donations/upload-url')
        .set('Authorization', `Bearer ${donorToken}`)
        .send({
          contentType: testCase.contentType,
          fileSizeBytes: testCase.size,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.expiresInSeconds).toBe(UPLOAD_URL_EXPIRES_IN_SECONDS);
      expect(res.body.data.objectKey).toMatch(
        new RegExp(`^donations/donor-42/[0-9a-f-]{36}\\.${testCase.ext}$`),
      );

      expect(res.body.data.requiredHeaders).toEqual({
        'x-amz-tagging': 'upload-status=pending',
        'if-none-match': '*',
      });

      const signedUrl = new URL(res.body.data.uploadUrl as string);
      expect(signedUrl.protocol).toBe('https:');
      expect(signedUrl.hostname).toContain('blanket-run-test-uploads');
      expect(signedUrl.pathname).toBe(`/${res.body.data.objectKey}`);
      expect(signedUrl.searchParams.get('X-Amz-Expires')).toBe('300');

      const signedHeaders = signedUrl.searchParams.get('X-Amz-SignedHeaders') ?? '';
      expect(signedHeaders).toContain('content-type');
      expect(signedHeaders).toContain('content-length');
      expect(signedHeaders).toContain('x-amz-tagging');
      expect(signedHeaders).toContain('if-none-match');
      expect(signedHeaders).not.toContain('x-amz-checksum');
      expect(signedUrl.searchParams.has('x-amz-sdk-checksum-algorithm')).toBe(false);
    }
  });

  it('rejects invalid MIME types, invalid file sizes, and unknown body fields with 422', async () => {
    const harness = await createS3UploadHarness('blanket-run-test-uploads');
    const donorToken = await harness.signToken('DONOR', 'donor-42');

    const badMime = await request(harness.app)
      .post('/api/v1/donations/upload-url')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({ contentType: 'image/gif', fileSizeBytes: 512 });
    expect(badMime.status).toBe(422);
    expect(badMime.body.error.code).toBe('VALIDATION_ERROR');

    const zeroSize = await request(harness.app)
      .post('/api/v1/donations/upload-url')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({ contentType: 'image/jpeg', fileSizeBytes: 0 });
    expect(zeroSize.status).toBe(422);

    const tooLarge = await request(harness.app)
      .post('/api/v1/donations/upload-url')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({ contentType: 'image/png', fileSizeBytes: MAX_UPLOAD_FILE_SIZE_BYTES + 1 });
    expect(tooLarge.status).toBe(422);

    const extraField = await request(harness.app)
      .post('/api/v1/donations/upload-url')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({ contentType: 'image/webp', fileSizeBytes: 1024, objectKey: 'custom/hack.webp' });
    expect(extraField.status).toBe(422);
  });

  it('enforces authentication and DONOR-only authorization', async () => {
    const harness = await createS3UploadHarness('blanket-run-test-uploads');

    const unauth = await request(harness.app)
      .post('/api/v1/donations/upload-url')
      .send({ contentType: 'image/jpeg', fileSizeBytes: 1024 });
    expect(unauth.status).toBe(401);

    for (const role of ['CENTRE_OPERATOR', 'SHELTER_OPERATOR', 'VOLUNTEER', 'ADMIN'] as const) {
      const token = await harness.signToken(role);
      const res = await request(harness.app)
        .post('/api/v1/donations/upload-url')
        .set('Authorization', `Bearer ${token}`)
        .send({ contentType: 'image/jpeg', fileSizeBytes: 1024 });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('fails gracefully with 503 when UPLOAD_BUCKET is not configured and never returns fake URLs', async () => {
    delete process.env.UPLOAD_BUCKET;
    resetEnvCache();
    const harness = await createS3UploadHarness(undefined);
    const donorToken = await harness.signToken('DONOR', 'donor-42');

    const res = await request(harness.app)
      .post('/api/v1/donations/upload-url')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({ contentType: 'image/jpeg', fileSizeBytes: 1024 });

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(res.body.data).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('mock-s3');
    expect(JSON.stringify(res.body)).not.toContain('UPLOAD_BUCKET');
  });
});
