import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env';

describe('Environment configuration validation (parseEnv)', () => {
  it('applies safe development defaults when NODE_ENV is development', () => {
    const config = parseEnv({ NODE_ENV: 'development' });

    expect(config.NODE_ENV).toBe('development');
    expect(config.PORT).toBe(4000);
    expect(config.AWS_REGION).toBe('ap-south-1');
    expect(config.DYNAMODB_TABLE).toBe('BlanketRun');
    expect(config.FRONTEND_ORIGINS).toEqual(['http://localhost:5173']);
    expect(config.LOG_LEVEL).toBe('info');
  });

  it('rejects missing required variables in production', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
      }),
    ).toThrow(/Missing required production environment variables/);
  });

  it('rejects wildcard CORS origin in production', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        AWS_REGION: 'ap-south-1',
        DYNAMODB_TABLE: 'BlanketRun',
        COGNITO_USER_POOL_ID: 'ap-south-1_abc123',
        COGNITO_CLIENT_ID: 'client123',
        FRONTEND_ORIGIN: '*',
      }),
    ).toThrow(/cannot contain wildcard/);
  });

  it('rejects invalid PORT values', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'development',
        PORT: '99999',
      }),
    ).toThrow(/PORT/);
  });

  it('accepts valid production configuration and derives Cognito issuer', () => {
    const config = parseEnv({
      NODE_ENV: 'production',
      PORT: '8080',
      AWS_REGION: 'ap-south-1',
      DYNAMODB_TABLE: 'BlanketRunProd',
      COGNITO_USER_POOL_ID: 'ap-south-1_prodPool',
      COGNITO_CLIENT_ID: 'prodClient123',
      FRONTEND_ORIGIN: 'https://app.blanketrun.org, https://admin.blanketrun.org',
      LOG_LEVEL: 'warn',
    });

    expect(config.PORT).toBe(8080);
    expect(config.JWT_ISSUER).toBe(
      'https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_prodPool',
    );
    expect(config.JWT_AUDIENCE).toBe('prodClient123');
    expect(config.FRONTEND_ORIGINS).toEqual([
      'https://app.blanketrun.org',
      'https://admin.blanketrun.org',
    ]);
  });
});
