'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerFunctions } = require('../src/register');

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

