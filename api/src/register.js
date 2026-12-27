'use strict';

const { registerAuthFunctions } = require('./modules/auth/handlers');
const { registerFinanceFunctions } = require('./modules/finance/handlers');

function registerFunctions(app) {
  app.http('health', {
    methods: ['GET'],
    authLevel: 'anonymous',
    route: 'health',
    handler: async () => ({
      status: 200,
      jsonBody: { status: 'ok', service: 'crepfamily-api' },
      headers: {
        'Cache-Control': 'no-store',
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      },
    }),
  });

  registerAuthFunctions(app);
  registerFinanceFunctions(app);
}

module.exports = { registerFunctions };

