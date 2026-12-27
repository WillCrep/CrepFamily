'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { HttpError } = require('../src/core/http');
const {
  normalizeSupportingRecord,
} = require('../src/modules/finance/supporting');

const clientId = 'c0a80123-4567-489a-8bcd-0123456789ab';

test('supporting finance records enforce shared household scope', () => {
  const asset = normalizeSupportingRecord('assets', {
    clientId,
    name: 'Desk',
    category: 'Furniture',
    purchasePrice: 100,
    currentEstimatedValue: 80,
    isShared: false,
  });
  assert.equal(asset.scope.householdId, null);
  assert.equal(asset.values.category, 'Furniture');

  assert.throws(
    () => normalizeSupportingRecord('assets', {
      clientId,
      name: 'Desk',
      category: 'Furniture',
      purchasePrice: 100,
      currentEstimatedValue: 80,
      categoriesJson: '[1]',
      isShared: false,
    }),
    (error) => error instanceof HttpError &&
      error.code === 'invalid_asset_categories',
  );
  assert.throws(
    () => normalizeSupportingRecord('assets', {
      clientId,
      name: 'Desk',
      category: 'Furniture',
      purchasePrice: 100,
      currentEstimatedValue: 80,
      isShared: true,
    }),
    (error) => error instanceof HttpError && error.code === 'invalid_finance_scope',
  );
});

test('asset sync records accept location, custody, purchase, and origin data', () => {
  const asset = normalizeSupportingRecord('assets', {
    clientId,
    name: 'Desk',
    category: 'Furniture',
    purchasePrice: 100,
    currentEstimatedValue: 80,
    locationId: 8,
    locationStatus: 'in_custody',
    responsiblePerson: 'Ana',
    purchaseDate: '2026-12-01',
    origin: 'Notion',
    isShared: true,
    householdId: 7,
  });
  assert.equal(asset.values.locationId, 8);
  assert.equal(asset.values.locationStatus, 'IN_CUSTODY');
  assert.equal(asset.values.responsiblePerson, 'Ana');
  assert.equal(asset.values.purchaseDate.toISOString().slice(0, 10), '2026-12-01');
  assert.equal(asset.values.origin, 'Notion');

  assert.throws(
    () => normalizeSupportingRecord('assets', {
      clientId,
      name: 'Desk',
      category: 'Furniture',
      purchasePrice: 100,
      currentEstimatedValue: 80,
      locationStatus: 'LOST',
      isShared: false,
    }),
    (error) => error instanceof HttpError &&
      error.code === 'invalid_asset_location_status',
  );
});

test('asset location catalogs and movement records require shared scope data', () => {
  const location = normalizeSupportingRecord('asset-locations', {
    clientId,
    name: 'Casa',
    type: 'RESIDENCE',
    isActive: true,
    isShared: true,
    householdId: 7,
  });
  assert.equal(location.scope.householdId, 7);
  assert.equal(location.values.type, 'RESIDENCE');

  const room = normalizeSupportingRecord('asset-rooms', {
    clientId,
    name: 'Sala',
    locationId: 3,
    isShared: true,
    householdId: 7,
  });
  assert.equal(room.values.locationId, 3);

  const movement = normalizeSupportingRecord('asset-movements', {
    clientId,
    assetId: 9,
    fromLocationId: 3,
    toLocationId: 4,
    fromStatus: 'AT_LOCATION',
    toStatus: 'IN_CUSTODY',
    movedAt: '2026-12-27T12:00:00.000Z',
    isShared: true,
    householdId: 7,
  });
  assert.equal(movement.values.assetId, 9);
  assert.equal(movement.values.toStatus, 'IN_CUSTODY');
  assert.equal(movement.scope.householdId, 7);

  assert.throws(
    () => normalizeSupportingRecord('asset-locations', {
      clientId,
      name: 'Casa',
      type: 'RESIDENCE',
      isShared: true,
    }),
    (error) => error instanceof HttpError &&
      error.code === 'invalid_finance_scope',
  );
});

test('custom account types require a name for their user-scoped records', () => {
  const accountType = normalizeSupportingRecord('account-types', {
    clientId,
    name: 'Cash envelope',
  });
  assert.equal(accountType.values.name, 'Cash envelope');

  assert.throws(
    () => normalizeSupportingRecord('account-types', {
      clientId,
      name: ' ',
    }),
    (error) => error instanceof HttpError &&
      error.code === 'invalid_account_type_name',
  );
});

test('supporting finance validators enforce local domain constraints', () => {
  const goal = normalizeSupportingRecord('savings-goals', {
    clientId,
    name: 'Emergency fund',
    targetAmount: 1000,
    currentSavedAmount: 100,
    accountIds: '[1,2]',
    isShared: false,
  });
  assert.equal(goal.values.accountIds, '[1,2]');

  assert.throws(
    () => normalizeSupportingRecord('subscriptions', {
      clientId,
      name: 'Internet',
      amount: 50,
      dueDay: 10,
      accountId: 1,
      isShared: false,
      autoPayment: true,
    }),
    (error) => error instanceof HttpError &&
      error.code === 'invalid_auto_payment_configuration',
  );
  assert.throws(
    () => normalizeSupportingRecord('personal-debts', {
      clientId,
      title: 'Loan',
      direction: 'TO_THIRD_PARTY',
      amount: 100,
      paidAmount: 101,
    }),
    (error) => error instanceof HttpError && error.code === 'invalid_debt_paid_amount',
  );
  assert.throws(
    () => normalizeSupportingRecord('household-settlements', {
      clientId,
      householdId: 9,
      fromMemberId: 'member-a',
      toMemberId: 'member-a',
      amount: 10,
      date: '2026-12-14',
    }),
    (error) => error instanceof HttpError && error.code === 'invalid_settlement_members',
  );
  assert.throws(
    () => normalizeSupportingRecord('card-payment-schedules', {
      clientId,
      accountId: 1,
      billingMonth: '2026-13',
      statementDate: '2026-12-01',
    }),
    (error) => error instanceof HttpError && error.code === 'invalid_billing_month',
  );
});
