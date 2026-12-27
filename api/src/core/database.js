'use strict';

const sql = require('mssql');

let poolPromise;

async function getPool() {
  if (!process.env.SQL_CONNECTION_STRING) {
    throw new Error('SQL_CONNECTION_STRING is not configured.');
  }
  if (!poolPromise) {
    const connectionConfig = sql.ConnectionPool.parseConnectionString(
      process.env.SQL_CONNECTION_STRING,
    );
    const pool = new sql.ConnectionPool({
      ...connectionConfig,
      pool: {
        max: 2,
        min: 0,
        idleTimeoutMillis: 30000,
      },
      options: {
        ...connectionConfig.options,
        encrypt: true,
        trustServerCertificate: false,
      },
    });
    poolPromise = pool.connect().catch((error) => {
      poolPromise = undefined;
      throw error;
    });
  }
  return poolPromise;
}

module.exports = { getPool, sql };

