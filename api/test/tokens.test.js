'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ACCESS_TOKEN_TTL_SECONDS,
  createAccessToken,
  createRefreshToken,
  hashRefreshToken,
  verifyAccessToken,
} = require('../src/core/tokens');

const secret = 'a-test-secret-that-is-long-enough-for-hmac';
const now = Date.UTC(2026, 0, 1);

test('access tokens are signed, scoped, and expire after their configured lifetime', () => {
  const token = createAccessToken('user-id', secret, now);
  const claims = verifyAccessToken(token, secret, now);

  assert.equal(claims.sub, 'user-id');
  assert.equal(claims.exp - claims.iat, ACCESS_TOKEN_TTL_SECONDS);
  assert.equal(verifyAccessToken(token, secret, now + ACCESS_TOKEN_TTL_SECONDS * 1000), null);
});

test('access tokens reject a changed signature and another signing secret', () => {
  const token = createAccessToken('user-id', secret, now);
  const [header, payload, signature] = token.split('.');
  const changedSignature = `${header}.${payload}.${signature.slice(0, -1)}x`;

  assert.equal(verifyAccessToken(changedSignature, secret, now), null);
  assert.equal(verifyAccessToken(token, `${secret}-different`, now), null);
});

test('refresh tokens are high entropy and stored as one-way hashes', () => {
  const first = createRefreshToken();
  const second = createRefreshToken();

  assert.notEqual(first, second);
  assert.notEqual(first, hashRefreshToken(first).toString('base64url'));
  assert.deepEqual(hashRefreshToken(first), hashRefreshToken(first));
  assert.notDeepEqual(hashRefreshToken(first), hashRefreshToken(second));
});

