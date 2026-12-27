'use strict';

const { randomBytes, randomUUID } = require('node:crypto');
const { getPool, sql } = require('../../core/database');
const { HttpError } = require('../../core/http');
const { hashPassword, verifyPassword } = require('../../core/passwords');
const {
  REFRESH_TOKEN_TTL_MS,
  createAccessToken,
  createRefreshToken,
  hashRefreshToken,
} = require('../../core/tokens');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MIN_LENGTH = 12;
const PASSWORD_MAX_BYTES = 128;
const EMAIL_MAX_LENGTH = 150;
const FULL_NAME_MAX_LENGTH = 100;
const HOUSEHOLD_NAME_MAX_LENGTH = 100;

function normalizeEmail(value) {
  return value.trim().toLowerCase();
}

function validateEmail(email) {
  if (
    typeof email !== 'string' ||
    email.length > EMAIL_MAX_LENGTH ||
    !EMAIL_PATTERN.test(email.trim())
  ) {
    throw new HttpError(400, 'invalid_email');
  }
}

function validatePassword(password, requireMinimum) {
  if (
    typeof password !== 'string' ||
    (requireMinimum && password.length < PASSWORD_MIN_LENGTH) ||
    password.length === 0 ||
    Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES
  ) {
    throw new HttpError(400, 'invalid_password');
  }
}

function validateCredentials(email, password, requireMinimum = true) {
  validateEmail(email);
  validatePassword(password, requireMinimum);
}

function validateProfileName(name) {
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.trim().length > FULL_NAME_MAX_LENGTH
  ) {
    throw new HttpError(400, 'invalid_full_name');
  }
  return name.trim();
}

function parseUserId(value) {
  const userId = Number(value);
  if (!Number.isSafeInteger(userId) || userId < 1) {
    throw new HttpError(401, 'invalid_access_token');
  }
  return userId;
}

function parseHouseholdId(value) {
  const householdId = Number(value);
  if (!Number.isSafeInteger(householdId) || householdId < 1) {
    throw new HttpError(400, 'invalid_household_id');
  }
  return householdId;
}

function query(transaction, statement, params = []) {
  const request = new sql.Request(transaction);
  for (const [name, type, value] of params) {
    request.input(name, type, value);
  }
  return request.query(statement);
}

async function rollback(transaction, originalError) {
  try {
    await transaction.rollback();
  } catch (rollbackError) {
    originalError.rollbackError = rollbackError;
  }
}

function tokenDigest(token) {
  return hashRefreshToken(token).toString('hex');
}

async function issueSession(transaction, userId, secret, familyId = randomUUID()) {
  const refreshToken = createRefreshToken();
  await query(transaction, `
    INSERT INTO dbo.BnkUserTokens
      (UserId, Token, ExpiresAt, IsRevoked, CreatedAt, TokenFamilyId)
    VALUES
      (@userId, @tokenHash, @expiresAt, 0, SYSUTCDATETIME(), @familyId);
  `, [
    ['userId', sql.Int, userId],
    ['tokenHash', sql.NVarChar(128), tokenDigest(refreshToken)],
    ['expiresAt', sql.DateTime2, new Date(Date.now() + REFRESH_TOKEN_TTL_MS)],
    ['familyId', sql.UniqueIdentifier, familyId],
  ]);
  return {
    accessToken: createAccessToken(String(userId), secret),
    refreshToken,
    familyId,
  };
}

async function register(input, secret) {
  const fullName = validateProfileName(input.fullName);
  validateCredentials(input.email, input.password);
  const email = normalizeEmail(input.email);
  const householdName = typeof input.householdName === 'string'
    ? input.householdName.trim()
    : '';
  const inviteCode = typeof input.inviteCode === 'string'
    ? input.inviteCode.trim().toUpperCase()
    : '';

  if (householdName && inviteCode) {
    throw new HttpError(400, 'choose_household_or_invite');
  }
  if (householdName.length > HOUSEHOLD_NAME_MAX_LENGTH) {
    throw new HttpError(400, 'invalid_household_name');
  }
  if (inviteCode.length > 80) {
    throw new HttpError(400, 'invalid_invite_code');
  }

  const newPasswordHash = await hashPassword(input.password);
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();

  try {
    let invitation;
    if (inviteCode) {
      const inviteResult = await query(transaction, `
        SELECT InvitationId, HouseholdId, ExpiresAt, MaxUses, UseCount, RevokedAt
        FROM dbo.BnkHouseholdInvitations WITH (UPDLOCK, HOLDLOCK)
        WHERE CodeHash = @codeHash;
      `, [['codeHash', sql.VarBinary(32), hashRefreshToken(inviteCode)]]);
      invitation = inviteResult.recordset[0];
      if (
        !invitation ||
        invitation.RevokedAt ||
        invitation.ExpiresAt <= new Date() ||
        invitation.UseCount >= invitation.MaxUses
      ) {
        throw new HttpError(400, 'invalid_invite_code');
      }
    }

    const userResult = await query(transaction, `
      INSERT INTO dbo.BnkUsers (FullName, Email, PasswordHash, CreatedAt)
      OUTPUT INSERTED.UserId
      VALUES (@fullName, @email, @passwordHash, SYSUTCDATETIME());
    `, [
      ['fullName', sql.NVarChar(FULL_NAME_MAX_LENGTH), fullName],
      ['email', sql.NVarChar(EMAIL_MAX_LENGTH), email],
      ['passwordHash', sql.NVarChar(255), newPasswordHash],
    ]);
    const userId = userResult.recordset[0].UserId;

    if (householdName) {
      const householdResult = await query(transaction, `
        INSERT INTO dbo.BnkHouseholds (Name, InviteCode, CreatedByUserId, CreatedAt)
        OUTPUT INSERTED.HouseholdId
        VALUES (@name, NULL, @userId, SYSUTCDATETIME());
      `, [
        ['name', sql.NVarChar(HOUSEHOLD_NAME_MAX_LENGTH), householdName],
        ['userId', sql.Int, userId],
      ]);
      const householdId = householdResult.recordset[0].HouseholdId;
      await query(transaction, `
        INSERT INTO dbo.BnkHouseholdMembers (HouseholdId, UserId, Role, CreatedAt)
        VALUES (@householdId, @userId, N'ADMIN', SYSUTCDATETIME());
      `, [
        ['householdId', sql.Int, householdId],
        ['userId', sql.Int, userId],
      ]);
    } else if (invitation) {
      await query(transaction, `
        INSERT INTO dbo.BnkHouseholdMembers (HouseholdId, UserId, Role, CreatedAt)
        VALUES (@householdId, @userId, N'MEMBER', SYSUTCDATETIME());
        UPDATE dbo.BnkHouseholdInvitations
        SET UseCount = UseCount + 1
        WHERE InvitationId = @invitationId;
      `, [
        ['householdId', sql.Int, invitation.HouseholdId],
        ['userId', sql.Int, userId],
        ['invitationId', sql.UniqueIdentifier, invitation.InvitationId],
      ]);
    }

    const tokens = await issueSession(transaction, userId, secret);
    await transaction.commit();
    return tokens;
  } catch (error) {
    await rollback(transaction, error);
    if (error instanceof HttpError) throw error;
    if (error.number === 2601 || error.number === 2627) {
      throw new HttpError(409, 'email_already_registered');
    }
    throw error;
  }
}

async function login(emailInput, password, secret) {
  validateCredentials(emailInput, password, false);
  const email = normalizeEmail(emailInput);
  const pool = await getPool();
  const result = await pool.request()
    .input('email', sql.NVarChar(EMAIL_MAX_LENGTH), email)
    .query(`
      SELECT UserId, PasswordHash
      FROM dbo.BnkUsers
      WHERE Email = @email;
    `);
  const user = result.recordset[0];
  const verification = user
    ? await verifyPassword(password, user.PasswordHash)
    : { valid: false, needsRehash: false };
  if (!user || !verification.valid) {
    throw new HttpError(401, 'invalid_credentials');
  }

  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    if (verification.needsRehash) {
      const upgradedHash = await hashPassword(password);
      await query(transaction, `
        UPDATE dbo.BnkUsers
        SET PasswordHash = @newHash
        WHERE UserId = @userId AND PasswordHash = @oldHash;
      `, [
        ['newHash', sql.NVarChar(255), upgradedHash],
        ['userId', sql.Int, user.UserId],
        ['oldHash', sql.NVarChar(255), user.PasswordHash],
      ]);
    }
    const tokens = await issueSession(transaction, user.UserId, secret);
    await transaction.commit();
    return tokens;
  } catch (error) {
    await rollback(transaction, error);
    throw error;
  }
}

async function refresh(refreshToken, secret) {
  if (
    typeof refreshToken !== 'string' ||
    refreshToken.length < 32 ||
    refreshToken.length > 256
  ) {
    throw new HttpError(401, 'invalid_refresh_token');
  }
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();

  try {
    const result = await query(transaction, `
      SELECT t.UserTokenId, t.TokenFamilyId, t.UserId, t.ExpiresAt, t.IsRevoked
      FROM dbo.BnkUserTokens AS t WITH (UPDLOCK, HOLDLOCK)
      WHERE t.Token = @tokenHash;
    `, [['tokenHash', sql.NVarChar(128), tokenDigest(refreshToken)]]);
    const session = result.recordset[0];

    if (!session) {
      await transaction.rollback();
      throw new HttpError(401, 'invalid_refresh_token');
    }
    if (session.IsRevoked) {
      await query(transaction, `
        UPDATE dbo.BnkUserTokens
        SET IsRevoked = 1
        WHERE TokenFamilyId = @familyId AND IsRevoked = 0;
      `, [['familyId', sql.UniqueIdentifier, session.TokenFamilyId]]);
      await transaction.commit();
      throw new HttpError(401, 'refresh_token_reused');
    }
    if (session.ExpiresAt <= new Date()) {
      await query(transaction, `
        UPDATE dbo.BnkUserTokens
        SET IsRevoked = 1
        WHERE TokenFamilyId = @familyId AND IsRevoked = 0;
      `, [['familyId', sql.UniqueIdentifier, session.TokenFamilyId]]);
      await transaction.commit();
      throw new HttpError(401, 'invalid_refresh_token');
    }

    const next = await issueSession(
      transaction,
      session.UserId,
      secret,
      session.TokenFamilyId,
    );
    await query(transaction, `
      UPDATE dbo.BnkUserTokens
      SET IsRevoked = 1
      WHERE UserTokenId = @userTokenId AND IsRevoked = 0;
    `, [['userTokenId', sql.Int, session.UserTokenId]]);
    await transaction.commit();
    return next;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    await rollback(transaction, error);
    throw error;
  }
}

async function logout(refreshToken) {
  if (
    typeof refreshToken !== 'string' ||
    refreshToken.length < 32 ||
    refreshToken.length > 256
  ) return;
  const pool = await getPool();
  await pool.request()
    .input('tokenHash', sql.NVarChar(128), tokenDigest(refreshToken))
    .query(`
      UPDATE dbo.BnkUserTokens
      SET IsRevoked = 1
      WHERE Token = @tokenHash AND IsRevoked = 0;
    `);
}

async function createInvitation(userIdInput, householdIdInput, input) {
  const userId = parseUserId(userIdInput);
  const householdId = parseHouseholdId(householdIdInput);
  const expiresInDays = Number.isInteger(input.expiresInDays)
    ? input.expiresInDays
    : 7;
  const maxUses = Number.isInteger(input.maxUses) ? input.maxUses : 1;
  if (expiresInDays < 1 || expiresInDays > 30 || maxUses < 1 || maxUses > 50) {
    throw new HttpError(400, 'invalid_invitation_options');
  }

  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    const membership = await query(transaction, `
      SELECT Role
      FROM dbo.BnkHouseholdMembers
      WHERE HouseholdId = @householdId AND UserId = @userId;
    `, [
      ['householdId', sql.Int, householdId],
      ['userId', sql.Int, userId],
    ]);
    const role = membership.recordset[0]?.Role?.toUpperCase();
    if (!['ADMIN', 'OWNER'].includes(role)) {
      throw new HttpError(403, 'household_admin_required');
    }

    const invitationId = randomUUID();
    const code = `CF-${randomBytes(16).toString('hex').toUpperCase()}`;
    const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);
    await query(transaction, `
      INSERT INTO dbo.BnkHouseholdInvitations
        (InvitationId, HouseholdId, CreatedByUserId, CodeHash, ExpiresAt, MaxUses)
      VALUES
        (@invitationId, @householdId, @userId, @codeHash, @expiresAt, @maxUses);
    `, [
      ['invitationId', sql.UniqueIdentifier, invitationId],
      ['householdId', sql.Int, householdId],
      ['userId', sql.Int, userId],
      ['codeHash', sql.VarBinary(32), hashRefreshToken(code)],
      ['expiresAt', sql.DateTime2, expiresAt],
      ['maxUses', sql.Int, maxUses],
    ]);
    await transaction.commit();
    return {
      invitationId,
      code,
      expiresAt: expiresAt.toISOString(),
      maxUses,
    };
  } catch (error) {
    await rollback(transaction, error);
    throw error;
  }
}

async function revokeInvitation(userIdInput, householdIdInput, invitationIdInput) {
  const userId = parseUserId(userIdInput);
  const householdId = parseHouseholdId(householdIdInput);
  if (
    typeof invitationIdInput !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(invitationIdInput)
  ) {
    throw new HttpError(400, 'invalid_invitation_id');
  }

  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    const membership = await query(transaction, `
      SELECT Role
      FROM dbo.BnkHouseholdMembers
      WHERE HouseholdId = @householdId AND UserId = @userId;
    `, [
      ['householdId', sql.Int, householdId],
      ['userId', sql.Int, userId],
    ]);
    const role = membership.recordset[0]?.Role?.toUpperCase();
    if (!['ADMIN', 'OWNER'].includes(role)) {
      throw new HttpError(403, 'household_admin_required');
    }

    const result = await query(transaction, `
      UPDATE dbo.BnkHouseholdInvitations
      SET RevokedAt = SYSUTCDATETIME()
      WHERE InvitationId = @invitationId
        AND HouseholdId = @householdId
        AND RevokedAt IS NULL;
    `, [
      ['invitationId', sql.UniqueIdentifier, invitationIdInput],
      ['householdId', sql.Int, householdId],
    ]);
    if (result.rowsAffected[0] === 0) {
      throw new HttpError(404, 'invitation_not_found');
    }
    await transaction.commit();
  } catch (error) {
    await rollback(transaction, error);
    throw error;
  }
}

async function listHouseholds(userIdInput) {
  const userId = parseUserId(userIdInput);
  const pool = await getPool();
  const result = await pool.request()
    .input('userId', sql.Int, userId)
    .query(`
      SELECT h.HouseholdId, h.Name, hm.Role
      FROM dbo.BnkHouseholdMembers AS hm
      INNER JOIN dbo.BnkHouseholds AS h ON h.HouseholdId = hm.HouseholdId
      WHERE hm.UserId = @userId
      ORDER BY h.CreatedAt, h.HouseholdId;
    `);
  return result.recordset.map((household) => ({
    householdId: household.HouseholdId,
    name: household.Name,
    role: household.Role.toUpperCase() === 'ADMIN'
      ? 'OWNER'
      : household.Role.toUpperCase(),
  }));
}

module.exports = {
  createInvitation,
  listHouseholds,
  login,
  logout,
  refresh,
  register,
  revokeInvitation,
};
