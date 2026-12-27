'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  authResponse,
  getCorsHeaders,
  getRefreshToken,
  getUserId,
} = require('../src/core/http');
const { createAccessToken } = require('../src/core/tokens');

test('browser auth responses keep refresh tokens in HttpOnly cookies', async () => {
  const request = new Request('https://api.example/api/bnk/auth/login', {
    method: 'POST',
    headers: { Origin: 'https://api.example' },
  });
  const response = authResponse(request, {
    accessToken: 'access-value',
    refreshToken: 'refresh-value',
  });

  assert.deepEqual(response.jsonBody, { accessToken: 'access-value' });
  assert.match(response.headers['Set-Cookie'], /HttpOnly/);
  assert.match(response.headers['Set-Cookie'], /Secure/);
  assert.match(response.headers['Set-Cookie'], /SameSite=Strict/);
  assert.equal(getRefreshToken(
    new Request('https://api.example/api/bnk/auth/refresh', {
      headers: { Cookie: response.headers['Set-Cookie'].split(';')[0] },
    }),
    {},
  ), 'refresh-value');
});

test('native auth responses preserve both tokens for the existing mobile contract', () => {
  const request = new Request('https://api.example/api/bnk/auth/login', {
    method: 'POST',
  });
  const response = authResponse(request, {
    accessToken: 'access-value',
    refreshToken: 'refresh-value',
  });

  assert.deepEqual(response.jsonBody, {
    accessToken: 'access-value',
    refreshToken: 'refresh-value',
  });
});

test('cross-origin browser clients require an explicit origin allowlist', () => {
  const previousOrigins = process.env.WEB_ORIGINS;
  process.env.WEB_ORIGINS = 'https://front.example';
  try {
    const allowedRequest = new Request('https://api.example/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'https://front.example' },
    });
    const response = authResponse(allowedRequest, {
      accessToken: 'access-value',
      refreshToken: 'refresh-value',
    });
    assert.equal(response.headers['Access-Control-Allow-Origin'], 'https://front.example');
    assert.match(response.headers['Set-Cookie'], /SameSite=None/);

    const blockedRequest = new Request('https://api.example/api/v1/auth/login', {
      headers: { Origin: 'https://untrusted.example' },
    });
    assert.throws(() => getCorsHeaders(blockedRequest), {
      code: 'origin_not_allowed',
    });
  } finally {
    if (previousOrigins === undefined) delete process.env.WEB_ORIGINS;
    else process.env.WEB_ORIGINS = previousOrigins;
  }
});

test('protected request tokens accept x-access-token and reject conflicting headers', () => {
  const secret = 'a-test-secret-that-is-long-enough-for-hmac';
  const token = createAccessToken('user-id', secret);
  const customHeaderRequest = new Request('https://api.example/api/test', {
    headers: { 'x-access-token': token },
  });
  assert.equal(getUserId(customHeaderRequest, secret), 'user-id');
  const bearerRequest = new Request('https://api.example/api/test', {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(getUserId(bearerRequest, secret), 'user-id');

  const conflictingRequest = new Request('https://api.example/api/test', {
    headers: {
      'x-access-token': token,
      Authorization: `Bearer ${token}`,
    },
  });
  assert.throws(() => getUserId(conflictingRequest, secret), {
    code: 'invalid_access_token',
  });
});

test('invalid access tokens log a safe failure reason without token contents', () => {
  const secret = 'a-test-secret-that-is-long-enough-for-hmac';
  const wrongSecret = `${secret}-wrong`;
  const token = createAccessToken('42', wrongSecret);
  const request = new Request('https://api.example/api/v1/households', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const warnings = [];

  assert.throws(
    () => getUserId(request, secret, { warn: (message) => warnings.push(message) }),
    { code: 'invalid_access_token' },
  );
  assert.deepEqual(warnings, [
    'Access token rejected: invalid_signature; header=authorization',
  ]);
  assert.equal(warnings.some((message) => message.includes(token)), false);
});

