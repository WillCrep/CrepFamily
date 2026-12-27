'use strict';

let accessToken = null;
let registrationMode = false;

const form = document.querySelector('#auth-form');
const message = document.querySelector('#message');
const healthStatus = document.querySelector('#health-status');
const healthIndicator = document.querySelector('#health-indicator');
const nameField = document.querySelector('#name-field');
const householdField = document.querySelector('#household-field');
const inviteField = document.querySelector('#invite-field');
const submitButton = document.querySelector('#submit-button');
const passwordInput = document.querySelector('#password');
const fullNameInput = document.querySelector('#full-name');

function showMessage(text, isError = false) {
  message.textContent = text;
  message.classList.toggle('error', isError);
}

async function readResponse(response) {
  if (response.status === 204) return null;
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error(`invalid_server_response_${response.status}`);
  }
  if (!response.ok) {
    throw new Error(body.error || `http_${response.status}`);
  }
  return body;
}

async function checkApi() {
  try {
    const response = await fetch('/api/health', { cache: 'no-store' });
    const body = await readResponse(response);
    healthStatus.textContent = body.status === 'ok' ? 'API disponible' : 'API sin respuesta';
    healthIndicator.classList.toggle('online', body.status === 'ok');
  } catch {
    healthStatus.textContent = 'API no disponible';
    healthIndicator.classList.remove('online');
  }
}

function setRegistrationMode(enabled) {
  registrationMode = enabled;
  nameField.classList.toggle('hidden', !enabled);
  householdField.classList.toggle('hidden', !enabled);
  inviteField.classList.toggle('hidden', !enabled);
  fullNameInput.required = enabled;
  document.querySelector('#auth-title').textContent = enabled ? 'Crear cuenta' : 'Acceso de prueba';
  document.querySelector('#form-description').textContent = enabled
    ? 'Registra una cuenta o utiliza un código para unirte a un hogar.'
    : 'Inicia sesión con tu cuenta.';
  submitButton.textContent = enabled ? 'Registrarme' : 'Iniciar sesión';
  document.querySelector('#toggle-mode').textContent = enabled
    ? 'Ya tengo una cuenta'
    : 'Crear una cuenta';
  passwordInput.autocomplete = enabled ? 'new-password' : 'current-password';
  passwordInput.minLength = enabled ? 12 : 1;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  showMessage('');

  const payload = {
    email: document.querySelector('#email').value.trim(),
    password: passwordInput.value,
  };
  if (registrationMode) {
    payload.fullName = fullNameInput.value.trim();
    payload.householdName = document.querySelector('#household-name').value.trim() || null;
    payload.inviteCode = document.querySelector('#invite-code').value.trim() || null;
  }

  try {
    const path = registrationMode ? 'register' : 'login';
    const response = await fetch(`/api/v1/auth/${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const result = await readResponse(response);
    accessToken = result.accessToken;
    passwordInput.value = '';
    showMessage(registrationMode ? 'Cuenta creada y sesión iniciada.' : 'Sesión iniciada.');
  } catch (error) {
    showMessage(`No se pudo iniciar sesión: ${error.message}`, true);
  }
});

document.querySelector('#toggle-mode').addEventListener('click', () => {
  setRegistrationMode(!registrationMode);
  showMessage('');
});

document.querySelector('#refresh-session').addEventListener('click', async () => {
  try {
    const response = await fetch('/api/v1/auth/refresh', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const result = await readResponse(response);
    accessToken = result.accessToken;
    showMessage('Sesión renovada.');
  } catch (error) {
    accessToken = null;
    showMessage(`No se pudo restaurar la sesión: ${error.message}`, true);
  }
});

document.querySelector('#logout').addEventListener('click', async () => {
  try {
    const response = await fetch('/api/v1/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    await readResponse(response);
    accessToken = null;
    showMessage('Sesión cerrada.');
  } catch (error) {
    showMessage(`No se pudo cerrar sesión: ${error.message}`, true);
  }
});

checkApi();

