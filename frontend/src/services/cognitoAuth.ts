import {
  createCognitoAuth,
  localStorageAdapter,
  type CognitoAuth,
} from 'amazon-cognito-identity-js';

let cachedAuth: CognitoAuth | null = null;

export function isCognitoConfigured(): boolean {
  return Boolean(
    import.meta.env.VITE_COGNITO_USER_POOL_ID &&
      import.meta.env.VITE_COGNITO_CLIENT_ID,
  );
}

function getCognitoAuth(): CognitoAuth {
  if (cachedAuth) {
    return cachedAuth;
  }
  const userPoolId = import.meta.env.VITE_COGNITO_USER_POOL_ID;
  const clientId = import.meta.env.VITE_COGNITO_CLIENT_ID;
  if (!userPoolId || !clientId) {
    throw new Error('Cognito sign-in is not configured for this frontend.');
  }
  cachedAuth = createCognitoAuth({
    userPoolId,
    clientId,
    tokenStorage: localStorageAdapter,
  });
  return cachedAuth;
}

export async function signInWithCognito(
  username: string,
  password: string,
): Promise<string> {
  const auth = getCognitoAuth();
  const result = await auth.signIn({
    username,
    password,
    options: { authFlowType: 'USER_SRP_AUTH' },
  });
  if (!result.isSignedIn || result.nextStep.signInStep !== 'DONE') {
    throw new Error(
      `Cognito requires another sign-in step: ${result.nextStep.signInStep}.`,
    );
  }

  const session = await auth.fetchAuthSession();
  const idToken = session.tokens?.idToken?.toString();
  if (!idToken) {
    throw new Error('Cognito sign-in did not return an ID token.');
  }
  return idToken;
}

/**
 * Returns a valid Cognito ID token, refreshing it automatically via the stored
 * Cognito refresh token when expired. Returns null if no session is available.
 */
export async function getValidCognitoIdToken(): Promise<string | null> {
  if (!isCognitoConfigured()) {
    return null;
  }
  try {
    const auth = getCognitoAuth();
    const session = await auth.fetchAuthSession();
    return session.tokens?.idToken?.toString() ?? null;
  } catch {
    return null;
  }
}

export async function signOutCognito(): Promise<void> {
  if (!isCognitoConfigured()) {
    return;
  }
  try {
    const auth = getCognitoAuth();
    await auth.signOut();
  } catch {
    // Ignore errors when no Cognito session exists (e.g. demo or manual token mode).
  }
}
