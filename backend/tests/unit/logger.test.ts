import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCache } from '../../src/config/env';
import { logger } from '../../src/utils/logger';

describe('Structured logger redaction', () => {
  const originalLogLevel = process.env.LOG_LEVEL;

  afterEach(() => {
    if (originalLogLevel === undefined) {
      delete process.env.LOG_LEVEL;
    } else {
      process.env.LOG_LEVEL = originalLogLevel;
    }
    resetEnvCache();
    vi.restoreAllMocks();
  });

  it('redacts qrTokenId, uploadUrl, and auth/credential keys', () => {
    process.env.LOG_LEVEL = 'info';
    resetEnvCache();

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    logger.info('Audit trace', {
      qrTokenId: 'brq_super_secret_qr_token',
      uploadUrl: 'https://bucket.s3.ap-south-1.amazonaws.com/key?X-Amz-Signature=abc',
      nested: {
        authorization: 'Bearer secret-jwt',
        token: 'raw-token',
        safeField: 'visible',
      },
    });

    expect(logSpy).toHaveBeenCalledTimes(1);
    const payload = logSpy.mock.calls[0][0] as string;
    expect(payload).not.toContain('brq_super_secret_qr_token');
    expect(payload).not.toContain('X-Amz-Signature=abc');
    expect(payload).not.toContain('secret-jwt');
    expect(payload).not.toContain('raw-token');
    expect(payload).toContain('[REDACTED]');
    expect(payload).toContain('visible');
  });
});
