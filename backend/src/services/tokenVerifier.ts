import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { env } from '../config/env.js';

let verifier:
  | ReturnType<typeof CognitoJwtVerifier.create>
  | undefined;

function getVerifier() {
  if (!env.COGNITO_USER_POOL_ID || !env.COGNITO_CLIENT_ID) {
    throw new Error('Cognito configuration is missing');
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