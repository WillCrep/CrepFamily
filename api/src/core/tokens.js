'use strict';

const {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} = require('node:crypto');

const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ISSUER = 'crepfamily-api';
const AUDIENCE = 'crepfamily-clients';

function encodeJson(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function createAccessToken(userId, secret, now = Date.now()) {
  const issuedAt = Math.floor(now / 1000);
  const header = encodeJson({ alg: 'HS256', typ: 'JWT' });
  const payload = encodeJson({
    sub: userId,
    iss: ISSUER,
    aud: AUDIENCE,
    iat: issuedAt,
    exp: issuedAt + ACCESS_TOKEN_TTL_SECONDS,
  });
  const unsignedToken = `${header}.${payload}`;
  const signature = createHmac('sha256', secret)
    .update(unsignedToken)
    .digest('base64url');
  return `${unsignedToken}.${signature}`;
}

function inspectAccessToken(token, secret, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 4096) {
    return { claims: null, reason: 'invalid_format' };
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    return { claims: null, reason: 'invalid_format' };
  }

  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (header.alg !== 'HS256' || header.typ !== 'JWT') {
      return { claims: null, reason: 'invalid_header' };
    }

    const expected = createHmac('sha256', secret)
      .update(`${parts[0]}.${parts[1]}`)
      .digest();
    const actual = Buffer.from(parts[2], 'base64url');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      return { claims: null, reason: 'invalid_signature' };
    }

    const nowSeconds = Math.floor(now / 1000);
    if (typeof claims.sub !== 'string') {
      return { claims: null, reason: 'invalid_subject' };
    }
    if (claims.iss !== ISSUER) {
      return { claims: null, reason: 'invalid_issuer' };
    }
    if (claims.aud !== AUDIENCE) {
      return { claims: null, reason: 'invalid_audience' };
    }
    if (!Number.isInteger(claims.exp)) {
      return { claims: null, reason: 'invalid_expiration' };
    }
    if (claims.exp <= nowSeconds) {
      return { claims: null, reason: 'expired' };
    }
    return { claims, reason: null };
  } catch {
    return { claims: null, reason: 'invalid_format' };
  }
}

function verifyAccessToken(token, secret, now = Date.now()) {
  return inspectAccessToken(token, secret, now).claims;
}

function createRefreshToken() {
  return randomBytes(48).toString('base64url');
}

function hashRefreshToken(token) {
  return createHash('sha256')
    .update(token)
    .digest();
}

module.exports = {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_MS,
  createAccessToken,
  createRefreshToken,
  hashRefreshToken,
  inspectAccessToken,
  verifyAccessToken,
};

