import {
  PutObjectCommand,
  PutObjectTaggingCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { createApp } from '../../src/app';
import type { DynamoRepository } from '../../src/config/dynamodb';
import { DonationUploadService } from '../../src/modules/donations/uploads.service';
import { CognitoTokenVerifier } from '../../src/services/tokenVerifier';
import type { UserRole } from '../../src/types/common.types';
import { InMemoryDynamoRepository } from './inMemoryDynamo';

export interface TestHarness {
  app: ReturnType<typeof createApp>;
  db: InMemoryDynamoRepository;
  s3Client: S3Client;
  s3Objects: Set<string>;
  s3Tags: Map<string, string>;
  missingS3Keys: Set<string>;
  signToken: (
    role: UserRole,
    userId?: string,
    extraClaims?: Record<string, unknown>,
  ) => Promise<string>;
}

export async function createTestHarness(options?: {
  uploadService?: DonationUploadService;
  dynamoRepository?: DynamoRepository;
}): Promise<TestHarness> {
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
  const s3Objects = new Set<string>();
  const s3Tags = new Map<string, string>();
  const missingS3Keys = new Set<string>();

  const defaultS3Client = new S3Client({
    region: 'ap-south-1',
    credentials: { accessKeyId: 'test-access-key', secretAccessKey: 'test-secret-key' },
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });
  const origSend = defaultS3Client.send.bind(defaultS3Client);
  defaultS3Client.send = (async (command: unknown) => {
    if (command instanceof PutObjectCommand) {
      const key = String(command.input.Key ?? '');
      if (command.input.IfNoneMatch === '*' && s3Objects.has(key)) {
        throw new S3ServiceException({
          name: 'PreconditionFailed',
          $fault: 'client',
          $metadata: { httpStatusCode: 412 },
          message: 'At least one pre-condition you specified did not hold',
        });
      }
      s3Objects.add(key);
      if (typeof command.input.Tagging === 'string') {
        const match = command.input.Tagging.match(/upload-status=([^&]+)/);
        if (match) {
          s3Tags.set(key, match[1]);
        }
      }
      return { $metadata: { httpStatusCode: 200 } };
    }
    if (command instanceof PutObjectTaggingCommand) {
      const key = String(command.input.Key ?? '');
      if (missingS3Keys.has(key)) {
        throw new S3ServiceException({
          name: 'NoSuchKey',
          $fault: 'client',
          $metadata: { httpStatusCode: 404 },
          message: 'The specified key does not exist.',
        });
      }
      s3Objects.add(key);
      const statusTag = command.input.Tagging?.TagSet?.find((t) => t.Key === 'upload-status');
      if (statusTag?.Value) {
        s3Tags.set(key, statusTag.Value);
      }
      return { $metadata: { httpStatusCode: 200 } };
    }
    return origSend(command as never);
  }) as typeof defaultS3Client.send;

  const uploadService =
    options && 'uploadService' in options
      ? options.uploadService
      : new DonationUploadService({
          s3Client: defaultS3Client,
          bucketName: 'blanket-run-test-uploads',
        });

  const app = createApp({
    tokenVerifier: verifier,
    dynamoRepository: options?.dynamoRepository ?? (db as unknown as DynamoRepository),
    uploadService,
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

  return { app, db, s3Client: defaultS3Client, s3Objects, s3Tags, missingS3Keys, signToken };
}
