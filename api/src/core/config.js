'use strict';

function getConfig() {
  const jwtSecret = process.env.JWT_ACCESS_SECRET;
  const sqlConnectionString = process.env.SQL_CONNECTION_STRING;

  if (!jwtSecret || Buffer.byteLength(jwtSecret, 'utf8') < 32) {
    throw new Error('JWT_ACCESS_SECRET must contain at least 32 bytes.');
  }
  if (!sqlConnectionString) {
    throw new Error('SQL_CONNECTION_STRING is not configured.');
  }

  return {
    jwtSecret,
    sqlConnectionString,
  };
}

module.exports = { getConfig };

