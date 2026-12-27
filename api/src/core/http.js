'use strict';

const {
  REFRESH_TOKEN_TTL_MS,
  inspectAccessToken,
} = require('./tokens');

class HttpError extends Error {
  constructor(status, code, diagnostic = null) {
    super(code);
    this.status = status;
    this.code = code;
    this.diagnostic = diagnostic;
  }
}

function jsonResponse(status, body, headers = {}) {
  return {
    status,
    jsonBody: body,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...headers,
    },
  };
}

function emptyResponse(status, headers = {}) {
  return {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...headers,
    },
  };
}

function getCorsHeaders(request) {
  const origin = request.headers.get('origin');
  if (!origin) return {};

  const ownOrigin = new URL(request.url).origin;
  const webOrigins = new Set(
    (process.env.WEB_ORIGINS || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
  );
  if (origin !== ownOrigin && !webOrigins.has(origin)) {
    throw new HttpError(403, 'origin_not_allowed');
  }
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Access-Token',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    Vary: 'Origin',
  };
}

function getRefreshToken(request, body) {
  const cookieHeader = request.headers.get('cookie') || '';
  const cookie = cookieHeader
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('__Secure-CFRefresh='));
  if (cookie) {
    const value = cookie.slice('__Secure-CFRefresh='.length);
    try {
      return decodeURIComponent(value);
    } catch {
      return null;
    }
  }
  return typeof body?.refreshToken === 'string' ? body.refreshToken : null;
}

function authResponse(request, tokens, status = 200) {
  const headers = getCorsHeaders(request);
  const origin = request.headers.get('origin');
  const sameOrigin = origin && origin === new URL(request.url).origin;
  const cookieOptions = [
    `__Secure-CFRefresh=${encodeURIComponent(tokens.refreshToken)}`,
    'Path=/api/v1/auth',
    'HttpOnly',
    'Secure',
    'SameSite=' + (sameOrigin ? 'Strict' : 'None'),
    `Max-Age=${Math.floor(REFRESH_TOKEN_TTL_MS / 1000)}`,
  ];
  headers['Set-Cookie'] = cookieOptions.join('; ');

  const body = { accessToken: tokens.accessToken };
  if (!origin) body.refreshToken = tokens.refreshToken;
  return jsonResponse(status, body, headers);
}

function clearRefreshCookie(request) {
  return {
    ...getCorsHeaders(request),
    'Set-Cookie': '__Secure-CFRefresh=; Path=/api/v1/auth; HttpOnly; Secure; SameSite=Strict; Max-Age=0',
  };
}

function getUserId(request, secret, context) {
  const customToken = request.headers.get('x-access-token');
  const authorization = request.headers.get('authorization');
  const reject = (reason, header) => {
    const diagnostic = `${reason}; header=${header}`;
    context?.warn?.(`Access token rejected: ${diagnostic}`);
    throw new HttpError(401, 'invalid_access_token', diagnostic);
  };

  if (customToken && authorization) {
    reject('conflicting_token_headers', 'x-access-token+authorization');
  }

  let token = customToken;
  let tokenHeader = customToken ? 'x-access-token' : 'none';
  if (authorization) {
    const match = /^Bearer\s+(.+)$/i.exec(authorization);
    if (!match) reject('invalid_authorization_scheme', 'authorization');
    token = match[1];
    tokenHeader = 'authorization';
  }

  if (!token) reject('missing_token', tokenHeader);

  const result = inspectAccessToken(token, secret);
  if (!result.claims) reject(result.reason, tokenHeader);
  return result.claims.sub;
}

async function readJson(request) {
  try {
    const value = await request.json();
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('Invalid JSON object.');
    }
    return value;
  } catch {
    throw new HttpError(400, 'invalid_request_body');
  }
}

function errorResponse(error, context, corsHeaders = {}) {
  if (error instanceof HttpError) {
    const body = { error: error.code };
    if (process.env.AUTH_DIAGNOSTICS === 'true' && error.diagnostic) {
      body.diagnostic = error.diagnostic;
    }
    return jsonResponse(error.status, body, corsHeaders);
  }
  context.error('Unhandled API error', error);
  return jsonResponse(500, { error: 'internal_error' }, corsHeaders);
}

module.exports = {
  HttpError,
  authResponse,
  clearRefreshCookie,
  emptyResponse,
  errorResponse,
  getCorsHeaders,
  getRefreshToken,
  getUserId,
  jsonResponse,
  readJson,
};

