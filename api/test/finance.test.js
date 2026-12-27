'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { HttpError } = require('../src/core/http');
const {
  normalizeAccount,
  normalizeTransaction,
  parseIncludeDeleted,
  parsePagination,
  parseVersion,
} = require('../src/modules/finance/service');

const clientId = 'c0a80123-4567-489a-8bcd-0123456789ab';

test('finance account payloads require a consistent household scope', () => {
  const account = normalizeAccount({
    clientId,
    name: 'Cash',
    type: 'Cash',
    balance: 100,
    currency: 'PEN',
    isShared: false,
  });
  assert.equal(account.householdId, null);
  assert.equal(account.balance, 100);

  assert.throws(
    () => normalizeAccount({
      clientId,
      name: 'Shared account',
      type: 'Checking',
      balance: 100,
      currency: 'PEN',
      isShared: true,
    }),
    (error) => error instanceof HttpError && error.code === 'invalid_account_scope',
  );
  assert.throws(
    () => normalizeAccount({
      clientId,
      name: 'Cash',
      type: 'Cash',
      balance: 100,
      currency: 'PEN',
      isShared: 'false',
    }),
    (error) => error instanceof HttpError && error.code === 'invalid_account_scope',
  );
});

test('finance transactions reject invalid types, household scope, and installment counts', () => {
  const base = {
    clientId,
    accountId: 1,
    amount: 25.5,
    type: 'EXPENSE',
    date: '2026-12-14T12:00:00.000Z',
    currency: 'PEN',
    isHousehold: false,
  };
  assert.equal(normalizeTransaction(base).type, 'EXPENSE');

  assert.throws(
    () => normalizeTransaction({ ...base, type: 'TRANSFER' }),
    (error) => error instanceof HttpError && error.code === 'invalid_transaction_type',
  );
  assert.throws(
    () => normalizeTransaction({ ...base, householdId: 7 }),
    (error) => error instanceof HttpError && error.code === 'invalid_transaction_scope',
  );
  assert.throws(
    () => normalizeTransaction({ ...base, installmentPaid: 1.5 }),
    (error) => error instanceof HttpError && error.code === 'invalid_installment_paid',
  );
  assert.throws(
    () => normalizeTransaction({ ...base, accountId: true }),
    (error) => error instanceof HttpError && error.code === 'invalid_account_id',
  );
  assert.throws(
    () => normalizeTransaction({ ...base, date: null }),
    (error) => error instanceof HttpError && error.code === 'invalid_transaction_date',
  );
  assert.throws(
    () => normalizeTransaction({ ...base, amount: -1 }),
    (error) => error instanceof HttpError && error.code === 'invalid_transaction_amount',
  );
  assert.throws(
    () => normalizeTransaction({ ...base, amount: 0 }),
    (error) => error instanceof HttpError && error.code === 'invalid_transaction_amount',
  );
});

test('finance sync versions must decode to exactly one SQL rowversion', () => {
  assert.equal(parseVersion(Buffer.from('12345678').toString('base64')).length, 8);
  assert.throws(
    () => parseVersion('not-a-version'),
    (error) => error instanceof HttpError && error.code === 'invalid_version',
  );
});

test('finance pagination is capped to avoid unbounded database reads', () => {
  assert.deepEqual(
    parsePagination(new URL('https://example.test/api?page=2&pageSize=50')),
    { page: 2, pageSize: 50, offset: 50 },
  );
  assert.throws(
    () => parsePagination(new URL('https://example.test/api?pageSize=1000')),
    (error) => error instanceof HttpError && error.code === 'invalid_page_size',
  );
  assert.throws(
    () => parsePagination(new URL('https://example.test/api?page=10001')),
    (error) => error instanceof HttpError && error.code === 'invalid_page',
  );
});

test('incremental finance reads include tombstones unless explicitly disabled', () => {
  const url = new URL(
    `https://example.test/api?afterVersion=${encodeURIComponent(
      Buffer.from('12345678').toString('base64'),
    )}`,
  );
  const version = parseVersion(url.searchParams.get('afterVersion'));
  assert.equal(parseIncludeDeleted(url, version), true);
  url.searchParams.set('includeDeleted', 'false');
  assert.equal(parseIncludeDeleted(url, version), false);
});
