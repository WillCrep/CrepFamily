'use strict';

const { getPool, sql } = require('../../core/database');
const { HttpError } = require('../../core/http');
const {
  parseClientId,
  parseId,
  parseIncludeDeleted,
  parsePagination,
  parseVersion,
} = require('./service');

const MAX_PAYLOAD_BYTES = 64000;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;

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

function finiteNumber(value, errorCode, minimum = -1e12, maximum = 1e12) {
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

function optionalId(value, errorCode) {
  return value == null ? null : parseId(value, errorCode);
}

function booleanValue(value, defaultValue, errorCode) {
  if (value == null) return defaultValue;
  if (typeof value !== 'boolean') throw new HttpError(400, errorCode);
  return value;
}

function currencyValue(value, defaultValue = 'PEN') {
  const currency = (value ?? defaultValue);
  if (typeof currency !== 'string' || !CURRENCY_PATTERN.test(currency.trim().toUpperCase())) {
    throw new HttpError(400, 'invalid_currency');
  }
  return currency.trim().toUpperCase();
}

function dateValue(value, errorCode, required = false) {
  if (value == null || value === '') {
    if (required) throw new HttpError(400, errorCode);
    return null;
  }
  if (typeof value !== 'string') throw new HttpError(400, errorCode);
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new HttpError(400, errorCode);
  return date;
}

function parseJsonArray(value, errorCode, maximumItems = 100) {
  if (value == null || value === '') return null;
  let items = value;
  if (typeof items === 'string') {
    try {
      items = JSON.parse(items);
    } catch {
      throw new HttpError(400, errorCode);
    }
  }
  if (!Array.isArray(items) || items.length > maximumItems) {
    throw new HttpError(400, errorCode);
  }
  return JSON.stringify(items);
}

function parseAccountIdArray(value) {
  const json = parseJsonArray(value, 'invalid_goal_accounts');
  if (json == null) return null;
  const accountIds = JSON.parse(json);
  if (accountIds.some((id) =>
    !Number.isSafeInteger(id) || id < 1 || id > 2147483647)) {
    throw new HttpError(400, 'invalid_goal_accounts');
  }
  return json;
}

function parseStringArray(value, errorCode, maximumItems) {
  const json = parseJsonArray(value, errorCode, maximumItems);
  if (json == null) return null;
  const items = JSON.parse(json);
  if (items.some((item) =>
    typeof item !== 'string' || item.trim().length === 0 || item.length > 200)) {
    throw new HttpError(400, errorCode);
  }
  return JSON.stringify(items.map((item) => item.trim()));
}

function optionalScope(input) {
  if (typeof input.isShared !== 'boolean') {
    throw new HttpError(400, 'invalid_finance_scope');
  }
  const householdId = optionalId(input.householdId, 'invalid_household_id');
  if (input.isShared !== (householdId != null)) {
    throw new HttpError(400, 'invalid_finance_scope');
  }
  return { householdId, isShared: input.isShared };
}

function householdScope(input) {
  return { householdId: parseId(input.householdId, 'invalid_household_id') };
}

const field = (property, column, type, normalize, output = (value) => value) => ({
  property,
  column,
  type,
  normalize,
  output,
});
const decimalField = (property, column, normalize) =>
  field(property, column, sql.Decimal(19, 4), normalize, (value) =>
    value == null ? null : Number(value));
const dateField = (property, column, normalize) =>
  field(property, column, sql.Date, normalize, (value) =>
    value instanceof Date ? value.toISOString().slice(0, 10) : value);
const dateTimeField = (property, column, normalize) =>
  field(property, column, sql.DateTime2(3), normalize, (value) =>
    value instanceof Date ? value.toISOString() : value);

function assetLocationStatus(value, errorCode, required = false) {
  if (value == null || value === '') {
    if (required) return 'AT_LOCATION';
    return null;
  }
  if (typeof value !== 'string') throw new HttpError(400, errorCode);
  const status = value.trim().toUpperCase();
  if (!['AT_LOCATION', 'IN_CUSTODY'].includes(status)) {
    throw new HttpError(400, errorCode);
  }
  return status;
}

const RESOURCE_SPECS = {
  'account-types': {
    route: 'account-types',
    collection: 'accountTypes',
    table: 'CF_FinanceAccountTypes',
    idColumn: 'AccountTypeId',
    idProperty: 'accountTypeId',
    scope: 'personal',
    fields: [
      field('name', 'Name', sql.NVarChar(100), (input) =>
        requiredText(input.name, 100, 'invalid_account_type_name')),
    ],
  },
  assets: {
    route: 'assets',
    collection: 'assets',
    table: 'CF_FinanceAssets',
    idColumn: 'AssetId',
    idProperty: 'assetId',
    scope: 'optional',
    normalizeScope: optionalScope,
    fields: [
      field('name', 'Name', sql.NVarChar(200), (input) =>
        requiredText(input.name, 200, 'invalid_asset_name')),
      field('categoryId', 'CategoryId', sql.Int, (input) =>
        optionalId(input.categoryId, 'invalid_category_id')),
      field('category', 'CategoryName', sql.NVarChar(100), (input) =>
        requiredText(input.category ?? input.categoryName, 100, 'invalid_asset_category')),
      decimalField('purchasePrice', 'PurchasePrice', (input) =>
        finiteNumber(input.purchasePrice, 'invalid_asset_purchase_price', 0)),
      decimalField('currentEstimatedValue', 'CurrentEstimatedValue', (input) =>
        finiteNumber(input.currentEstimatedValue, 'invalid_asset_value', 0)),
      field('roomLocation', 'RoomLocation', sql.NVarChar(200), (input) =>
        optionalText(input.roomLocation, 200, 'invalid_asset_location')),
      field('locationId', 'LocationId', sql.Int, (input) =>
        optionalId(input.locationId, 'invalid_asset_location_id')),
      field('locationStatus', 'LocationStatus', sql.NVarChar(30), (input) =>
        assetLocationStatus(
          input.locationStatus,
          'invalid_asset_location_status',
          true,
        )),
      field('responsiblePerson', 'ResponsiblePerson', sql.NVarChar(200), (input) =>
        optionalText(input.responsiblePerson, 200, 'invalid_asset_responsible_person')),
      dateField('purchaseDate', 'PurchaseDate', (input) =>
        dateValue(input.purchaseDate, 'invalid_asset_purchase_date')),
      field('origin', 'Origin', sql.NVarChar(200), (input) =>
        optionalText(input.origin, 200, 'invalid_asset_origin')),
      field('categoriesJson', 'CategoriesJson', sql.NVarChar(sql.MAX), (input) =>
        parseStringArray(input.categoriesJson, 'invalid_asset_categories', 50)),
      field('customCategory', 'CustomCategory', sql.NVarChar(200), (input) =>
        optionalText(input.customCategory, 200, 'invalid_custom_category')),
      dateField('warrantyExpirationDate', 'WarrantyExpirationDate', (input) =>
        dateValue(input.warrantyExpirationDate, 'invalid_warranty_date')),
      field('isShared', 'IsShared', sql.Bit, (input) =>
        booleanValue(input.isShared, false, 'invalid_finance_scope')),
    ],
  },
  'asset-locations': {
    route: 'asset-locations',
    collection: 'assetLocations',
    table: 'CF_FinanceAssetLocations',
    idColumn: 'AssetLocationId',
    idProperty: 'assetLocationId',
    scope: 'optional',
    normalizeScope: optionalScope,
    fields: [
      field('name', 'Name', sql.NVarChar(200), (input) =>
        requiredText(input.name, 200, 'invalid_asset_location_name')),
      field('type', 'LocationType', sql.NVarChar(30), (input) =>
        requiredText(input.type, 30, 'invalid_asset_location_type')),
      field('isActive', 'IsActive', sql.Bit, (input) =>
        booleanValue(input.isActive, true, 'invalid_asset_location_active')),
      field('isShared', 'IsShared', sql.Bit, (input) =>
        booleanValue(input.isShared, false, 'invalid_finance_scope')),
    ],
  },
  'asset-rooms': {
    route: 'asset-rooms',
    collection: 'assetRooms',
    table: 'CF_FinanceAssetRooms',
    idColumn: 'AssetRoomId',
    idProperty: 'assetRoomId',
    scope: 'optional',
    normalizeScope: optionalScope,
    fields: [
      field('locationId', 'LocationId', sql.Int, (input) =>
        parseId(input.locationId, 'invalid_asset_location_id')),
      field('name', 'Name', sql.NVarChar(200), (input) =>
        requiredText(input.name, 200, 'invalid_asset_room_name')),
      field('isShared', 'IsShared', sql.Bit, (input) =>
        booleanValue(input.isShared, false, 'invalid_finance_scope')),
    ],
  },
  'asset-movements': {
    route: 'asset-movements',
    collection: 'assetMovements',
    table: 'CF_FinanceAssetMovements',
    idColumn: 'AssetMovementId',
    idProperty: 'assetMovementId',
    scope: 'optional',
    normalizeScope: optionalScope,
    fields: [
      field('assetId', 'AssetId', sql.Int, (input) =>
        parseId(input.assetId, 'invalid_asset_id')),
      field('fromLocationId', 'FromLocationId', sql.Int, (input) =>
        optionalId(input.fromLocationId, 'invalid_asset_location_id')),
      field('toLocationId', 'ToLocationId', sql.Int, (input) =>
        optionalId(input.toLocationId, 'invalid_asset_location_id')),
      field('fromRoomLocation', 'FromRoomLocation', sql.NVarChar(200), (input) =>
        optionalText(input.fromRoomLocation, 200, 'invalid_asset_room_name')),
      field('toRoomLocation', 'ToRoomLocation', sql.NVarChar(200), (input) =>
        optionalText(input.toRoomLocation, 200, 'invalid_asset_room_name')),
      field('fromStatus', 'FromStatus', sql.NVarChar(30), (input) =>
        assetLocationStatus(input.fromStatus, 'invalid_asset_location_status')),
      field('toStatus', 'ToStatus', sql.NVarChar(30), (input) =>
        assetLocationStatus(input.toStatus, 'invalid_asset_location_status')),
      field('fromResponsiblePerson', 'FromResponsiblePerson', sql.NVarChar(200), (input) =>
        optionalText(input.fromResponsiblePerson, 200, 'invalid_asset_responsible_person')),
      field('toResponsiblePerson', 'ToResponsiblePerson', sql.NVarChar(200), (input) =>
        optionalText(input.toResponsiblePerson, 200, 'invalid_asset_responsible_person')),
      dateTimeField('movedAt', 'MovedAt', (input) =>
        dateValue(input.movedAt, 'invalid_asset_movement_date', true)),
      field('isShared', 'IsShared', sql.Bit, (input) =>
        booleanValue(input.isShared, false, 'invalid_finance_scope')),
    ],
  },
  subscriptions: {
    route: 'subscriptions',
    collection: 'subscriptions',
    table: 'CF_FinanceSubscriptions',
    idColumn: 'SubscriptionId',
    idProperty: 'subscriptionId',
    scope: 'optional',
    normalizeScope: optionalScope,
    fields: [
      field('name', 'Name', sql.NVarChar(200), (input) =>
        requiredText(input.name, 200, 'invalid_subscription_name')),
      decimalField('amount', 'Amount', (input) =>
        finiteNumber(input.amount, 'invalid_subscription_amount', 0.0001)),
      field('amountType', 'AmountType', sql.VarChar(20), (input) => {
        const amountType = typeof input.amountType === 'string'
          ? input.amountType.trim().toUpperCase()
          : 'FIXED';
        if (!['FIXED', 'VARIABLE'].includes(amountType)) {
          throw new HttpError(400, 'invalid_subscription_amount_type');
        }
        return amountType;
      }),
      field('currency', 'Currency', sql.Char(3), (input) =>
        currencyValue(input.currency)),
      field('dueDay', 'DueDay', sql.TinyInt, (input) => {
        if (!Number.isInteger(input.dueDay) || input.dueDay < 1 || input.dueDay > 31) {
          throw new HttpError(400, 'invalid_subscription_due_day');
        }
        return input.dueDay;
      }),
      field('accountId', 'AccountId', sql.Int, (input) =>
        parseId(input.accountId, 'invalid_account_id')),
      field('accountName', 'AccountName', sql.NVarChar(100), (input) =>
        optionalText(input.accountName, 100, 'invalid_account_name')),
      field('autoPayment', 'AutoPayment', sql.Bit, (input) =>
        booleanValue(input.autoPayment, false, 'invalid_auto_payment')),
      field('categoryId', 'CategoryId', sql.Int, (input) =>
        optionalId(input.categoryId, 'invalid_category_id')),
      field('categoryName', 'CategoryName', sql.NVarChar(200), (input) =>
        optionalText(input.categoryName, 200, 'invalid_category_name')),
      dateField('nextAutomaticDate', 'NextAutomaticDate', (input) =>
        dateValue(input.nextAutomaticDate, 'invalid_next_automatic_date')),
      field('reminderEnabled', 'ReminderEnabled', sql.Bit, (input) =>
        booleanValue(input.reminderEnabled, true, 'invalid_reminder_enabled')),
      field('reminderDaysBefore', 'ReminderDaysBefore', sql.TinyInt, (input) => {
        const days = input.reminderDaysBefore ?? 5;
        if (!Number.isInteger(days) || days < 0 || days > 30) {
          throw new HttpError(400, 'invalid_reminder_days');
        }
        return days;
      }),
      field('isShared', 'IsShared', sql.Bit, (input) =>
        booleanValue(input.isShared, false, 'invalid_finance_scope')),
    ],
  },
  'savings-goals': {
    route: 'savings-goals',
    collection: 'savingsGoals',
    table: 'CF_FinanceSavingsGoals',
    idColumn: 'SavingsGoalId',
    idProperty: 'savingsGoalId',
    scope: 'optional',
    normalizeScope: optionalScope,
    fields: [
      field('name', 'Name', sql.NVarChar(200), (input) =>
        requiredText(input.name, 200, 'invalid_goal_name')),
      decimalField('targetAmount', 'TargetAmount', (input) =>
        finiteNumber(input.targetAmount, 'invalid_goal_target', 0.0001)),
      decimalField('currentSavedAmount', 'CurrentSavedAmount', (input) =>
        finiteNumber(input.currentSavedAmount, 'invalid_goal_saved_amount', 0)),
      field('currency', 'Currency', sql.Char(3), (input) =>
        currencyValue(input.currency)),
      field('accountIds', 'AccountIdsJson', sql.NVarChar(sql.MAX), (input) =>
        parseAccountIdArray(input.accountIds ?? input.accountIdsJson)),
      field('isShared', 'IsShared', sql.Bit, (input) =>
        booleanValue(input.isShared, false, 'invalid_finance_scope')),
    ],
  },
  'personal-debts': {
    route: 'personal-debts',
    collection: 'personalDebts',
    table: 'CF_FinancePersonalDebts',
    idColumn: 'PersonalDebtId',
    idProperty: 'personalDebtId',
    scope: 'personal',
    fields: [
      field('title', 'Title', sql.NVarChar(200), (input) =>
        requiredText(input.title, 200, 'invalid_debt_title')),
      field('direction', 'Direction', sql.NVarChar(30), (input) => {
        const direction = typeof input.direction === 'string'
          ? input.direction.trim().toUpperCase()
          : '';
        if (!['TO_THIRD_PARTY', 'FROM_THIRD_PARTY', 'TO_SELF'].includes(direction)) {
          throw new HttpError(400, 'invalid_debt_direction');
        }
        return direction;
      }),
      field('creditorName', 'CreditorName', sql.NVarChar(200), (input) =>
        optionalText(input.creditorName, 200, 'invalid_creditor_name')),
      field('accountId', 'AccountId', sql.Int, (input) =>
        optionalId(input.accountId, 'invalid_account_id')),
      field('expenseTransactionId', 'ExpenseTransactionId', sql.Int, (input) =>
        optionalId(input.expenseTransactionId, 'invalid_transaction_id')),
      decimalField('amount', 'Amount', (input) =>
        finiteNumber(input.amount, 'invalid_debt_amount', 0.0001)),
      decimalField('paidAmount', 'PaidAmount', (input) =>
        finiteNumber(input.paidAmount ?? 0, 'invalid_debt_paid_amount', 0)),
      field('currency', 'Currency', sql.Char(3), (input) =>
        currencyValue(input.currency)),
      dateField('dueDate', 'DueDate', (input) =>
        dateValue(input.dueDate, 'invalid_debt_due_date')),
      field('note', 'Note', sql.NVarChar(1000), (input) =>
        optionalText(input.note, 1000, 'invalid_debt_note')),
      field('status', 'Status', sql.NVarChar(30), (input) => {
        const status = (input.status ?? 'OPEN');
        if (typeof status !== 'string' || !['OPEN', 'PAID'].includes(status.trim().toUpperCase())) {
          throw new HttpError(400, 'invalid_debt_status');
        }
        return status.trim().toUpperCase();
      }),
    ],
  },
  'household-expense-shares': {
    route: 'household-expense-shares',
    collection: 'householdExpenseShares',
    table: 'CF_FinanceHouseholdExpenseShares',
    idColumn: 'ExpenseShareId',
    idProperty: 'expenseShareId',
    scope: 'household',
    normalizeScope: householdScope,
    fields: [
      field('transactionId', 'TransactionId', sql.Int, (input) =>
        parseId(input.transactionId, 'invalid_transaction_id')),
      field('memberId', 'MemberId', sql.NVarChar(64), (input) =>
        requiredText(input.memberId, 64, 'invalid_member_id')),
      decimalField('amount', 'Amount', (input) =>
        finiteNumber(input.amount, 'invalid_share_amount', 0)),
    ],
  },
  'household-settlements': {
    route: 'household-settlements',
    collection: 'householdSettlements',
    table: 'CF_FinanceHouseholdSettlements',
    idColumn: 'SettlementId',
    idProperty: 'settlementId',
    scope: 'household',
    normalizeScope: householdScope,
    fields: [
      field('fromMemberId', 'FromMemberId', sql.NVarChar(64), (input) =>
        requiredText(input.fromMemberId, 64, 'invalid_from_member_id')),
      field('toMemberId', 'ToMemberId', sql.NVarChar(64), (input) =>
        requiredText(input.toMemberId, 64, 'invalid_to_member_id')),
      field('registeredByMemberId', 'RegisteredByMemberId', sql.NVarChar(64), (input) =>
        optionalText(input.registeredByMemberId, 64, 'invalid_registered_by_member_id')),
      decimalField('amount', 'Amount', (input) =>
        finiteNumber(input.amount, 'invalid_settlement_amount', 0.0001)),
      dateTimeField('date', 'SettlementDate', (input) =>
        dateValue(input.date, 'invalid_settlement_date', true)),
      field('note', 'Note', sql.NVarChar(1000), (input) =>
        optionalText(input.note, 1000, 'invalid_settlement_note')),
      field('expenseTransactionId', 'ExpenseTransactionId', sql.Int, (input) =>
        optionalId(input.expenseTransactionId, 'invalid_transaction_id')),
      field('incomeTransactionId', 'IncomeTransactionId', sql.Int, (input) =>
        optionalId(input.incomeTransactionId, 'invalid_transaction_id')),
    ],
  },
  'card-payment-schedules': {
    route: 'card-payment-schedules',
    collection: 'cardPaymentSchedules',
    table: 'CF_FinanceCardPaymentSchedules',
    idColumn: 'CardPaymentScheduleId',
    idProperty: 'cardPaymentScheduleId',
    scope: 'account',
    normalizeScope: (input) => ({
      householdId: optionalId(input.householdId, 'invalid_household_id'),
    }),
    fields: [
      field('accountId', 'AccountId', sql.Int, (input) =>
        parseId(input.accountId, 'invalid_account_id')),
      field('billingMonth', 'BillingMonth', sql.Char(7), (input) => {
        if (typeof input.billingMonth !== 'string' ||
            !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.billingMonth)) {
          throw new HttpError(400, 'invalid_billing_month');
        }
        return input.billingMonth;
      }),
      dateField('statementDate', 'StatementDate', (input) =>
        dateValue(input.statementDate, 'invalid_statement_date', true)),
      dateField('paymentDueDate', 'PaymentDueDate', (input) =>
        dateValue(input.paymentDueDate, 'invalid_payment_due_date')),
      decimalField('minimumPaymentAmount', 'MinimumPaymentAmount', (input) =>
        input.minimumPaymentAmount == null
          ? null
          : finiteNumber(input.minimumPaymentAmount, 'invalid_minimum_payment_amount', 0)),
    ],
  },
  'transaction-methods': {
    route: 'transaction-methods',
    collection: 'transactionMethods',
    table: 'CF_FinanceTransactionMethods',
    idColumn: 'TransactionMethodId',
    idProperty: 'transactionMethodId',
    scope: 'personal',
    fields: [
      field('name', 'Name', sql.NVarChar(100), (input) =>
        requiredText(input.name, 100, 'invalid_method_name')),
      field('appliesTo', 'AppliesTo', sql.VarChar(10), (input) => {
        const appliesTo = (input.appliesTo ?? 'BOTH');
        if (typeof appliesTo !== 'string' ||
            !['BOTH', 'INCOME', 'EXPENSE'].includes(appliesTo.trim().toUpperCase())) {
          throw new HttpError(400, 'invalid_method_applies_to');
        }
        return appliesTo.trim().toUpperCase();
      }),
      field('isDefault', 'IsDefault', sql.Bit, (input) =>
        booleanValue(input.isDefault, false, 'invalid_method_default')),
      field('isPreferred', 'IsPreferred', sql.Bit, (input) =>
        booleanValue(input.isPreferred, false, 'invalid_method_preferred')),
    ],
  },
};

function normalizeSupportingRecord(resource, input) {
  const spec = RESOURCE_SPECS[resource];
  if (!spec) throw new HttpError(404, 'finance_resource_not_found');
  if (Buffer.byteLength(JSON.stringify(input), 'utf8') > MAX_PAYLOAD_BYTES) {
    throw new HttpError(413, 'finance_payload_too_large');
  }
  const record = {
    clientId: parseClientId(input.clientId),
    version: parseVersion(input.version),
    scope: spec.normalizeScope ? spec.normalizeScope(input) : {},
    values: {},
  };
  for (const item of spec.fields) {
    record.values[item.property] = item.normalize(input);
  }

  if (resource === 'subscriptions' && record.values.autoPayment &&
      (record.values.categoryId == null ||
       record.values.categoryName == null ||
       record.values.nextAutomaticDate == null)) {
    throw new HttpError(400, 'invalid_auto_payment_configuration');
  }
  if (resource === 'personal-debts' &&
      record.values.paidAmount > record.values.amount) {
    throw new HttpError(400, 'invalid_debt_paid_amount');
  }
  if (resource === 'household-settlements' &&
      record.values.fromMemberId.toLowerCase() ===
        record.values.toMemberId.toLowerCase()) {
    throw new HttpError(400, 'invalid_settlement_members');
  }
  return record;
}

function mapRow(row, spec) {
  const result = {
    [spec.idProperty]: row[spec.idColumn],
    clientId: row.ClientId,
    updatedAt: row.UpdatedAt.toISOString(),
    deletedAt: row.DeletedAt?.toISOString() ?? null,
    version: Buffer.from(row.Version).toString('base64'),
  };
  if (spec.scope !== 'personal') result.householdId = row.HouseholdId;
  for (const item of spec.fields) {
    result[item.property] = item.output(row[item.column]);
  }
  return result;
}

function query(transaction, statement, params = []) {
  const request = new sql.Request(transaction);
  for (const [name, type, value] of params) request.input(name, type, value);
  return request.query(statement);
}

function accessPredicate(spec, alias) {
  if (spec.scope === 'personal') return `${alias}.OwnerUserId = @userId`;
  const householdMember = `EXISTS (
      SELECT 1 FROM dbo.BnkHouseholdMembers AS hm
      WHERE hm.HouseholdId = ${alias}.HouseholdId AND hm.UserId = @userId
    )`;
  if (spec.scope === 'household') return householdMember;
  return `((${alias}.HouseholdId IS NULL AND ${alias}.OwnerUserId = @userId)
      OR ${householdMember})`;
}

async function assertHouseholdMember(transaction, userId, householdId) {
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

async function accessibleAccount(transaction, userId, accountId) {
  const result = await query(transaction, `
    SELECT AccountId, OwnerUserId, HouseholdId, AllowHouseholdPayments
    FROM dbo.CF_FinanceAccounts AS a
    WHERE a.AccountId = @accountId
      AND a.DeletedAt IS NULL
      AND (
        (a.HouseholdId IS NULL AND a.OwnerUserId = @userId)
        OR EXISTS (
          SELECT 1 FROM dbo.BnkHouseholdMembers AS hm
          WHERE hm.HouseholdId = a.HouseholdId AND hm.UserId = @userId
        )
      );
  `, [
    ['accountId', sql.Int, accountId],
    ['userId', sql.Int, userId],
  ]);
  const account = result.recordset[0];
  if (!account) throw new HttpError(400, 'invalid_account_id');
  return account;
}

async function accessibleAssetLocation(transaction, userId, locationId) {
  const result = await query(transaction, `
    SELECT l.AssetLocationId, l.OwnerUserId, l.HouseholdId
    FROM dbo.CF_FinanceAssetLocations AS l
    WHERE l.AssetLocationId = @locationId
      AND l.DeletedAt IS NULL
      AND (
        (l.HouseholdId IS NULL AND l.OwnerUserId = @userId)
        OR EXISTS (
          SELECT 1 FROM dbo.BnkHouseholdMembers AS hm
          WHERE hm.HouseholdId = l.HouseholdId AND hm.UserId = @userId
        )
      );
  `, [
    ['locationId', sql.Int, locationId],
    ['userId', sql.Int, userId],
  ]);
  const location = result.recordset[0];
  if (!location) throw new HttpError(400, 'invalid_asset_location_id');
  return location;
}

async function accessibleAsset(transaction, userId, assetId) {
  const result = await query(transaction, `
    SELECT a.AssetId, a.OwnerUserId, a.HouseholdId, a.IsShared
    FROM dbo.CF_FinanceAssets AS a
    WHERE a.AssetId = @assetId
      AND a.DeletedAt IS NULL
      AND (
        (a.HouseholdId IS NULL AND a.OwnerUserId = @userId)
        OR EXISTS (
          SELECT 1 FROM dbo.BnkHouseholdMembers AS hm
          WHERE hm.HouseholdId = a.HouseholdId AND hm.UserId = @userId
        )
      );
  `, [
    ['assetId', sql.Int, assetId],
    ['userId', sql.Int, userId],
  ]);
  const asset = result.recordset[0];
  if (!asset) throw new HttpError(400, 'invalid_asset_id');
  return asset;
}

async function accessibleTransaction(transaction, userId, transactionId, householdId = null) {
  const result = await query(transaction, `
    SELECT TransactionId, OwnerUserId, HouseholdId, IsHouseholdShared, Type
    FROM dbo.CF_FinanceTransactions AS t
    WHERE t.TransactionId = @transactionId
      AND t.DeletedAt IS NULL
      AND (
        (t.HouseholdId IS NULL AND t.OwnerUserId = @userId)
        OR (
          t.HouseholdId = @householdId
          AND EXISTS (
            SELECT 1 FROM dbo.BnkHouseholdMembers AS hm
            WHERE hm.HouseholdId = t.HouseholdId AND hm.UserId = @userId
          )
        )
      );
  `, [
    ['transactionId', sql.Int, transactionId],
    ['userId', sql.Int, userId],
    ['householdId', sql.Int, householdId],
  ]);
  const row = result.recordset[0];
  if (!row) throw new HttpError(400, 'invalid_transaction_id');
  return row;
}

async function assertHouseholdMemberProfile(transaction, householdId, memberId) {
  const clientId = parseClientId(memberId);
  const result = await query(transaction, `
    SELECT TOP (1) 1 AS IsAvailable
    FROM dbo.CF_FinanceHouseholdMemberProfiles
    WHERE HouseholdId = @householdId
      AND ClientId = @clientId
      AND DeletedAt IS NULL;
  `, [
    ['householdId', sql.Int, householdId],
    ['clientId', sql.UniqueIdentifier, clientId],
  ]);
  if (result.recordset.length === 0) {
    throw new HttpError(400, 'invalid_household_member');
  }
}

async function validateReferences(transaction, userId, resource, record) {
  if (record.scope.householdId != null) {
    await assertHouseholdMember(transaction, userId, record.scope.householdId);
  }

  if (resource === 'assets' && record.values.locationId != null) {
    const location = await accessibleAssetLocation(
      transaction,
      userId,
      record.values.locationId,
    );
    if (
      record.scope.householdId != null &&
      location.HouseholdId !== record.scope.householdId
    ) {
      throw new HttpError(400, 'invalid_asset_location_scope');
    }
  } else if (resource === 'asset-rooms') {
    const location = await accessibleAssetLocation(
      transaction,
      userId,
      record.values.locationId,
    );
    if (location.HouseholdId !== (record.scope.householdId ?? null)) {
      throw new HttpError(400, 'invalid_asset_location_scope');
    }
  } else if (resource === 'asset-movements') {
    const asset = await accessibleAsset(
      transaction,
      userId,
      record.values.assetId,
    );
    if (asset.HouseholdId !== (record.scope.householdId ?? null)) {
      throw new HttpError(400, 'invalid_asset_scope');
    }
    for (const locationId of [
      record.values.fromLocationId,
      record.values.toLocationId,
    ]) {
      if (locationId == null) continue;
      const location = await accessibleAssetLocation(
        transaction,
        userId,
        locationId,
      );
      if (
        record.scope.householdId != null &&
        location.HouseholdId !== record.scope.householdId
      ) {
        throw new HttpError(400, 'invalid_asset_location_scope');
      }
    }
  } else if (resource === 'subscriptions') {
    const account = await accessibleAccount(
      transaction,
      userId,
      record.values.accountId,
    );
    const sharedPersonalAccount =
      record.scope.householdId != null &&
      account.HouseholdId == null &&
      account.OwnerUserId === userId &&
      account.AllowHouseholdPayments === true;
    if (
      account.HouseholdId !== record.scope.householdId &&
      !sharedPersonalAccount
    ) {
      throw new HttpError(400, 'invalid_account_scope');
    }
  } else if (resource === 'card-payment-schedules') {
    const account = await accessibleAccount(
      transaction,
      userId,
      record.values.accountId,
    );
    const requestedHouseholdId = record.scope.householdId ?? null;
    if (requestedHouseholdId != null &&
        requestedHouseholdId !== account.HouseholdId) {
      throw new HttpError(400, 'invalid_account_scope');
    }
    record.scope.householdId = account.HouseholdId;
  } else if (resource === 'personal-debts') {
    if (record.values.accountId != null) {
      const account = await accessibleAccount(
        transaction,
        userId,
        record.values.accountId,
      );
      if (account.HouseholdId != null) {
        throw new HttpError(400, 'invalid_account_scope');
      }
    }
    if (record.values.expenseTransactionId != null) {
      const parent = await accessibleTransaction(
        transaction,
        userId,
        record.values.expenseTransactionId,
      );
      if (parent.HouseholdId != null) {
        throw new HttpError(400, 'invalid_transaction_scope');
      }
    }
  } else if (resource === 'household-expense-shares') {
    await assertHouseholdMemberProfile(
      transaction,
      record.scope.householdId,
      record.values.memberId,
    );
    const parent = await accessibleTransaction(
      transaction,
      userId,
      record.values.transactionId,
      record.scope.householdId,
    );
    if (
      parent.HouseholdId !== record.scope.householdId ||
      parent.IsHouseholdShared !== true ||
      parent.Type !== 'EXPENSE'
    ) {
      throw new HttpError(400, 'invalid_shared_expense');
    }
  } else if (resource === 'household-settlements') {
    for (const key of ['fromMemberId', 'toMemberId', 'registeredByMemberId']) {
      const memberId = record.values[key];
      if (memberId == null) continue;
      await assertHouseholdMemberProfile(
        transaction,
        record.scope.householdId,
        memberId,
      );
    }
    for (const key of ['expenseTransactionId', 'incomeTransactionId']) {
      const id = record.values[key];
      if (id == null) continue;
      const parent = await accessibleTransaction(
        transaction,
        userId,
        id,
        record.scope.householdId,
      );
      if (parent.HouseholdId != null &&
          parent.HouseholdId !== record.scope.householdId) {
        throw new HttpError(400, 'invalid_transaction_scope');
      }
    }
  }
}

function sameValue(actual, expected) {
  if (actual == null || expected == null) return actual == null && expected == null;
  if (actual instanceof Date && expected instanceof Date) {
    return actual.getTime() === expected.getTime();
  }
  if (typeof actual === 'number' || typeof expected === 'number') {
    return Number(actual) === Number(expected);
  }
  return actual === expected;
}

function recordMatches(row, spec, record) {
  if (spec.scope !== 'personal' &&
      row.HouseholdId !== (record.scope.householdId ?? null)) {
    return false;
  }
  return spec.fields.every((item) =>
    sameValue(row[item.column], record.values[item.property]));
}

function catalogRecordMatches(row, spec, record) {
  if (row.HouseholdId !== record.scope.householdId) return false;
  return spec.fields.every((item) => {
    const actual = row[item.column];
    const expected = record.values[item.property];
    if (item.property === 'name') {
      return typeof actual === 'string' &&
        typeof expected === 'string' &&
        actual.toLocaleLowerCase() === expected.toLocaleLowerCase();
    }
    return sameValue(actual, expected);
  });
}

async function findHouseholdCatalogRecord(transaction, resource, record) {
  const householdId = record.scope.householdId;
  if (
    householdId == null ||
    !['asset-locations', 'asset-rooms'].includes(resource)
  ) {
    return null;
  }
  const spec = RESOURCE_SPECS[resource];
  const locationClause = resource === 'asset-rooms'
    ? 'AND r.LocationId = @locationId'
    : '';
  const params = [
    ['householdId', sql.Int, householdId],
    ['name', sql.NVarChar(200), record.values.name],
  ];
  if (resource === 'asset-rooms') {
    params.push(['locationId', sql.Int, record.values.locationId]);
  }
  const result = await query(transaction, `
    SELECT TOP (1) *
    FROM dbo.${spec.table} AS r WITH (UPDLOCK, HOLDLOCK)
    WHERE r.HouseholdId = @householdId
      AND LOWER(r.Name) = LOWER(@name)
      AND r.DeletedAt IS NULL
      ${locationClause};
  `, params);
  return result.recordset[0] ?? null;
}

function bindRecord(request, spec, record, userId) {
  request.input('clientId', sql.UniqueIdentifier, record.clientId);
  request.input('userId', sql.Int, userId);
  if (spec.scope !== 'personal') {
    request.input('householdId', sql.Int, record.scope.householdId ?? null);
  }
  for (const item of spec.fields) {
    request.input(item.property, item.type, record.values[item.property]);
  }
}

async function upsertSupportingRecord(userIdInput, resource, input) {
  const spec = RESOURCE_SPECS[resource];
  if (!spec) throw new HttpError(404, 'finance_resource_not_found');
  const userId = parseId(userIdInput, 'invalid_access_token');
  const record = normalizeSupportingRecord(resource, input);
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();

  try {
    await validateReferences(transaction, userId, resource, record);
    const currentResult = await query(transaction, `
      SELECT *
      FROM dbo.${spec.table} AS r WITH (UPDLOCK, HOLDLOCK)
      WHERE r.ClientId = @clientId
        AND (${accessPredicate(spec, 'r')});
    `, [
      ['clientId', sql.UniqueIdentifier, record.clientId],
      ['userId', sql.Int, userId],
    ]);
    let current = currentResult.recordset[0];
    let matchedByCatalog = false;
    if (!current) {
      current = await findHouseholdCatalogRecord(
        transaction,
        resource,
        record,
      );
      matchedByCatalog = current != null;
    }
    let result;

    if (matchedByCatalog) {
      if (!catalogRecordMatches(current, spec, record)) {
        throw new HttpError(409, 'finance_record_conflict');
      }
      result = { recordset: [current] };
    } else if (current) {
      await assertCanManageRecord(transaction, userId, current);
      if (
        spec.scope !== 'personal' &&
        current.HouseholdId !== (record.scope.householdId ?? null) &&
        current.OwnerUserId !== userId
      ) {
        throw new HttpError(403, 'finance_scope_change_denied');
      }
      if (!record.version && recordMatches(current, spec, record)) {
        result = { recordset: [current] };
      } else if (
        !record.version ||
        !Buffer.from(current.Version).equals(record.version)
      ) {
        throw new HttpError(409, 'finance_record_conflict');
      } else {
        const request = new sql.Request(transaction);
        bindRecord(request, spec, record, current.OwnerUserId);
        request.input('recordId', sql.Int, current[spec.idColumn]);
        request.input('version', sql.Binary(8), record.version);
        const assignments = spec.fields
          .map((item) => `${item.column} = @${item.property}`);
        if (spec.scope !== 'personal') assignments.push('HouseholdId = @householdId');
        result = await request.query(`
          UPDATE dbo.${spec.table}
          SET ${assignments.join(', ')},
              UpdatedAt = SYSUTCDATETIME(),
              DeletedAt = NULL
          OUTPUT INSERTED.*
          WHERE ${spec.idColumn} = @recordId AND Version = @version;
        `);
        if (result.recordset.length === 0) {
          throw new HttpError(409, 'finance_record_conflict');
        }
      }
    } else {
      const request = new sql.Request(transaction);
      bindRecord(request, spec, record, userId);
      const columns = ['ClientId', 'OwnerUserId'];
      const values = ['@clientId', '@userId'];
      if (spec.scope !== 'personal') {
        columns.push('HouseholdId');
        values.push('@householdId');
      }
      for (const item of spec.fields) {
        columns.push(item.column);
        values.push(`@${item.property}`);
      }
      result = await request.query(`
        INSERT INTO dbo.${spec.table} (${columns.join(', ')})
        OUTPUT INSERTED.*
        VALUES (${values.join(', ')});
      `);
    }

    if (
      resource === 'account-types' &&
      current &&
      current.Name !== record.values.name
    ) {
      await query(transaction, `
        UPDATE dbo.CF_FinanceAccounts
        SET AccountTypeName = @name,
            UpdatedAt = SYSUTCDATETIME()
        WHERE AccountTypeId = @accountTypeId
          AND OwnerUserId = @userId
          AND DeletedAt IS NULL;
      `, [
        ['name', sql.NVarChar(100), record.values.name],
        ['accountTypeId', sql.Int, current.AccountTypeId],
        ['userId', sql.Int, current.OwnerUserId],
      ]);
    }

    await transaction.commit();
    return {
      status: current ? 200 : 201,
      record: mapRow(result.recordset[0], spec),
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
    if (error.number === 547) {
      throw new HttpError(400, 'invalid_finance_reference');
    }
    throw error;
  }
}

async function listSupportingRecords(userIdInput, resource, url) {
  const spec = RESOURCE_SPECS[resource];
  if (!spec) throw new HttpError(404, 'finance_resource_not_found');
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
    FROM dbo.${spec.table} AS r
    WHERE (@includeDeleted = 1 OR r.DeletedAt IS NULL)
      AND (@afterVersion IS NULL OR r.Version > @afterVersion)
      AND (${accessPredicate(spec, 'r')})
    ORDER BY ${afterVersion ? 'r.Version' : `r.${spec.idColumn}`}
    OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;
  `);
  const hasMore = result.recordset.length > pageSize;
  const rows = result.recordset.slice(0, pageSize);
  const records = rows.map((row) => mapRow(row, spec));
  return {
    [spec.collection]: records,
    page,
    pageSize,
    hasMore,
    nextVersion: afterVersion && rows.length > 0
      ? records[records.length - 1].version
      : null,
  };
}

async function deleteSupportingRecord(userIdInput, resource, clientIdInput, versionInput) {
  const spec = RESOURCE_SPECS[resource];
  if (!spec) throw new HttpError(404, 'finance_resource_not_found');
  const userId = parseId(userIdInput, 'invalid_access_token');
  const clientId = parseClientId(clientIdInput);
  const version = parseVersion(versionInput);
  if (!version) throw new HttpError(400, 'invalid_version');

  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    const currentResult = await query(transaction, `
      SELECT *
      FROM dbo.${spec.table} AS r WITH (UPDLOCK, HOLDLOCK)
      WHERE r.ClientId = @clientId
        AND (${accessPredicate(spec, 'r')});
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
    if (resource === 'account-types') {
      const references = await query(transaction, `
        SELECT TOP (1) 1 AS IsInUse
        FROM dbo.CF_FinanceAccounts
        WHERE AccountTypeId = @accountTypeId AND DeletedAt IS NULL;
      `, [['accountTypeId', sql.Int, current.AccountTypeId]]);
      if (references.recordset.length > 0) {
        throw new HttpError(409, 'account_type_in_use');
      }
    } else if (resource === 'asset-locations') {
      const references = await query(transaction, `
        SELECT TOP (1) 1 AS IsInUse
        FROM dbo.CF_FinanceAssets
        WHERE LocationId = @locationId AND DeletedAt IS NULL
        UNION ALL
        SELECT TOP (1) 1 AS IsInUse
        FROM dbo.CF_FinanceAssetRooms
        WHERE LocationId = @locationId AND DeletedAt IS NULL
        UNION ALL
        SELECT TOP (1) 1 AS IsInUse
        FROM dbo.CF_FinanceAssetMovements
        WHERE (FromLocationId = @locationId OR ToLocationId = @locationId)
          AND DeletedAt IS NULL;
      `, [['locationId', sql.Int, current.AssetLocationId]]);
      if (references.recordset.length > 0) {
        throw new HttpError(409, 'asset_location_in_use');
      }
    } else if (resource === 'asset-rooms') {
      const references = await query(transaction, `
        SELECT TOP (1) 1 AS IsInUse
        FROM dbo.CF_FinanceAssets
        WHERE LocationId = @locationId
          AND RoomLocation = @name
          AND DeletedAt IS NULL;
      `, [
        ['locationId', sql.Int, current.LocationId],
        ['name', sql.NVarChar(200), current.Name],
      ]);
      if (references.recordset.length > 0) {
        throw new HttpError(409, 'asset_room_in_use');
      }
    }
    const result = await query(transaction, `
      UPDATE dbo.${spec.table}
      SET DeletedAt = SYSUTCDATETIME(),
          UpdatedAt = SYSUTCDATETIME()
      WHERE ${spec.idColumn} = @recordId AND Version = @version;
    `, [
      ['recordId', sql.Int, current[spec.idColumn]],
      ['version', sql.Binary(8), version],
    ]);
    if (result.rowsAffected[0] === 0) {
      throw new HttpError(409, 'finance_record_conflict');
    }
    if (resource === 'assets') {
      await query(transaction, `
        UPDATE dbo.CF_FinanceAssetMovements
        SET DeletedAt = SYSUTCDATETIME(),
            UpdatedAt = SYSUTCDATETIME()
        WHERE AssetId = @assetId AND DeletedAt IS NULL;
      `, [['assetId', sql.Int, current.AssetId]]);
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

function mapHouseholdMemberProfile(row, userId) {
  return {
    clientId: row.ClientId,
    householdId: row.HouseholdId,
    name: row.Name,
    role: row.Role,
    isOwner: row.IsOwner,
    isActive: row.IsActive,
    isCurrentUser: row.BnkUserId === userId,
    updatedAt: row.UpdatedAt.toISOString(),
    deletedAt: row.DeletedAt?.toISOString() ?? null,
    version: Buffer.from(row.Version).toString('base64'),
  };
}

async function listHouseholdMemberProfiles(userIdInput, householdIdInput, url) {
  const userId = parseId(userIdInput, 'invalid_access_token');
  const householdId = parseId(householdIdInput, 'invalid_household_id');
  const { page, pageSize, offset } = parsePagination(url);
  const afterVersion = parseVersion(url.searchParams.get('afterVersion'));
  const includeDeleted = parseIncludeDeleted(url, afterVersion);
  const pool = await getPool();
  const membership = await pool.request()
    .input('userId', sql.Int, userId)
    .input('householdId', sql.Int, householdId)
    .query(`
      SELECT TOP (1) 1 AS IsMember
      FROM dbo.BnkHouseholdMembers
      WHERE HouseholdId = @householdId AND UserId = @userId;
    `);
  if (membership.recordset.length === 0) {
    throw new HttpError(403, 'household_access_denied');
  }
  const result = await pool.request()
    .input('userId', sql.Int, userId)
    .input('householdId', sql.Int, householdId)
    .input('offset', sql.Int, offset)
    .input('pageSize', sql.Int, pageSize + 1)
    .input('includeDeleted', sql.Bit, includeDeleted)
    .input('afterVersion', sql.Binary(8), afterVersion)
    .query(`
      SELECT p.*
      FROM dbo.CF_FinanceHouseholdMemberProfiles AS p
      WHERE p.HouseholdId = @householdId
        AND (@includeDeleted = 1 OR p.DeletedAt IS NULL)
        AND (@afterVersion IS NULL OR p.Version > @afterVersion)
      ORDER BY ${afterVersion ? 'p.Version' : 'p.ProfileId'}
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;
    `);
  const hasMore = result.recordset.length > pageSize;
  const rows = result.recordset.slice(0, pageSize);
  const members = rows.map((row) => mapHouseholdMemberProfile(row, userId));
  return {
    members,
    page,
    pageSize,
    hasMore,
    nextVersion: afterVersion && rows.length > 0
      ? members[members.length - 1].version
      : null,
  };
}

async function upsertHouseholdMemberProfile(
  userIdInput,
  householdIdInput,
  input,
) {
  const userId = parseId(userIdInput, 'invalid_access_token');
  const householdId = parseId(householdIdInput, 'invalid_household_id');
  if (Buffer.byteLength(JSON.stringify(input), 'utf8') > MAX_PAYLOAD_BYTES) {
    throw new HttpError(413, 'finance_payload_too_large');
  }
  const clientId = parseClientId(input.clientId);
  const version = parseVersion(input.version);
  const name = requiredText(input.name, 100, 'invalid_member_name');
  const isCurrentUser = booleanValue(input.isOwner, false, 'invalid_member_owner');
  const isActive = booleanValue(input.isActive, true, 'invalid_member_active');
  const requestedRole = typeof input.role === 'string'
    ? input.role.trim().toUpperCase()
    : 'MEMBER';
  if (!['OWNER', 'ADMIN', 'MEMBER'].includes(requestedRole)) {
    throw new HttpError(400, 'invalid_member_role');
  }
  if (!isCurrentUser && requestedRole !== 'MEMBER') {
    throw new HttpError(400, 'invalid_member_role');
  }

  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    await assertHouseholdMember(transaction, userId, householdId);
    const membership = await query(transaction, `
      SELECT Role
      FROM dbo.BnkHouseholdMembers
      WHERE HouseholdId = @householdId AND UserId = @userId;
    `, [
      ['householdId', sql.Int, householdId],
      ['userId', sql.Int, userId],
    ]);
    const currentRole = membership.recordset[0]?.Role?.toUpperCase();
    if (!currentRole) throw new HttpError(403, 'household_access_denied');

    let currentResult;
    if (isCurrentUser) {
      currentResult = await query(transaction, `
        SELECT *
        FROM dbo.CF_FinanceHouseholdMemberProfiles WITH (UPDLOCK, HOLDLOCK)
        WHERE HouseholdId = @householdId AND BnkUserId = @userId
          AND DeletedAt IS NULL;
      `, [
        ['householdId', sql.Int, householdId],
        ['userId', sql.Int, userId],
      ]);
    }
    let current = currentResult?.recordset[0];
    if (!current) {
      const byClientId = await query(transaction, `
        SELECT *
        FROM dbo.CF_FinanceHouseholdMemberProfiles WITH (UPDLOCK, HOLDLOCK)
        WHERE ClientId = @clientId AND HouseholdId = @householdId;
      `, [
        ['clientId', sql.UniqueIdentifier, clientId],
        ['householdId', sql.Int, householdId],
      ]);
      current = byClientId.recordset[0];
    }

    let result;
    if (current) {
      if (
        isCurrentUser &&
        (current.BnkUserId != null && current.BnkUserId !== userId)
      ) {
        throw new HttpError(409, 'member_profile_identity_conflict');
      }
      if (
        isCurrentUser &&
        current.BnkUserId == null &&
        current.OwnerUserId !== userId
      ) {
        throw new HttpError(409, 'member_profile_identity_conflict');
      }
      const ownsProfile = current.OwnerUserId === userId ||
        (isCurrentUser && current.BnkUserId === userId);
      if (!ownsProfile && !['ADMIN', 'OWNER'].includes(currentRole)) {
        throw new HttpError(403, 'finance_admin_required');
      }
      if (!version) {
        const expectedRole = isCurrentUser ? currentRole : 'MEMBER';
        const expectedOwner =
          isCurrentUser && ['OWNER', 'ADMIN'].includes(currentRole);
        const sameRecord = current.Name === name &&
          current.IsActive === isActive &&
          current.Role === expectedRole &&
          current.IsOwner === expectedOwner &&
          current.DeletedAt == null &&
          (!isCurrentUser || current.BnkUserId === userId);
        if (!sameRecord) throw new HttpError(409, 'finance_record_conflict');
        result = { recordset: [current] };
      } else if (!Buffer.from(current.Version).equals(version)) {
        throw new HttpError(409, 'finance_record_conflict');
      } else {
        const update = await query(transaction, `
          UPDATE dbo.CF_FinanceHouseholdMemberProfiles
          SET Name = @name,
              Role = @role,
              IsOwner = @isOwner,
              IsActive = @isActive,
              BnkUserId = CASE WHEN @isCurrentUser = 1 THEN @userId ELSE BnkUserId END,
              UpdatedAt = SYSUTCDATETIME(),
              DeletedAt = NULL
          OUTPUT INSERTED.*
          WHERE ProfileId = @profileId AND Version = @version;
        `, [
          ['name', sql.NVarChar(100), name],
          ['role', sql.NVarChar(20), isCurrentUser ? currentRole : 'MEMBER'],
          ['isOwner', sql.Bit, isCurrentUser && ['OWNER', 'ADMIN'].includes(currentRole)],
          ['isActive', sql.Bit, isActive],
          ['isCurrentUser', sql.Bit, isCurrentUser],
          ['userId', sql.Int, userId],
          ['profileId', sql.Int, current.ProfileId],
          ['version', sql.Binary(8), version],
        ]);
        if (update.recordset.length === 0) {
          throw new HttpError(409, 'finance_record_conflict');
        }
        result = update;
      }
    } else {
      const insert = await query(transaction, `
        INSERT INTO dbo.CF_FinanceHouseholdMemberProfiles (
          ClientId, OwnerUserId, HouseholdId, BnkUserId, Name, Role, IsOwner, IsActive
        )
        OUTPUT INSERTED.*
        VALUES (
          @clientId, @userId, @householdId, @bnkUserId, @name, @role, @isOwner, @isActive
        );
      `, [
        ['clientId', sql.UniqueIdentifier, clientId],
        ['userId', sql.Int, userId],
        ['householdId', sql.Int, householdId],
        ['bnkUserId', sql.Int, isCurrentUser ? userId : null],
        ['name', sql.NVarChar(100), name],
        ['role', sql.NVarChar(20), isCurrentUser ? currentRole : 'MEMBER'],
        ['isOwner', sql.Bit, isCurrentUser && ['OWNER', 'ADMIN'].includes(currentRole)],
        ['isActive', sql.Bit, isActive],
      ]);
      result = insert;
    }

    await transaction.commit();
    return {
      status: current ? 200 : 201,
      member: mapHouseholdMemberProfile(result.recordset[0], userId),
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
    if (error.number === 547) {
      throw new HttpError(400, 'invalid_finance_reference');
    }
    throw error;
  }
}

async function deleteHouseholdMemberProfile(
  userIdInput,
  householdIdInput,
  clientIdInput,
  versionInput,
) {
  const userId = parseId(userIdInput, 'invalid_access_token');
  const householdId = parseId(householdIdInput, 'invalid_household_id');
  const clientId = parseClientId(clientIdInput);
  const version = parseVersion(versionInput);
  if (!version) throw new HttpError(400, 'invalid_version');
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    await assertHouseholdMember(transaction, userId, householdId);
    const currentResult = await query(transaction, `
      SELECT p.*, hm.Role AS RequesterRole
      FROM dbo.CF_FinanceHouseholdMemberProfiles AS p WITH (UPDLOCK, HOLDLOCK)
      INNER JOIN dbo.BnkHouseholdMembers AS hm
        ON hm.HouseholdId = p.HouseholdId AND hm.UserId = @userId
      WHERE p.HouseholdId = @householdId AND p.ClientId = @clientId;
    `, [
      ['userId', sql.Int, userId],
      ['householdId', sql.Int, householdId],
      ['clientId', sql.UniqueIdentifier, clientId],
    ]);
    const current = currentResult.recordset[0];
    if (!current) throw new HttpError(404, 'finance_record_not_found');
    if (current.BnkUserId != null) {
      throw new HttpError(409, 'registered_member_profile_cannot_be_deleted');
    }
    if (
      current.OwnerUserId !== userId &&
      !['ADMIN', 'OWNER'].includes(current.RequesterRole.toUpperCase())
    ) {
      throw new HttpError(403, 'finance_admin_required');
    }
    if (current.DeletedAt == null) {
      const references = await query(transaction, `
        SELECT TOP (1) 1 AS IsInUse
        FROM dbo.CF_FinanceHouseholdExpenseShares
        WHERE HouseholdId = @householdId
          AND MemberId = CONVERT(NVARCHAR(36), @clientId)
          AND DeletedAt IS NULL
        UNION ALL
        SELECT TOP (1) 1 AS IsInUse
        FROM dbo.CF_FinanceHouseholdSettlements
        WHERE HouseholdId = @householdId
          AND (
            FromMemberId = CONVERT(NVARCHAR(36), @clientId) OR
            ToMemberId = CONVERT(NVARCHAR(36), @clientId) OR
            RegisteredByMemberId = CONVERT(NVARCHAR(36), @clientId)
          )
          AND DeletedAt IS NULL;
      `, [
        ['householdId', sql.Int, householdId],
        ['clientId', sql.UniqueIdentifier, clientId],
      ]);
      if (references.recordset.length > 0) {
        throw new HttpError(409, 'household_member_profile_in_use');
      }
      if (!Buffer.from(current.Version).equals(version)) {
        throw new HttpError(409, 'finance_record_conflict');
      }
      const result = await query(transaction, `
        UPDATE dbo.CF_FinanceHouseholdMemberProfiles
        SET DeletedAt = SYSUTCDATETIME(),
            IsActive = 0,
            UpdatedAt = SYSUTCDATETIME()
        WHERE ProfileId = @profileId AND Version = @version;
      `, [
        ['profileId', sql.Int, current.ProfileId],
        ['version', sql.Binary(8), version],
      ]);
      if (result.rowsAffected[0] === 0) {
        throw new HttpError(409, 'finance_record_conflict');
      }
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

const supportingResourceRoutes = Object.freeze(
  Object.entries(RESOURCE_SPECS).map(([key, spec]) => ({
    key,
    route: spec.route,
    collection: spec.collection,
  })),
);

module.exports = {
  deleteHouseholdMemberProfile,
  deleteSupportingRecord,
  listHouseholdMemberProfiles,
  listSupportingRecords,
  normalizeSupportingRecord,
  supportingResourceRoutes,
  upsertHouseholdMemberProfile,
  upsertSupportingRecord,
};
