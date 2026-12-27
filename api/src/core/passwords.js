'use strict';

const { promisify } = require('node:util');
const {
  pbkdf2: pbkdf2Callback,
  randomBytes,
  scrypt: scryptCallback,
  timingSafeEqual,
} = require('node:crypto');

const pbkdf2 = promisify(pbkdf2Callback);
const scrypt = promisify(scryptCallback);
const KEY_LENGTH = 64;
const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_OPTIONS = {
  N: SCRYPT_N,
  r: SCRYPT_R,
  p: SCRYPT_P,
  maxmem: 64 * 1024 * 1024,
};
const LEGACY_PBKDF2_ITERATIONS = 100000;
const LEGACY_HASH_LENGTH = 32;

async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, KEY_LENGTH, SCRYPT_OPTIONS);
  return [
    '$scrypt',
    SCRYPT_N,
    SCRYPT_R,
    SCRYPT_P,
    salt.toString('base64url'),
    hash.toString('base64url'),
  ].join('$');
}

function decodeBase64Url(value) {
  const decoded = Buffer.from(value, 'base64url');
  return decoded.toString('base64url') === value ? decoded : null;
}

async function verifyScryptPassword(password, encodedHash) {
  const parts = encodedHash.split('$');
  if (
    parts.length !== 7 ||
    parts[1] !== 'scrypt' ||
    parts[2] !== String(SCRYPT_N) ||
    parts[3] !== String(SCRYPT_R) ||
    parts[4] !== String(SCRYPT_P)
  ) {
    return false;
  }
  const salt = decodeBase64Url(parts[5]);
  const expectedHash = decodeBase64Url(parts[6]);
  if (!salt || salt.length !== 16 || !expectedHash || expectedHash.length !== KEY_LENGTH) {
    return false;
  }
  const actualHash = await scrypt(password, salt, expectedHash.length, SCRYPT_OPTIONS);
  return timingSafeEqual(actualHash, expectedHash);
}

async function verifyLegacyPassword(password, encodedHash) {
  const parts = encodedHash.split(':');
  if (parts.length !== 2) return false;
  const salt = Buffer.from(parts[0], 'base64');
  const expectedHash = Buffer.from(parts[1], 'base64');
  if (
    salt.length !== 16 ||
    expectedHash.length !== LEGACY_HASH_LENGTH ||
    salt.toString('base64') !== parts[0] ||
    expectedHash.toString('base64') !== parts[1]
  ) {
    return false;
  }
  const actualHash = await pbkdf2(
    password,
    salt,
    LEGACY_PBKDF2_ITERATIONS,
    LEGACY_HASH_LENGTH,
    'sha256',
  );
  return timingSafeEqual(actualHash, expectedHash);
}

async function verifyPassword(password, encodedHash) {
  if (typeof encodedHash !== 'string') {
    return { valid: false, needsRehash: false };
  }
  if (encodedHash.startsWith('$scrypt$')) {
    return {
      valid: await verifyScryptPassword(password, encodedHash),
      needsRehash: false,
    };
  }
  return {
    valid: await verifyLegacyPassword(password, encodedHash),
    needsRehash: true,
  };
}

module.exports = { hashPassword, verifyPassword };
