import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

let verifier:
  | ReturnType<typeof CognitoJwtVerifier.create>
  | undefined;

function getVerifier() {
  if (!env.COGNITO_USER_POOL_ID || !env.COGNITO_CLIENT_ID) {
    throw ApiError.internal('Authentication service is not configured');
  }

  if (!verifier) {
    verifier = CognitoJwtVerifier.create({
      userPoolId: env.COGNITO_USER_POOL_ID,
      tokenUse: 'access',
      clientId: env.COGNITO_CLIENT_ID,
    });
  }

  return verifier;
}

export async function verifyAccessToken(token: string) {
  return getVerifier().verify(token);
}