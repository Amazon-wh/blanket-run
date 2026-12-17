import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthenticationError, profileFromClaims } from './auth.ts';

const roles = [
  'DONOR',
  'CENTRE_OPERATOR',
  'SHELTER_OPERATOR',
  'VOLUNTEER',
  'ADMIN',
] as const;

test('maps each Cognito role group to the authenticated user profile', () => {
  for (const role of roles) {
    assert.deepEqual(
      profileFromClaims({
        sub: 'cognito-user-id',
        email: 'user@example.test',
        name: 'Test User',
        'cognito:groups': [role],
      }),
      {
        userId: 'cognito-user-id',
        name: 'Test User',
        email: 'user@example.test',
        role,
      },
    );
  }
});

test('rejects missing and ambiguous Cognito application roles', () => {
  assert.throws(
    () => profileFromClaims({ sub: 'user-id', 'cognito:groups': [] }),
    (error: unknown) => error instanceof AuthenticationError && error.statusCode === 403,
  );
  assert.throws(
    () => profileFromClaims({
      sub: 'user-id',
      'cognito:groups': ['DONOR', 'ADMIN'],
    }),
    (error: unknown) => error instanceof AuthenticationError && error.statusCode === 403,
  );
});

test('accepts API Gateway string-encoded Cognito group claims', () => {
  const profile = profileFromClaims({
    sub: 'user-id',
    'cognito:groups': '["ADMIN"]',
  });
  assert.equal(profile.role, 'ADMIN');
});
