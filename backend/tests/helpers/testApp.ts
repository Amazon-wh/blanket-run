import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { createApp } from '../../src/app';
import type { DynamoRepository } from '../../src/config/dynamodb';
import { CognitoTokenVerifier } from '../../src/services/tokenVerifier';
import type { UserRole } from '../../src/types/common.types';
import { InMemoryDynamoRepository } from './inMemoryDynamo';

export interface TestHarness {
  app: ReturnType<typeof createApp>;
  db: InMemoryDynamoRepository;
  signToken: (
    role: UserRole,
    userId?: string,
    extraClaims?: Record<string, unknown>,
  ) => Promise<string>;
}

export async function createTestHarness(): Promise<TestHarness> {
  const issuer = 'https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_devPool';
  const clientId = 'dev-cognito-client-id';

  const kp = await generateKeyPair('RS256');
  const jwk: JWK = await exportJWK(kp.publicKey);
  jwk.kid = 'phase1-test-key';
  jwk.alg = 'RS256';
  jwk.use = 'sig';

  const verifier = new CognitoTokenVerifier({
    issuer,
    audience: clientId,
    clientId,
    keyResolver: createLocalJWKSet({ keys: [jwk] }),
  });

  const db = new InMemoryDynamoRepository();
  const app = createApp({
    tokenVerifier: verifier,
    dynamoRepository: db as unknown as DynamoRepository,
  });

  const signToken = async (
    role: UserRole,
    userId = `user-${role.toLowerCase()}-1`,
    extraClaims: Record<string, unknown> = {},
  ): Promise<string> => {
    return new SignJWT({
      token_use: 'id',
      email: `${userId}@blanketrun.org`,
      'cognito:groups': [role],
      ...extraClaims,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'phase1-test-key' })
      .setSubject(userId)
      .setIssuer(issuer)
      .setAudience(clientId)
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(kp.privateKey);
  };

  return { app, db, signToken };
}
