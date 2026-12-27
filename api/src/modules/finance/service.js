'use strict';

const { getPool, sql } = require('../../core/database');
const { HttpError } = require('../../core/http');

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const TRANSACTION_TYPES = new Set([
  'INCOME',
  'EXPENSE',
  'REIMBURSEMENT',
]);
const MAX_PAGE_SIZE = 100;
const MAX_PAGE_NUMBER = 10000;
const MAX_PAYLOAD_BYTES = 64000;

function parseId(value, errorCode) {
  if (
    typeof value !== 'number' &&
    (typeof value !== 'string' || !/^[1-9]\d*$/.test(value))
  ) {
    throw new HttpError(400, errorCode);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 2147483647) {
    throw new HttpError(400, errorCode);
  }
  return parsed;
}

function optionalId(value, errorCode) {
  return value == null ? null : parseId(value, errorCode);
}

function requiredText(value, maximumLength, errorCode) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maximumLength) {
    throw new HttpError(400, errorCode);
  }
  return value.trim();
}

function optionalText(value, maximumLength, errorCode) {
  if (value == null || value === '') return null;
  return requiredText(value, maximumLength, errorCode);
}

function finiteNumber(value, errorCode, { minimum = -1e12, maximum = 1e12 } = {}) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < minimum ||
    value > maximum
  ) {
    throw new HttpError(400, errorCode);
  }
  return value;
}

function optionalDay(value, errorCode) {
  if (value == null) return null;
  if (typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < 1 ||
      value > 31) {
    throw new HttpError(400, errorCode);
  }
  return value;
}

function optionalBoolean(value, defaultValue, errorCode) {
  if (value == null) return defaultValue;
  if (typeof value !== 'boolean') throw new HttpError(400, errorCode);
  return value;
}

function parseHouseholdId(value) {
  return optionalId(value, 'invalid_household_id');
}

function assertPayloadSize(input) {
  if (Buffer.byteLength(JSON.stringify(input), 'utf8') > MAX_PAYLOAD_BYTES) {
    throw new HttpError(413, 'finance_payload_too_large');
  }
}

function parseClientId(value) {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new HttpError(400, 'invalid_client_id');
  }
  return value.toLowerCase();
}

function parseVersion(value) {
  if (value == null) return null;
  if (typeof value !== 'string') throw new HttpError(400, 'invalid_version');
  const version = Buffer.from(value, 'base64');
  const canonicalVersion = version.toString('base64');
  if (
    version.length !== 8 ||
    (value !== canonicalVersion && value !== canonicalVersion.replace(/=$/, ''))
  ) {
    throw new HttpError(400, 'invalid_version');
  }
  return version;
}

function normalizeAccount(input) {
  assertPayloadSize(input);
  if (typeof input.isShared !== 'boolean') {
    throw new HttpError(400, 'invalid_account_scope');
  }
  const isShared = input.isShared;
  const householdId = parseHouseholdId(input.householdId);
  if (isShared !== (householdId != null)) {
    throw new HttpError(400, 'invalid_account_scope');
  }

  const currency = typeof input.currency === 'string'
    ? input.currency.trim().toUpperCase()
    : '';
  if (!CURRENCY_PATTERN.test(currency)) {
    throw new HttpError(400, 'invalid_currency');
  }

  return {
    clientId: parseClientId(input.clientId),
    version: parseVersion(input.version),
    householdId,
    name: requiredText(input.name, 100, 'invalid_account_name'),
    type: requiredText(input.type, 50, 'invalid_account_type'),
    balance: finiteNumber(input.balance, 'invalid_account_balance'),
    currency,
    isShared,
    ownerMemberId: optionalText(input.ownerMemberId, 64, 'invalid_owner_member_id'),
    allowHouseholdPayments: optionalBoolean(
      input.allowHouseholdPayments,
      false,
      'invalid_account_options',
    ),
    statementDay: optionalDay(input.statementDay, 'invalid_statement_day'),
    paymentDueDay: optionalDay(input.paymentDueDay, 'invalid_payment_due_day'),
    installmentInterestRate: finiteNumber(
      input.installmentInterestRate ?? 0,
      'invalid_installment_interest_rate',
      { minimum: 0, maximum: 999 },
    ),
    installmentTea: finiteNumber(input.installmentTea ?? 0, 'invalid_installment_tea', {
      minimum: 0,
      maximum: 999,
    }),
    minimumPaymentPercentage: finiteNumber(
      input.minimumPaymentPercentage ?? 0,
      'invalid_minimum_payment_percentage',
      { minimum: 0, maximum: 100 },
    ),
    accountTypeId: optionalId(input.accountTypeId, 'invalid_account_type_id'),
    accountTypeName: optionalText(
      input.accountTypeName,
      100,
      'invalid_account_type_name',
    ),
    multiCurrency: optionalBoolean(input.multiCurrency, false, 'invalid_account_options'),
    availableForUse: optionalBoolean(
      input.availableForUse,
      true,
      'invalid_account_options',
    ),
    isPreferredForTransactions: optionalBoolean(
      input.isPreferredForTransactions,
      false,
      'invalid_account_options',
    ),
  };
}

function normalizeTransaction(input) {
  assertPayloadSize(input);
  const type = typeof input.type === 'string' ? input.type.trim().toUpperCase() : '';
  if (!TRANSACTION_TYPES.has(type)) {
    throw new HttpError(400, 'invalid_transaction_type');
  }
  const currency = typeof input.currency === 'string'
    ? input.currency.trim().toUpperCase()
    : 'PEN';
  if (!CURRENCY_PATTERN.test(currency)) {
    throw new HttpError(400, 'invalid_currency');
  }
  if (typeof input.date !== 'string' || !input.date.trim()) {
    throw new HttpError(400, 'invalid_transaction_date');
  }
  const transactionDate = new Date(input.date);
  if (!Number.isFinite(transactionDate.getTime())) {
    throw new HttpError(400, 'invalid_transaction_date');
  }

  const items = input.items == null ? null : input.items;
  if (
    items != null &&
    (!Array.isArray(items) ||
      items.length > 100 ||
      Buffer.byteLength(JSON.stringify(items), 'utf8') > 16000)
  ) {
    throw new HttpError(400, 'invalid_transaction_items');
  }
  const installmentPaid = input.installmentPaid == null ? 0 : input.installmentPaid;
  if (!Number.isInteger(installmentPaid) || installmentPaid < 0) {
    throw new HttpError(400, 'invalid_installment_paid');
  }
  const householdId = parseHouseholdId(input.householdId);
  if (
    typeof input.isHousehold !== 'boolean' ||
    (input.isHouseholdShared != null &&
      typeof input.isHouseholdShared !== 'boolean')
  ) {
    throw new HttpError(400, 'invalid_transaction_scope');
  }
  const isHousehold = input.isHousehold;
  const isHouseholdShared = input.isHouseholdShared === true;
  if (
    isHousehold !== (householdId != null) ||
    (isHouseholdShared && !isHousehold)
  ) {
    throw new HttpError(400, 'invalid_transaction_scope');
  }
  const amount = finiteNumber(input.amount, 'invalid_transaction_amount', {
    minimum: 0,
    maximum: 1e12,
  });
  if (amount === 0) throw new HttpError(400, 'invalid_transaction_amount');

  return {
    clientId: parseClientId(input.clientId),
    version: parseVersion(input.version),
    householdId,
    accountId: parseId(input.accountId, 'invalid_account_id'),
    categoryId: optionalId(input.categoryId, 'invalid_category_id'),
    categoryName: optionalText(input.categoryName, 200, 'invalid_category_name'),
    accountName: optionalText(input.accountName, 100, 'invalid_account_name'),
    amount,
    type,
    transactionDate,
    description: optionalText(input.description, 500, 'invalid_description'),
    storeName: optionalText(input.storeName, 200, 'invalid_store_name'),
    locationAddress: optionalText(input.locationAddress, 500, 'invalid_location'),
    latitude: input.latitude == null
      ? null
      : finiteNumber(input.latitude, 'invalid_coordinates', {
        minimum: -90,
        maximum: 90,
      }),
    longitude: input.longitude == null
      ? null
      : finiteNumber(input.longitude, 'invalid_coordinates', {
        minimum: -180,
        maximum: 180,
      }),
    paidBy: optionalText(input.paidBy, 100, 'invalid_paid_by'),
    memberId: optionalText(input.memberId, 64, 'invalid_member_id'),
    currency,
    isHousehold,
    isHouseholdShared,
    itemsJson: items == null ? null : JSON.stringify(items),
    installmentPlanId: optionalText(
      input.installmentPlanId,
      64,
      'invalid_installment_plan_id',
    ),
    installmentTotal: input.installmentTotal == null
      ? null
      : parseId(input.installmentTotal, 'invalid_installment_total'),
    installmentPaid,
    installmentAmount: input.installmentAmount == null
      ? null
      : finiteNumber(input.installmentAmount, 'invalid_installment_amount'),
    installmentOriginalAmount: input.installmentOriginalAmount == null
      ? null
      : finiteNumber(
        input.installmentOriginalAmount,
        'invalid_installment_original_amount',
      ),
    installmentCurrency: input.installmentCurrency == null
      ? null
      : String(input.installmentCurrency).trim().toUpperCase(),
    installmentStartDate: parseOptionalDate(input.installmentStartDate, 'invalid_installment_start_date'),
    installmentTea: input.installmentTea == null
      ? null
      : finiteNumber(input.installmentTea, 'invalid_installment_tea', {
        minimum: 0,
        maximum: 999,
      }),
    installmentPrincipalRemaining: input.installmentPrincipalRemaining == null
      ? null
      : finiteNumber(
        input.installmentPrincipalRemaining,
        'invalid_installment_principal',
      ),
    transactionMethod: optionalText(input.transactionMethod, 100, 'invalid_transaction_method'),
    transferId: optionalText(input.transferId, 64, 'invalid_transfer_id'),
    transferAccountId: optionalId(input.transferAccountId, 'invalid_transfer_account_id'),
    accountAmount: input.accountAmount == null
      ? null
      : finiteNumber(input.accountAmount, 'invalid_account_amount'),
    exchangeRate: input.exchangeRate == null
      ? null
      : finiteNumber(input.exchangeRate, 'invalid_exchange_rate', {
        minimum: 0,
        maximum: 1e9,
      }),
    exchangeRateSource: optionalText(input.exchangeRateSource, 50, 'invalid_exchange_rate_source'),
    exchangeRateProvider: optionalText(input.exchangeRateProvider, 100, 'invalid_exchange_rate_provider'),
    exchangeRateDate: parseOptionalDate(input.exchangeRateDate, 'invalid_exchange_rate_date'),
    subscriptionId: optionalId(input.subscriptionId, 'invalid_subscription_id'),
    subscriptionDueDate: parseOptionalDate(input.subscriptionDueDate, 'invalid_subscription_due_date'),
    reimbursementDebtId: optionalId(input.reimbursementDebtId, 'invalid_reimbursement_debt_id'),
  };
}

function parseOptionalDate(value, errorCode) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') throw new HttpError(400, errorCode);
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new HttpError(400, errorCode);
  return date;
}

function parsePagination(url) {
  const page = Number(url.searchParams.get('page') || 1);
  const pageSize = Number(url.searchParams.get('pageSize') || 20);
  if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE_NUMBER) {
    throw new HttpError(400, 'invalid_page');
  }
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
    throw new HttpError(400, 'invalid_page_size');
  }
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function asVersion(value) {
  return Buffer.from(value).toString('base64');
}

function query(transaction, statement, params = []) {
  const request = new sql.Request(transaction);
  for (const [name, type, value] of params) request.input(name, type, value);
  return request.query(statement);
}

async function assertHouseholdMember(transaction, userId, householdId) {
  if (householdId == null) return;
  const result = await query(transaction, `
    SELECT 1 AS IsMember
    FROM dbo.BnkHouseholdMembers
    WHERE HouseholdId = @householdId AND UserId = @userId;
  `, [
    ['householdId', sql.Int, householdId],
    ['userId', sql.Int, userId],
  ]);
  if (result.recordset.length === 0) throw new HttpError(403, 'household_access_denied');
}

async function assertCanManageRecord(transaction, userId, row) {
  if (row.HouseholdId == null || row.OwnerUserId === userId) return;
  const result = await query(transaction, `
    SELECT Role
    FROM dbo.BnkHouseholdMembers
    WHERE HouseholdId = @householdId AND UserId = @userId;
  `, [
    ['householdId', sql.Int, row.HouseholdId],
    ['userId', sql.Int, userId],
  ]);
  const role = result.recordset[0]?.Role?.toUpperCase();
  if (!['ADMIN', 'OWNER'].includes(role)) {
    throw new HttpError(403, 'finance_admin_required');
  }
}

function mapAccount(row) {
  return {
    accountId: row.AccountId,
    clientId: row.ClientId,
    householdId: row.HouseholdId,
    name: row.Name,
    type: row.Type,
    balance: Number(row.Balance),
    currency: row.Currency,
    isShared: row.IsShared,
    ownerMemberId: row.OwnerMemberId,
    allowHouseholdPayments: row.AllowHouseholdPayments,
    statementDay: row.StatementDay,
    paymentDueDay: row.PaymentDueDay,
    installmentInterestRate: Number(row.InstallmentInterestRate),
    installmentTea: Number(row.InstallmentTea),
    minimumPaymentPercentage: Number(row.MinimumPaymentPercentage),
    accountTypeId: row.AccountTypeId,
    accountTypeName: row.AccountTypeName,
    multiCurrency: row.MultiCurrency,
    availableForUse: row.AvailableForUse,
    isPreferredForTransactions: row.IsPreferredForTransactions,
    updatedAt: row.UpdatedAt.toISOString(),
    deletedAt: row.DeletedAt?.toISOString() ?? null,
    version: asVersion(row.Version),
  };
}

function mapTransaction(row) {
  return {
    transactionId: row.TransactionId,
    clientId: row.ClientId,
    householdId: row.HouseholdId,
    accountId: row.AccountId,
    categoryId: row.CategoryId,
    categoryName: row.CategoryName,
    accountName: row.AccountName,
    amount: Number(row.Amount),
    type: row.Type,
    date: row.TransactionDate.toISOString(),
    description: row.Description,
    storeName: row.StoreName,
    locationAddress: row.LocationAddress,
    latitude: row.Latitude == null ? null : Number(row.Latitude),
    longitude: row.Longitude == null ? null : Number(row.Longitude),
    paidBy: row.PaidBy,
    memberId: row.MemberId,
    currency: row.Currency,
    isHousehold: row.IsHousehold,
    isHouseholdShared: row.IsHouseholdShared,
    items: row.ItemsJson == null ? null : JSON.parse(row.ItemsJson),
    installmentPlanId: row.InstallmentPlanId,
    installmentTotal: row.InstallmentTotal,
    installmentPaid: row.InstallmentPaid,
    installmentAmount: row.InstallmentAmount == null
      ? null
      : Number(row.InstallmentAmount),
    installmentOriginalAmount: row.InstallmentOriginalAmount == null
      ? null
      : Number(row.InstallmentOriginalAmount),
    installmentCurrency: row.InstallmentCurrency,
    installmentStartDate: row.InstallmentStartDate?.toISOString().slice(0, 10) ?? null,
    installmentTea: row.InstallmentTea == null ? null : Number(row.InstallmentTea),
    installmentPrincipalRemaining: row.InstallmentPrincipalRemaining == null
      ? null
      : Number(row.InstallmentPrincipalRemaining),
    transactionMethod: row.TransactionMethod,
    transferId: row.TransferId,
    transferAccountId: row.TransferAccountId,
    accountAmount: row.AccountAmount == null ? null : Number(row.AccountAmount),
    exchangeRate: row.ExchangeRate == null ? null : Number(row.ExchangeRate),
    exchangeRateSource: row.ExchangeRateSource,
    exchangeRateProvider: row.ExchangeRateProvider,
    exchangeRateDate: row.ExchangeRateDate?.toISOString().slice(0, 10) ?? null,
    subscriptionId: row.SubscriptionId,
    subscriptionDueDate: row.SubscriptionDueDate?.toISOString().slice(0, 10) ?? null,
    reimbursementDebtId: row.ReimbursementDebtId,
    updatedAt: row.UpdatedAt.toISOString(),
    deletedAt: row.DeletedAt?.toISOString() ?? null,
    version: asVersion(row.Version),
  };
}

function nullableNumberEquals(actual, expected) {
  return actual == null
    ? expected == null
    : expected != null && Number(actual) === Number(expected);
}

function nullableDateEquals(actual, expected) {
  return actual == null
    ? expected == null
    : expected != null && actual.getTime() === expected.getTime();
}

function accountMatches(row, account) {
  return row.HouseholdId === account.householdId &&
    row.Name === account.name &&
    row.Type === account.type &&
    nullableNumberEquals(row.Balance, account.balance) &&
    row.Currency === account.currency &&
    row.IsShared === account.isShared &&
    row.OwnerMemberId === account.ownerMemberId &&
    row.AllowHouseholdPayments === account.allowHouseholdPayments &&
    row.StatementDay === account.statementDay &&
    row.PaymentDueDay === account.paymentDueDay &&
    nullableNumberEquals(row.InstallmentInterestRate, account.installmentInterestRate) &&
    nullableNumberEquals(row.InstallmentTea, account.installmentTea) &&
    nullableNumberEquals(row.MinimumPaymentPercentage, account.minimumPaymentPercentage) &&
    row.AccountTypeId === account.accountTypeId &&
    row.AccountTypeName === account.accountTypeName &&
    row.MultiCurrency === account.multiCurrency &&
    row.AvailableForUse === account.availableForUse &&
    row.IsPreferredForTransactions === account.isPreferredForTransactions;
}

function transactionMatches(row, record) {
  return row.HouseholdId === record.householdId &&
    row.AccountId === record.accountId &&
    row.CategoryId === record.categoryId &&
    row.CategoryName === record.categoryName &&
    row.AccountName === record.accountName &&
    nullableNumberEquals(row.Amount, record.amount) &&
    row.Type === record.type &&
    nullableDateEquals(row.TransactionDate, record.transactionDate) &&
    row.Description === record.description &&
    row.StoreName === record.storeName &&
    row.LocationAddress === record.locationAddress &&
    nullableNumberEquals(row.Latitude, record.latitude) &&
    nullableNumberEquals(row.Longitude, record.longitude) &&
    row.PaidBy === record.paidBy &&
    row.MemberId === record.memberId &&
    row.Currency === record.currency &&
    row.IsHousehold === record.isHousehold &&
    row.IsHouseholdShared === record.isHouseholdShared &&
    row.ItemsJson === record.itemsJson &&
    row.InstallmentPlanId === record.installmentPlanId &&
    row.InstallmentTotal === record.installmentTotal &&
    row.InstallmentPaid === record.installmentPaid &&
    nullableNumberEquals(row.InstallmentAmount, record.installmentAmount) &&
    nullableNumberEquals(row.InstallmentOriginalAmount, record.installmentOriginalAmount) &&
    row.InstallmentCurrency === record.installmentCurrency &&
    nullableDateEquals(
      row.InstallmentStartDate,
      record.installmentStartDate,
    ) &&
    nullableNumberEquals(row.InstallmentTea, record.installmentTea) &&
    nullableNumberEquals(
      row.InstallmentPrincipalRemaining,
      record.installmentPrincipalRemaining,
    ) &&
    row.TransactionMethod === record.transactionMethod &&
    row.TransferId === record.transferId &&
    row.TransferAccountId === record.transferAccountId &&
    nullableNumberEquals(row.AccountAmount, record.accountAmount) &&
    nullableNumberEquals(row.ExchangeRate, record.exchangeRate) &&
    row.ExchangeRateSource === record.exchangeRateSource &&
    row.ExchangeRateProvider === record.exchangeRateProvider &&
    nullableDateEquals(row.ExchangeRateDate, record.exchangeRateDate) &&
    row.SubscriptionId === record.subscriptionId &&
    nullableDateEquals(row.SubscriptionDueDate, record.subscriptionDueDate) &&
    row.ReimbursementDebtId === record.reimbursementDebtId;
}

function buildParams(record, userId) {
  return [
    ['clientId', sql.UniqueIdentifier, record.clientId],
    ['userId', sql.Int, userId],
    ['householdId', sql.Int, record.householdId],
    ['name', sql.NVarChar(100), record.name],
    ['type', sql.NVarChar(50), record.type],
    ['balance', sql.Decimal(19, 4), record.balance],
    ['currency', sql.Char(3), record.currency],
    ['isShared', sql.Bit, record.isShared],
    ['ownerMemberId', sql.NVarChar(64), record.ownerMemberId],
    ['allowHouseholdPayments', sql.Bit, record.allowHouseholdPayments],
    ['statementDay', sql.TinyInt, record.statementDay],
    ['paymentDueDay', sql.TinyInt, record.paymentDueDay],
    ['installmentInterestRate', sql.Decimal(9, 6), record.installmentInterestRate],
    ['installmentTea', sql.Decimal(9, 6), record.installmentTea],
    ['minimumPaymentPercentage', sql.Decimal(9, 6), record.minimumPaymentPercentage],
    ['accountTypeId', sql.Int, record.accountTypeId],
    ['accountTypeName', sql.NVarChar(100), record.accountTypeName],
    ['multiCurrency', sql.Bit, record.multiCurrency],
    ['availableForUse', sql.Bit, record.availableForUse],
    ['isPreferredForTransactions', sql.Bit, record.isPreferredForTransactions],
  ];
}

async function validateAccountType(transaction, ownerUserId, account) {
  if (account.accountTypeId == null) return;
  const result = await query(transaction, `
    SELECT Name
    FROM dbo.CF_FinanceAccountTypes
    WHERE AccountTypeId = @accountTypeId
      AND OwnerUserId = @ownerUserId
      AND DeletedAt IS NULL;
  `, [
    ['accountTypeId', sql.Int, account.accountTypeId],
    ['ownerUserId', sql.Int, ownerUserId],
  ]);
  if (result.recordset.length === 0) {
    throw new HttpError(400, 'invalid_account_type_id');
  }
  account.accountTypeName = result.recordset[0].Name;
}

async function upsertAccount(userIdInput, input) {
  const userId = parseId(userIdInput, 'invalid_access_token');
  const account = normalizeAccount(input);
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();

  try {
    await assertHouseholdMember(transaction, userId, account.householdId);
    const existing = await query(transaction, `
      SELECT *
      FROM dbo.CF_FinanceAccounts WITH (UPDLOCK, HOLDLOCK)
      WHERE ClientId = @clientId
        AND DeletedAt IS NULL
        AND (
          (HouseholdId IS NULL AND OwnerUserId = @userId)
          OR EXISTS (
            SELECT 1 FROM dbo.BnkHouseholdMembers AS hm
            WHERE hm.HouseholdId = dbo.CF_FinanceAccounts.HouseholdId
              AND hm.UserId = @userId
          )
        );
    `, [
      ['clientId', sql.UniqueIdentifier, account.clientId],
      ['userId', sql.Int, userId],
    ]);

    const current = existing.recordset[0];
    await validateAccountType(
      transaction,
      current?.OwnerUserId ?? userId,
      account,
    );

    let result;
    if (existing.recordset.length > 0) {
      await assertCanManageRecord(transaction, userId, current);
      if (current.HouseholdId !== account.householdId &&
          current.OwnerUserId !== userId) {
        throw new HttpError(403, 'finance_scope_change_denied');
      }
      if (!account.version && accountMatches(current, account)) {
        result = { recordset: [current] };
      } else if (!account.version || !Buffer.from(current.Version).equals(account.version)) {
        throw new HttpError(409, 'finance_record_conflict');
      } else {
        result = await query(transaction, `
        UPDATE dbo.CF_FinanceAccounts
        SET HouseholdId = @householdId,
            Name = @name,
            Type = @type,
            Balance = @balance,
            Currency = @currency,
            IsShared = @isShared,
            OwnerMemberId = @ownerMemberId,
            AllowHouseholdPayments = @allowHouseholdPayments,
            StatementDay = @statementDay,
            PaymentDueDay = @paymentDueDay,
            InstallmentInterestRate = @installmentInterestRate,
            InstallmentTea = @installmentTea,
            MinimumPaymentPercentage = @minimumPaymentPercentage,
            AccountTypeId = @accountTypeId,
            AccountTypeName = @accountTypeName,
            MultiCurrency = @multiCurrency,
            AvailableForUse = @availableForUse,
            IsPreferredForTransactions = @isPreferredForTransactions,
            UpdatedAt = SYSUTCDATETIME(),
            DeletedAt = NULL
        OUTPUT INSERTED.*
        WHERE AccountId = @accountId AND Version = @version;
      `, [
        ...buildParams(account, current.OwnerUserId),
        ['accountId', sql.Int, current.AccountId],
        ['version', sql.Binary(8), account.version],
      ]);
        if (result.recordset.length === 0) {
          throw new HttpError(409, 'finance_record_conflict');
        }
      }
    } else {
      result = await query(transaction, `
        INSERT INTO dbo.CF_FinanceAccounts (
          ClientId, OwnerUserId, HouseholdId, Name, Type, Balance, Currency,
          IsShared, OwnerMemberId, AllowHouseholdPayments, StatementDay,
          PaymentDueDay, InstallmentInterestRate, InstallmentTea,
          MinimumPaymentPercentage, AccountTypeId, AccountTypeName, MultiCurrency,
          AvailableForUse, IsPreferredForTransactions
        )
        OUTPUT INSERTED.*
        VALUES (
          @clientId, @userId, @householdId, @name, @type, @balance, @currency,
          @isShared, @ownerMemberId, @allowHouseholdPayments, @statementDay,
          @paymentDueDay, @installmentInterestRate, @installmentTea,
          @minimumPaymentPercentage, @accountTypeId, @accountTypeName, @multiCurrency,
          @availableForUse, @isPreferredForTransactions
        );
      `, buildParams(account, userId));
    }

    await transaction.commit();
    return {
      status: existing.recordset.length > 0 ? 200 : 201,
      account: mapAccount(result.recordset[0]),
    };
  } catch (error) {
    try {
      await transaction.rollback();
    } catch (rollbackError) {
      error.rollbackError = rollbackError;
    }
    if (error instanceof HttpError) throw error;
    if (error.number === 2601 || error.number === 2627) {
      throw new HttpError(409, 'finance_record_conflict');
    }
    if (error.number === 547) throw new HttpError(400, 'invalid_finance_reference');
    throw error;
  }
}

async function listAccounts(userIdInput, url) {
  const userId = parseId(userIdInput, 'invalid_access_token');
  const { page, pageSize, offset } = parsePagination(url);
  const afterVersion = parseVersion(url.searchParams.get('afterVersion'));
  const includeDeleted = parseIncludeDeleted(url, afterVersion);
  const pool = await getPool();
  const request = pool.request()
    .input('userId', sql.Int, userId)
    .input('offset', sql.Int, offset)
    .input('pageSize', sql.Int, pageSize + 1)
    .input('includeDeleted', sql.Bit, includeDeleted)
    .input('afterVersion', sql.Binary(8), afterVersion);
  const result = await request.query(`
      SELECT *
      FROM dbo.CF_FinanceAccounts AS a
      WHERE (@includeDeleted = 1 OR a.DeletedAt IS NULL)
        AND (@afterVersion IS NULL OR a.Version > @afterVersion)
        AND (
          (a.HouseholdId IS NULL AND a.OwnerUserId = @userId)
          OR EXISTS (
            SELECT 1 FROM dbo.BnkHouseholdMembers AS hm
            WHERE hm.HouseholdId = a.HouseholdId AND hm.UserId = @userId
          )
        )
      ORDER BY ${afterVersion ? 'a.Version' : 'a.AccountId'}
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;
    `);
  const hasMore = result.recordset.length > pageSize;
  const rows = result.recordset.slice(0, pageSize);
  const records = rows.map(mapAccount);
  return {
    accounts: records,
    page,
    pageSize,
    hasMore,
    nextVersion: afterVersion && records.length > 0
      ? records[records.length - 1].version
      : null,
  };
}

function parseIncludeDeleted(url, afterVersion) {
  const value = url.searchParams.get('includeDeleted');
  if (value == null) return afterVersion != null;
  if (value !== 'true' && value !== 'false') {
    throw new HttpError(400, 'invalid_include_deleted');
  }
  return value === 'true';
}

function buildTransactionParams(record, userId) {
  return [
    ['clientId', sql.UniqueIdentifier, record.clientId],
    ['userId', sql.Int, userId],
    ['householdId', sql.Int, record.householdId],
    ['accountId', sql.Int, record.accountId],
    ['categoryId', sql.Int, record.categoryId],
    ['categoryName', sql.NVarChar(200), record.categoryName],
    ['accountName', sql.NVarChar(100), record.accountName],
    ['amount', sql.Decimal(19, 4), record.amount],
    ['type', sql.VarChar(20), record.type],
    ['transactionDate', sql.DateTime2(3), record.transactionDate],
    ['description', sql.NVarChar(500), record.description],
    ['storeName', sql.NVarChar(200), record.storeName],
    ['locationAddress', sql.NVarChar(500), record.locationAddress],
    ['latitude', sql.Decimal(9, 6), record.latitude],
    ['longitude', sql.Decimal(9, 6), record.longitude],
    ['paidBy', sql.NVarChar(100), record.paidBy],
    ['memberId', sql.NVarChar(64), record.memberId],
    ['currency', sql.Char(3), record.currency],
    ['isHousehold', sql.Bit, record.isHousehold],
    ['isHouseholdShared', sql.Bit, record.isHouseholdShared],
    ['itemsJson', sql.NVarChar(sql.MAX), record.itemsJson],
    ['installmentPlanId', sql.NVarChar(64), record.installmentPlanId],
    ['installmentTotal', sql.Int, record.installmentTotal],
    ['installmentPaid', sql.Int, record.installmentPaid],
    ['installmentAmount', sql.Decimal(19, 4), record.installmentAmount],
    ['installmentOriginalAmount', sql.Decimal(19, 4), record.installmentOriginalAmount],
    ['installmentCurrency', sql.Char(3), record.installmentCurrency],
    ['installmentStartDate', sql.Date, record.installmentStartDate],
    ['installmentTea', sql.Decimal(9, 6), record.installmentTea],
    ['installmentPrincipalRemaining', sql.Decimal(19, 4), record.installmentPrincipalRemaining],
    ['transactionMethod', sql.NVarChar(100), record.transactionMethod],
    ['transferId', sql.NVarChar(64), record.transferId],
    ['transferAccountId', sql.Int, record.transferAccountId],
    ['accountAmount', sql.Decimal(19, 4), record.accountAmount],
    ['exchangeRate', sql.Decimal(19, 8), record.exchangeRate],
    ['exchangeRateSource', sql.NVarChar(50), record.exchangeRateSource],
    ['exchangeRateProvider', sql.NVarChar(100), record.exchangeRateProvider],
    ['exchangeRateDate', sql.Date, record.exchangeRateDate],
    ['subscriptionId', sql.Int, record.subscriptionId],
    ['subscriptionDueDate', sql.Date, record.subscriptionDueDate],
    ['reimbursementDebtId', sql.Int, record.reimbursementDebtId],
  ];
}

async function validateTransactionReferences(transaction, userId, record) {
  await assertHouseholdMember(transaction, userId, record.householdId);
  const account = await query(transaction, `
    SELECT AccountId
    FROM dbo.CF_FinanceAccounts AS a
    WHERE a.AccountId = @accountId
      AND a.DeletedAt IS NULL
      AND (
        (a.HouseholdId IS NULL AND a.OwnerUserId = @userId
          AND (@householdId IS NULL OR a.AllowHouseholdPayments = 1))
        OR (
          a.HouseholdId = @householdId
          AND EXISTS (
            SELECT 1 FROM dbo.BnkHouseholdMembers AS hm
            WHERE hm.HouseholdId = a.HouseholdId AND hm.UserId = @userId
          )
        )
      );
  `, [
    ['accountId', sql.Int, record.accountId],
    ['userId', sql.Int, userId],
    ['householdId', sql.Int, record.householdId],
  ]);
  if (account.recordset.length === 0) throw new HttpError(400, 'invalid_account_id');

  if (record.transferAccountId != null) {
    if (record.transferAccountId === record.accountId) {
      throw new HttpError(400, 'invalid_transfer_account_id');
    }
    const transferAccount = await query(transaction, `
      SELECT AccountId
      FROM dbo.CF_FinanceAccounts AS a
      WHERE a.AccountId = @transferAccountId
        AND a.DeletedAt IS NULL
        AND (
          (a.HouseholdId IS NULL AND a.OwnerUserId = @userId
            AND (@householdId IS NULL OR a.AllowHouseholdPayments = 1))
          OR (
            a.HouseholdId = @householdId
            AND EXISTS (
              SELECT 1 FROM dbo.BnkHouseholdMembers AS hm
              WHERE hm.HouseholdId = a.HouseholdId AND hm.UserId = @userId
            )
          )
        );
    `, [
      ['transferAccountId', sql.Int, record.transferAccountId],
      ['userId', sql.Int, userId],
      ['householdId', sql.Int, record.householdId],
    ]);
    if (transferAccount.recordset.length === 0) {
      throw new HttpError(400, 'invalid_transfer_account_id');
    }
  }

  if (record.categoryId != null) {
    const category = await query(transaction, `
      SELECT CategoryId
      FROM dbo.BnkCategories AS c
      WHERE c.CategoryId = @categoryId
        AND (
          (c.HouseholdId IS NULL AND (c.UserId IS NULL OR c.UserId = @userId))
          OR EXISTS (
            SELECT 1 FROM dbo.BnkHouseholdMembers AS hm
            WHERE hm.HouseholdId = c.HouseholdId AND hm.UserId = @userId
          )
        );
    `, [
      ['categoryId', sql.Int, record.categoryId],
      ['userId', sql.Int, userId],
    ]);
    if (category.recordset.length === 0) throw new HttpError(400, 'invalid_category_id');
  }
}

async function upsertTransaction(userIdInput, input) {
  const userId = parseId(userIdInput, 'invalid_access_token');
  const record = normalizeTransaction(input);
  if (record.installmentPaid < 0 ||
      (record.installmentTotal != null &&
        record.installmentPaid > record.installmentTotal) ||
      (record.installmentCurrency != null &&
        !CURRENCY_PATTERN.test(record.installmentCurrency))) {
    throw new HttpError(400, 'invalid_installment_details');
  }

  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    await validateTransactionReferences(transaction, userId, record);
    const existing = await query(transaction, `
      SELECT *
      FROM dbo.CF_FinanceTransactions WITH (UPDLOCK, HOLDLOCK)
      WHERE ClientId = @clientId
        AND DeletedAt IS NULL
        AND (
          (HouseholdId IS NULL AND OwnerUserId = @userId)
          OR EXISTS (
            SELECT 1 FROM dbo.BnkHouseholdMembers AS hm
            WHERE hm.HouseholdId = dbo.CF_FinanceTransactions.HouseholdId
              AND hm.UserId = @userId
          )
        );
    `, [
      ['clientId', sql.UniqueIdentifier, record.clientId],
      ['userId', sql.Int, userId],
    ]);

    const params = buildTransactionParams(record, userId);
    let result;
    if (existing.recordset.length > 0) {
      const current = existing.recordset[0];
      await assertCanManageRecord(transaction, userId, current);
      if (current.HouseholdId !== record.householdId &&
          current.OwnerUserId !== userId) {
        throw new HttpError(403, 'finance_scope_change_denied');
      }
      if (!record.version && transactionMatches(current, record)) {
        result = { recordset: [current] };
      } else if (!record.version || !Buffer.from(current.Version).equals(record.version)) {
        throw new HttpError(409, 'finance_record_conflict');
      } else {
        params[1] = ['userId', sql.Int, current.OwnerUserId];
        result = await query(transaction, `
        UPDATE dbo.CF_FinanceTransactions
        SET HouseholdId = @householdId,
            AccountId = @accountId,
            CategoryId = @categoryId,
            CategoryName = @categoryName,
            AccountName = @accountName,
            Amount = @amount,
            Type = @type,
            TransactionDate = @transactionDate,
            Description = @description,
            StoreName = @storeName,
            LocationAddress = @locationAddress,
            Latitude = @latitude,
            Longitude = @longitude,
            PaidBy = @paidBy,
            MemberId = @memberId,
            Currency = @currency,
            IsHousehold = @isHousehold,
            IsHouseholdShared = @isHouseholdShared,
            ItemsJson = @itemsJson,
            InstallmentPlanId = @installmentPlanId,
            InstallmentTotal = @installmentTotal,
            InstallmentPaid = @installmentPaid,
            InstallmentAmount = @installmentAmount,
            InstallmentOriginalAmount = @installmentOriginalAmount,
            InstallmentCurrency = @installmentCurrency,
            InstallmentStartDate = @installmentStartDate,
            InstallmentTea = @installmentTea,
            InstallmentPrincipalRemaining = @installmentPrincipalRemaining,
            TransactionMethod = @transactionMethod,
            TransferId = @transferId,
            TransferAccountId = @transferAccountId,
            AccountAmount = @accountAmount,
            ExchangeRate = @exchangeRate,
            ExchangeRateSource = @exchangeRateSource,
            ExchangeRateProvider = @exchangeRateProvider,
            ExchangeRateDate = @exchangeRateDate,
            SubscriptionId = @subscriptionId,
            SubscriptionDueDate = @subscriptionDueDate,
            ReimbursementDebtId = @reimbursementDebtId,
            UpdatedAt = SYSUTCDATETIME(),
            DeletedAt = NULL
        OUTPUT INSERTED.*
        WHERE TransactionId = @transactionId AND Version = @version;
      `, [
        ...params,
        ['transactionId', sql.Int, current.TransactionId],
        ['version', sql.Binary(8), record.version],
      ]);
        if (result.recordset.length === 0) {
          throw new HttpError(409, 'finance_record_conflict');
        }
      }
    } else {
      result = await query(transaction, `
        INSERT INTO dbo.CF_FinanceTransactions (
          ClientId, OwnerUserId, HouseholdId, AccountId, CategoryId,
          CategoryName, AccountName, Amount, Type, TransactionDate,
          Description, StoreName, LocationAddress, Latitude, Longitude,
          PaidBy, MemberId, Currency, IsHousehold, IsHouseholdShared,
          ItemsJson, InstallmentPlanId, InstallmentTotal, InstallmentPaid,
          InstallmentAmount, InstallmentOriginalAmount, InstallmentCurrency,
          InstallmentStartDate, InstallmentTea, InstallmentPrincipalRemaining,
          TransactionMethod, TransferId, TransferAccountId, AccountAmount,
          ExchangeRate, ExchangeRateSource, ExchangeRateProvider, ExchangeRateDate,
          SubscriptionId, SubscriptionDueDate, ReimbursementDebtId
        )
        OUTPUT INSERTED.*
        VALUES (
          @clientId, @userId, @householdId, @accountId, @categoryId,
          @categoryName, @accountName, @amount, @type, @transactionDate,
          @description, @storeName, @locationAddress, @latitude, @longitude,
          @paidBy, @memberId, @currency, @isHousehold, @isHouseholdShared,
          @itemsJson, @installmentPlanId, @installmentTotal, @installmentPaid,
          @installmentAmount, @installmentOriginalAmount, @installmentCurrency,
          @installmentStartDate, @installmentTea, @installmentPrincipalRemaining,
          @transactionMethod, @transferId, @transferAccountId, @accountAmount,
          @exchangeRate, @exchangeRateSource, @exchangeRateProvider, @exchangeRateDate,
          @subscriptionId, @subscriptionDueDate, @reimbursementDebtId
        );
      `, params);
    }
    await transaction.commit();
    return {
      status: existing.recordset.length > 0 ? 200 : 201,
      transaction: mapTransaction(result.recordset[0]),
    };
  } catch (error) {
    try {
      await transaction.rollback();
    } catch (rollbackError) {
      error.rollbackError = rollbackError;
    }
    if (error instanceof HttpError) throw error;
    if (error.number === 2601 || error.number === 2627) {
      throw new HttpError(409, 'finance_record_conflict');
    }
    if (error.number === 547) throw new HttpError(400, 'invalid_finance_reference');
    throw error;
  }
}

async function listTransactions(userIdInput, url) {
  const userId = parseId(userIdInput, 'invalid_access_token');
  const { page, pageSize, offset } = parsePagination(url);
  const afterVersion = parseVersion(url.searchParams.get('afterVersion'));
  const includeDeleted = parseIncludeDeleted(url, afterVersion);
  const scope = (url.searchParams.get('scope') || 'ALL').trim().toUpperCase();
  if (!['ALL', 'PERSONAL', 'HOUSEHOLD'].includes(scope)) {
    throw new HttpError(400, 'invalid_scope');
  }
  const type = url.searchParams.get('type')?.trim().toUpperCase() || null;
  if (type != null && !TRANSACTION_TYPES.has(type)) {
    throw new HttpError(400, 'invalid_transaction_type');
  }
  const accountId = optionalId(
    url.searchParams.get('accountId'),
    'invalid_account_id',
  );
  const categoryId = optionalId(
    url.searchParams.get('categoryId'),
    'invalid_category_id',
  );
  const search = url.searchParams.get('search')?.trim() || null;
  if (search != null && search.length > 100) throw new HttpError(400, 'invalid_search');
  const pool = await getPool();
  const request = pool.request()
    .input('userId', sql.Int, userId)
    .input('offset', sql.Int, offset)
    .input('pageSize', sql.Int, pageSize + 1)
    .input('type', sql.VarChar(20), type)
    .input('accountId', sql.Int, accountId)
    .input('categoryId', sql.Int, categoryId)
    .input('search', sql.NVarChar(202), search == null ? null : `%${search}%`)
    .input('scope', sql.VarChar(16), scope)
    .input('includeDeleted', sql.Bit, includeDeleted)
    .input('afterVersion', sql.Binary(8), afterVersion);
  const result = await request.query(`
    SELECT *
    FROM dbo.CF_FinanceTransactions AS t
    WHERE (@includeDeleted = 1 OR t.DeletedAt IS NULL)
      AND (@afterVersion IS NULL OR t.Version > @afterVersion)
      AND (
        (t.HouseholdId IS NULL AND t.OwnerUserId = @userId)
        OR EXISTS (
          SELECT 1 FROM dbo.BnkHouseholdMembers AS hm
          WHERE hm.HouseholdId = t.HouseholdId AND hm.UserId = @userId
        )
      )
      AND (
        @scope = 'ALL'
        OR (@scope = 'PERSONAL' AND t.HouseholdId IS NULL)
        OR (@scope = 'HOUSEHOLD' AND t.HouseholdId IS NOT NULL)
      )
      AND (@type IS NULL OR t.Type = @type)
      AND (@accountId IS NULL OR t.AccountId = @accountId)
      AND (@categoryId IS NULL OR t.CategoryId = @categoryId)
      AND (
        @search IS NULL
        OR t.Description LIKE @search
        OR t.StoreName LIKE @search
        OR t.CategoryName LIKE @search
      )
    ORDER BY ${afterVersion ? 't.Version' : 't.TransactionDate DESC, t.TransactionId DESC'}
    OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;
  `);
  const hasMore = result.recordset.length > pageSize;
  const rows = result.recordset.slice(0, pageSize);
  return {
    transactions: rows.map(mapTransaction),
    page,
    pageSize,
    hasMore,
    nextVersion: afterVersion && rows.length > 0
      ? asVersion(rows[rows.length - 1].Version)
      : null,
  };
}

async function softDeleteRecord(userIdInput, clientIdInput, versionInput, entity) {
  const userId = parseId(userIdInput, 'invalid_access_token');
  const clientId = parseClientId(clientIdInput);
  const version = parseVersion(versionInput);
  if (!version) throw new HttpError(400, 'invalid_version');

  const table = entity === 'account'
    ? 'dbo.CF_FinanceAccounts'
    : 'dbo.CF_FinanceTransactions';
  const idColumn = entity === 'account' ? 'AccountId' : 'TransactionId';
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    const currentResult = await query(transaction, `
      SELECT *
      FROM ${table} WITH (UPDLOCK, HOLDLOCK)
      WHERE ClientId = @clientId
        AND (
          (HouseholdId IS NULL AND OwnerUserId = @userId)
          OR EXISTS (
            SELECT 1 FROM dbo.BnkHouseholdMembers AS hm
            WHERE hm.HouseholdId = ${table}.HouseholdId
              AND hm.UserId = @userId
          )
        );
    `, [
      ['clientId', sql.UniqueIdentifier, clientId],
      ['userId', sql.Int, userId],
    ]);
    const current = currentResult.recordset[0];
    if (!current) throw new HttpError(404, 'finance_record_not_found');
    await assertCanManageRecord(transaction, userId, current);
    if (current.DeletedAt != null) {
      await transaction.commit();
      return;
    }
    if (!Buffer.from(current.Version).equals(version)) {
      throw new HttpError(409, 'finance_record_conflict');
    }

    const result = await query(transaction, `
      UPDATE ${table}
      SET DeletedAt = SYSUTCDATETIME(),
          UpdatedAt = SYSUTCDATETIME()
      WHERE ${idColumn} = @recordId AND Version = @version;
    `, [
      ['recordId', sql.Int, current[idColumn]],
      ['version', sql.Binary(8), version],
    ]);
    if (result.rowsAffected[0] === 0) {
      throw new HttpError(409, 'finance_record_conflict');
    }
    await transaction.commit();
  } catch (error) {
    try {
      await transaction.rollback();
    } catch (rollbackError) {
      error.rollbackError = rollbackError;
    }
    if (error instanceof HttpError) throw error;
    throw error;
  }
}

async function deleteAccount(userId, clientId, version) {
  return softDeleteRecord(userId, clientId, version, 'account');
}

async function deleteTransaction(userId, clientId, version) {
  return softDeleteRecord(userId, clientId, version, 'transaction');
}

module.exports = {
  deleteAccount,
  deleteTransaction,
  listAccounts,
  listTransactions,
  parseClientId,
  parseId,
  normalizeAccount,
  normalizeTransaction,
  parseIncludeDeleted,
  parsePagination,
  parseVersion,
  upsertAccount,
  upsertTransaction,
};
