import {
  createCognitoAuth,
  inMemoryStorageAdapter,
} from 'amazon-cognito-identity-js';

function getCognitoAuth() {
  const userPoolId = import.meta.env.VITE_COGNITO_USER_POOL_ID;
  const clientId = import.meta.env.VITE_COGNITO_CLIENT_ID;
  if (!userPoolId || !clientId) {
    throw new Error('Cognito sign-in is not configured for this frontend.');
  }
  return createCognitoAuth({
    userPoolId,
    clientId,
    tokenStorage: inMemoryStorageAdapter,
  });
}

export async function signInWithCognito(username: string, password: string): Promise<string> {
  const auth = getCognitoAuth();
  const result = await auth.signIn({
    username,
    password,
    options: { authFlowType: 'USER_SRP_AUTH' },
  });
  if (!result.isSignedIn || result.nextStep.signInStep !== 'DONE') {
    throw new Error(`Cognito requires another sign-in step: ${result.nextStep.signInStep}.`);
  }

  const session = await auth.fetchAuthSession();
  const idToken = session.tokens?.idToken?.toString();
  if (!idToken) throw new Error('Cognito sign-in did not return an ID token.');
  return idToken;
}
