import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { CognitoTokenVerifier } from '../../src/services/tokenVerifier';
import { ApiError } from '../../src/utils/ApiError';

describe('CognitoTokenVerifier', () => {
  const issuer = 'https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_testPool';
  const clientId = 'test-client-id';

  let privateKey1: CryptoKey;
  let jwk1: JWK;
  let privateKey2: CryptoKey;
  let jwk2: JWK;
  let verifier: CognitoTokenVerifier;

  beforeAll(async () => {
    const kp1 = await generateKeyPair('RS256');
    privateKey1 = kp1.privateKey;
    jwk1 = await exportJWK(kp1.publicKey);
    jwk1.kid = 'key-1';
    jwk1.alg = 'RS256';
    jwk1.use = 'sig';

    const kp2 = await generateKeyPair('RS256');
    privateKey2 = kp2.privateKey;
    jwk2 = await exportJWK(kp2.publicKey);
    jwk2.kid = 'key-2';
    jwk2.alg = 'RS256';
    jwk2.use = 'sig';

    const localJwks = createLocalJWKSet({ keys: [jwk1, jwk2] });
    verifier = new CognitoTokenVerifier({
      issuer,
      audience: clientId,
      clientId,
      keyResolver: localJwks,
    });
  });

  it('verifies a valid Cognito ID token with cognito:groups role', async () => {
    const jwt = await new SignJWT({
      token_use: 'id',
      email: 'donor@example.org',
      'cognito:groups': ['DONOR'],
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'key-1' })
      .setSubject('user-donor-1')
      .setIssuer(issuer)
      .setAudience(clientId)
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(privateKey1);

    const user = await verifier.verify(jwt);
    expect(user).toEqual({
      userId: 'user-donor-1',
      role: 'DONOR',
      email: 'donor@example.org',
      groups: ['DONOR'],
      tokenUse: 'id',
    });
  });

  it('verifies a valid Cognito access token using client_id and rotated key-2', async () => {
    const jwt = await new SignJWT({
      token_use: 'access',
      client_id: clientId,
      'cognito:groups': ['VOLUNTEER'],
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'key-2' })
      .setSubject('user-vol-1')
      .setIssuer(issuer)
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(privateKey2);

    const user = await verifier.verify(jwt);
    expect(user.userId).toBe('user-vol-1');
    expect(user.role).toBe('VOLUNTEER');
    expect(user.tokenUse).toBe('access');
  });

  it('rejects expired tokens with 401', async () => {
    const jwt = await new SignJWT({
      token_use: 'id',
      'cognito:groups': ['ADMIN'],
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'key-1' })
      .setSubject('user-admin-1')
      .setIssuer(issuer)
      .setAudience(clientId)
      .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(privateKey1);

    await expect(verifier.verify(jwt)).rejects.toThrowError(ApiError);
    await expect(verifier.verify(jwt)).rejects.toMatchObject({
      statusCode: 401,
      code: 'UNAUTHORIZED',
    });
  });

  it('rejects tokens with invalid issuer', async () => {
    const jwt = await new SignJWT({
      token_use: 'id',
      'cognito:groups': ['DONOR'],
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'key-1' })
      .setSubject('user-1')
      .setIssuer('https://evil.example.com')
      .setAudience(clientId)
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(privateKey1);

    await expect(verifier.verify(jwt)).rejects.toMatchObject({
      statusCode: 401,
      code: 'UNAUTHORIZED',
    });
  });

  it('rejects ID tokens with invalid audience', async () => {
    const jwt = await new SignJWT({
      token_use: 'id',
      'cognito:groups': ['DONOR'],
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'key-1' })
      .setSubject('user-1')
      .setIssuer(issuer)
      .setAudience('wrong-client-id')
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(privateKey1);

    await expect(verifier.verify(jwt)).rejects.toMatchObject({
      statusCode: 401,
      code: 'UNAUTHORIZED',
    });
  });

  it('rejects tokens with missing or invalid role claims', async () => {
    const missingRoleJwt = await new SignJWT({
      token_use: 'id',
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'key-1' })
      .setSubject('user-1')
      .setIssuer(issuer)
      .setAudience(clientId)
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(privateKey1);

    await expect(verifier.verify(missingRoleJwt)).rejects.toMatchObject({
      statusCode: 401,
      code: 'UNAUTHORIZED',
    });

    const invalidRoleJwt = await new SignJWT({
      token_use: 'id',
      'cognito:groups': ['SUPERUSER'],
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'key-1' })
      .setSubject('user-1')
      .setIssuer(issuer)
      .setAudience(clientId)
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(privateKey1);

    await expect(verifier.verify(invalidRoleJwt)).rejects.toMatchObject({
      statusCode: 401,
      code: 'UNAUTHORIZED',
    });
  });

  it('rejects malformed or unsigned tokens', async () => {
    await expect(verifier.verify('not-a-jwt')).rejects.toMatchObject({
      statusCode: 401,
      code: 'UNAUTHORIZED',
    });

    const unsignedHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString(
      'base64url',
    );
    const unsignedPayload = Buffer.from(
      JSON.stringify({
        sub: 'user-1',
        iss: issuer,
        aud: clientId,
        token_use: 'id',
        'cognito:groups': ['ADMIN'],
      }),
    ).toString('base64url');

    await expect(verifier.verify(`${unsignedHeader}.${unsignedPayload}.`)).rejects.toMatchObject({
      statusCode: 401,
      code: 'UNAUTHORIZED',
    });
  });
});
