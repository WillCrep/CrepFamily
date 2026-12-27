'use strict';

const { app } = require('@azure/functions');
const { registerFunctions } = require('./register');

registerFunctions(app);

