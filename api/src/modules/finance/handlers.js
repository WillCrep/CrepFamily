'use strict';

const { getConfig } = require('../../core/config');
const {
  emptyResponse,
  errorResponse,
  getCorsHeaders,
  getUserId,
  jsonResponse,
  readJson,
} = require('../../core/http');
const finance = require('./service');
const supportingFinance = require('./supporting');

function handler(action) {
  return async (request, context) => {
    let corsHeaders = {};
    try {
      corsHeaders = getCorsHeaders(request);
      if (request.method === 'OPTIONS') return emptyResponse(204, corsHeaders);
      const { jwtSecret } = getConfig();
      const userId = getUserId(request, jwtSecret);
      return await action(request, context, corsHeaders, userId);
    } catch (error) {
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

function registerFinanceFunctions(app) {
  app.http('financeAccounts', {
    methods: ['GET', 'POST', 'OPTIONS'],
    authLevel: 'anonymous',
    route: 'v1/finance/accounts',
    handler: handler(async (request, _context, corsHeaders, userId) => {
      if (request.method === 'GET') {
        const result = await finance.listAccounts(userId, new URL(request.url));
        return jsonResponse(200, result, corsHeaders);
      }
      const body = await readJson(request);
      const result = await finance.upsertAccount(userId, body);
      return jsonResponse(result.status, result.account, corsHeaders);
    }),
  });

  app.http('financeTransactions', {
    methods: ['GET', 'POST', 'OPTIONS'],
    authLevel: 'anonymous',
    route: 'v1/finance/transactions',
    handler: handler(async (request, _context, corsHeaders, userId) => {
      if (request.method === 'GET') {
        const result = await finance.listTransactions(
          userId,
          new URL(request.url),
        );
        return jsonResponse(200, result, corsHeaders);
      }
      const body = await readJson(request);
      const result = await finance.upsertTransaction(userId, body);
      return jsonResponse(result.status, result.transaction, corsHeaders);
    }),
  });

  app.http('financeAccountDelete', {
    methods: ['DELETE', 'OPTIONS'],
    authLevel: 'anonymous',
    route: 'v1/finance/accounts/{clientId}',
    handler: handler(async (request, _context, corsHeaders, userId) => {
      const body = await readJson(request);
      await finance.deleteAccount(userId, request.params.clientId, body.version);
      return emptyResponse(204, corsHeaders);
    }),
  });

  app.http('financeTransactionDelete', {
    methods: ['DELETE', 'OPTIONS'],
    authLevel: 'anonymous',
    route: 'v1/finance/transactions/{clientId}',
    handler: handler(async (request, _context, corsHeaders, userId) => {
      const body = await readJson(request);
      await finance.deleteTransaction(userId, request.params.clientId, body.version);
      return emptyResponse(204, corsHeaders);
    }),
  });

  for (const resource of supportingFinance.supportingResourceRoutes) {
    const functionName = resource.key
      .split('-')
      .map((part) => part[0].toUpperCase() + part.slice(1))
      .join('');
    app.http(`financeSupporting${functionName}`, {
      methods: ['GET', 'POST', 'OPTIONS'],
      authLevel: 'anonymous',
      route: `v1/finance/${resource.route}`,
      handler: handler(async (request, _context, corsHeaders, userId) => {
        if (request.method === 'GET') {
          const result = await supportingFinance.listSupportingRecords(
            userId,
            resource.key,
            new URL(request.url),
          );
          return jsonResponse(200, result, corsHeaders);
        }
        const body = await readJson(request);
        const result = await supportingFinance.upsertSupportingRecord(
          userId,
          resource.key,
          body,
        );
        return jsonResponse(result.status, result.record, corsHeaders);
      }),
    });

    app.http(`financeSupporting${functionName}Delete`, {
      methods: ['DELETE', 'OPTIONS'],
      authLevel: 'anonymous',
      route: `v1/finance/${resource.route}/{clientId}`,
      handler: handler(async (request, _context, corsHeaders, userId) => {
        const body = await readJson(request);
        await supportingFinance.deleteSupportingRecord(
          userId,
          resource.key,
          request.params.clientId,
          body.version,
        );
        return emptyResponse(204, corsHeaders);
      }),
    });
  }

  app.http('financeHouseholdMemberProfiles', {
    methods: ['GET', 'POST', 'OPTIONS'],
    authLevel: 'anonymous',
    route: 'v1/finance/households/{householdId}/members',
    handler: handler(async (request, _context, corsHeaders, userId) => {
      if (request.method === 'GET') {
        const result = await supportingFinance.listHouseholdMemberProfiles(
          userId,
          request.params.householdId,
          new URL(request.url),
        );
        return jsonResponse(200, result, corsHeaders);
      }
      const body = await readJson(request);
      const result = await supportingFinance.upsertHouseholdMemberProfile(
        userId,
        request.params.householdId,
        body,
      );
      return jsonResponse(result.status, result.member, corsHeaders);
    }),
  });

  app.http('financeHouseholdMemberProfileDelete', {
    methods: ['DELETE', 'OPTIONS'],
    authLevel: 'anonymous',
    route: 'v1/finance/households/{householdId}/members/{clientId}',
    handler: handler(async (request, _context, corsHeaders, userId) => {
      const body = await readJson(request);
      await supportingFinance.deleteHouseholdMemberProfile(
        userId,
        request.params.householdId,
        request.params.clientId,
        body.version,
      );
      return emptyResponse(204, corsHeaders);
    }),
  });
}

module.exports = { registerFinanceFunctions };
