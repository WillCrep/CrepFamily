'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerFunctions } = require('../src/register');
const { createAccessToken } = require('../src/core/tokens');

function getRegisteredFunctions() {
  const functions = new Map();
  registerFunctions({
    http(name, options) {
      functions.set(name, options);
    },
  });
  return functions;
}

test('Azure Functions registers health, auth, household, and finance routes', () => {
  const functions = getRegisteredFunctions();
  assert.equal(functions.size, 45);
  assert.equal(functions.get('authLogin').route, 'v1/auth/login');
  assert.equal(functions.get('authLoginLegacy').route, 'bnk/auth/login');
  assert.equal(functions.get('householdList').route, 'v1/households');
  assert.equal(functions.get('householdListLegacy').route, 'bnk/households');
  assert.equal(
    functions.get('householdRevokeInvitation').route,
    'v1/households/{householdId}/invitations/{invitationId}',
  );
  assert.deepEqual(functions.get('householdRevokeInvitation').methods, [
    'DELETE',
    'OPTIONS',
  ]);
  assert.equal(functions.get('authLogin').authLevel, 'anonymous');
  assert.equal(functions.get('financeAccounts').route, 'v1/finance/accounts');
  assert.equal(
    functions.get('financeTransactions').route,
    'v1/finance/transactions',
  );
  assert.deepEqual(functions.get('financeTransactions').methods, [
    'GET',
    'POST',
    'OPTIONS',
  ]);
  assert.equal(
    functions.get('financeAccountDelete').route,
    'v1/finance/accounts/{clientId}',
  );
  assert.equal(
    functions.get('financeTransactionDelete').route,
    'v1/finance/transactions/{clientId}',
  );
  assert.equal(
    functions.get('financeSupportingAssets').route,
    'v1/finance/assets',
  );
  assert.equal(
    functions.get('financeSupportingAssetLocations').route,
    'v1/finance/asset-locations',
  );
  assert.equal(
    functions.get('financeSupportingAssetRooms').route,
    'v1/finance/asset-rooms',
  );
  assert.equal(
    functions.get('financeSupportingAssetMovements').route,
    'v1/finance/asset-movements',
  );
  assert.equal(
    functions.get('financeSupportingAccountTypes').route,
    'v1/finance/account-types',
  );
  assert.equal(
    functions.get('financeSupportingSavingsGoals').route,
    'v1/finance/savings-goals',
  );
  assert.deepEqual(
    functions.get('financeSupportingHouseholdSettlements').methods,
    ['GET', 'POST', 'OPTIONS'],
  );
  assert.equal(
    functions.get('financeSupportingCardPaymentSchedulesDelete').route,
    'v1/finance/card-payment-schedules/{clientId}',
  );
  assert.equal(
    functions.get('financeHouseholdMemberProfiles').route,
    'v1/finance/households/{householdId}/members',
  );
  assert.deepEqual(
    functions.get('financeHouseholdMemberProfiles').methods,
    ['GET', 'POST', 'OPTIONS'],
  );
  assert.equal(
    functions.get('financeHouseholdMemberProfileDelete').route,
    'v1/finance/households/{householdId}/members/{clientId}',
  );
});

test('health endpoint responds without opening a database connection', async () => {
  const functions = getRegisteredFunctions();
  const response = await functions.get('health').handler();
  assert.equal(response.status, 200);
  assert.deepEqual(response.jsonBody, {
    status: 'ok',
    service: 'crepfamily-api',
  });
  assert.equal(response.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(response.headers['Referrer-Policy'], 'no-referrer');
});

test('household route logs a safe reason when access-token validation fails', async () => {
  const previousSecret = process.env.JWT_ACCESS_SECRET;
  const previousConnectionString = process.env.SQL_CONNECTION_STRING;
  const previousDiagnostics = process.env.AUTH_DIAGNOSTICS;
  const secret = 'a-test-secret-that-is-long-enough-for-hmac';
  process.env.JWT_ACCESS_SECRET = secret;
  process.env.SQL_CONNECTION_STRING = 'not-used-before-auth-validation';
  process.env.AUTH_DIAGNOSTICS = 'false';

  try {
    const functions = getRegisteredFunctions();
    const token = createAccessToken('42', `${secret}-wrong`);
    const warnings = [];
    const response = await functions.get('householdList').handler(
      new Request('https://api.example/api/v1/households', {
        headers: { Authorization: `Bearer ${token}` },
      }),
      {
        warn: (message) => warnings.push(message),
        error: () => {},
      },
    );

    assert.equal(response.status, 401);
    assert.deepEqual(response.jsonBody, { error: 'invalid_access_token' });
    assert.deepEqual(warnings, [
      'Access token rejected: invalid_signature; header=authorization',
    ]);
    assert.equal(warnings.some((message) => message.includes(token)), false);
  } finally {
    if (previousSecret === undefined) delete process.env.JWT_ACCESS_SECRET;
    else process.env.JWT_ACCESS_SECRET = previousSecret;
    if (previousConnectionString === undefined) {
      delete process.env.SQL_CONNECTION_STRING;
    } else {
      process.env.SQL_CONNECTION_STRING = previousConnectionString;
    }
    if (previousDiagnostics === undefined) delete process.env.AUTH_DIAGNOSTICS;
    else process.env.AUTH_DIAGNOSTICS = previousDiagnostics;
  }
});

test('auth diagnostics are included only when explicitly enabled', () => {
  const previousDiagnostics = process.env.AUTH_DIAGNOSTICS;
  const { HttpError, errorResponse } = require('../src/core/http');
  const context = { error: () => {} };
  const error = new HttpError(
    401,
    'invalid_access_token',
    'invalid_signature; header=authorization',
  );

  try {
    process.env.AUTH_DIAGNOSTICS = 'false';
    assert.deepEqual(errorResponse(error, context).jsonBody, {
      error: 'invalid_access_token',
    });
    process.env.AUTH_DIAGNOSTICS = 'true';
    assert.deepEqual(errorResponse(error, context).jsonBody, {
      error: 'invalid_access_token',
      diagnostic: 'invalid_signature; header=authorization',
    });
  } finally {
    if (previousDiagnostics === undefined) delete process.env.AUTH_DIAGNOSTICS;
    else process.env.AUTH_DIAGNOSTICS = previousDiagnostics;
  }
});

