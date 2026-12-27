'use strict';

const { getConfig } = require('../../core/config');
const {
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
} = require('../../core/http');
const auth = require('./service');

function handler(action) {
  return async (request, context) => {
    let corsHeaders = {};
    try {
      corsHeaders = getCorsHeaders(request);
      if (request.method === 'OPTIONS') return emptyResponse(204, corsHeaders);
      return await action(request, context, corsHeaders);
    } catch (error) {
      if (error instanceof HttpError && error.status === 503) {
        return errorResponse(error, context, corsHeaders);
      }
      if (
        error instanceof Error &&
        (error.message.includes('JWT_ACCESS_SECRET') ||
          error.message.includes('SQL_CONNECTION_STRING'))
      ) {
        context.error('API configuration is incomplete.', error);
        return jsonResponse(503, { error: 'service_unavailable' }, corsHeaders);
      }
      return errorResponse(error, context, corsHeaders);
    }
  };
}

function registerAuthFunctions(app) {
  const registerAliases = (prefix, routes, methods, action) => {
    for (const [suffix, route] of routes) {
      app.http(`${prefix}${suffix}`, {
        methods,
        authLevel: 'anonymous',
        route,
        handler: handler(action),
      });
    }
  };
  const currentAndLegacy = (route) => [
    ['', `v1/${route}`],
    ['Legacy', `bnk/${route}`],
  ];

  registerAliases(
    'authRegister',
    currentAndLegacy('auth/register'),
    ['POST', 'OPTIONS'],
    async (request) => {
      const body = await readJson(request);
      const { jwtSecret } = getConfig();
      const tokens = await auth.register(body, jwtSecret);
      return authResponse(request, tokens, 201);
    },
  );

  registerAliases(
    'authLogin',
    currentAndLegacy('auth/login'),
    ['POST', 'OPTIONS'],
    async (request) => {
      const body = await readJson(request);
      const { jwtSecret } = getConfig();
      const tokens = await auth.login(body.email, body.password, jwtSecret);
      return authResponse(request, tokens);
    },
  );

  registerAliases(
    'authRefresh',
    currentAndLegacy('auth/refresh'),
    ['POST', 'OPTIONS'],
    async (request) => {
      const body = await readJson(request);
      const { jwtSecret } = getConfig();
      const tokens = await auth.refresh(getRefreshToken(request, body), jwtSecret);
      return authResponse(request, tokens);
    },
  );

  registerAliases(
    'authLogout',
    currentAndLegacy('auth/logout'),
    ['POST', 'OPTIONS'],
    async (request) => {
      const body = await readJson(request);
      await auth.logout(getRefreshToken(request, body));
      return emptyResponse(204, clearRefreshCookie(request));
    },
  );

  registerAliases(
    'householdCreateInvitation',
    [
      ['', 'v1/households/{householdId}/invitations'],
      ['Legacy', 'bnk/households/{householdId}/invitations'],
    ],
    ['POST', 'OPTIONS'],
    async (request) => {
      const { jwtSecret } = getConfig();
      const userId = getUserId(request, jwtSecret);
      const body = await readJson(request);
      const result = await auth.createInvitation(
        userId,
        request.params.householdId,
        body,
      );
      return jsonResponse(201, result, getCorsHeaders(request));
    },
  );

  registerAliases(
    'householdList',
    [['', 'v1/households'], ['Legacy', 'bnk/households']],
    ['GET', 'OPTIONS'],
    async (request, context) => {
      const { jwtSecret } = getConfig();
      const userId = getUserId(request, jwtSecret, context);
      const households = await auth.listHouseholds(userId);
      return jsonResponse(200, { households }, getCorsHeaders(request));
    },
  );

  registerAliases(
    'householdRevokeInvitation',
    [
      ['', 'v1/households/{householdId}/invitations/{invitationId}'],
      ['Legacy', 'bnk/households/{householdId}/invitations/{invitationId}'],
    ],
    ['DELETE', 'OPTIONS'],
    async (request) => {
      const { jwtSecret } = getConfig();
      const userId = getUserId(request, jwtSecret);
      await auth.revokeInvitation(
        userId,
        request.params.householdId,
        request.params.invitationId,
      );
      return emptyResponse(204, getCorsHeaders(request));
    },
  );
}

module.exports = { registerAuthFunctions };

