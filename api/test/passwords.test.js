'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { pbkdf2Sync, randomBytes } = require('node:crypto');
const { hashPassword, verifyPassword } = require('../src/core/passwords');

test('new password hashes use independent salts and reject incorrect passwords', async () => {
  const first = await hashPassword('a-long-example-password');
  const second = await hashPassword('a-long-example-password');

  assert.notEqual(first, second);
  assert.match(first, /^\$scrypt\$32768\$8\$1\$/);
  assert.deepEqual(
    await verifyPassword('a-long-example-password', first),
    { valid: true, needsRehash: false },
  );
  assert.deepEqual(
    await verifyPassword('not-the-password', first),
    { valid: false, needsRehash: false },
  );
});

test('legacy PBKDF2 hashes verify and are marked for upgrade', async () => {
  const password = 'existing-account-password';
  const salt = randomBytes(16);
  const derived = pbkdf2Sync(password, salt, 100000, 32, 'sha256');
  const legacyHash = `${salt.toString('base64')}:${derived.toString('base64')}`;

  assert.equal(legacyHash.length, 69);
  assert.deepEqual(
    await verifyPassword(password, legacyHash),
    { valid: true, needsRehash: true },
  );
  assert.deepEqual(
    await verifyPassword('wrong-password', legacyHash),
    { valid: false, needsRehash: true },
  );
});

