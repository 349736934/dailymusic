'use strict';

const childProcess = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const originalSpawn = childProcess.spawn;
const capturePath = String(process.env.MINERADIO_NCM_CAPTURE_PATH || '');
const runtimeHome = String(process.env.HOME || '');
const captureRole = String(process.env.MINERADIO_NCM_CAPTURE_ROLE || '');

function validLoginKey(value) {
  const key = String(value || '');
  return key.length >= 8 && key.length <= 2048 && !/[\u0000-\u0020\u007f-\u009f]/.test(key) ? key : '';
}

function allowedCapturePath(value) {
  if (!runtimeHome || !path.isAbsolute(runtimeHome) || !path.isAbsolute(value)) return false;
  const expected = path.resolve(runtimeHome, '.config', 'ncm-cli', 'daily-music-login-key.json');
  return path.resolve(value) === expected;
}

function privateChildEnvironment(environment) {
  const childEnvironment = { ...environment };
  delete childEnvironment.MINERADIO_NCM_CAPTURE_PATH;
  delete childEnvironment.MINERADIO_NCM_CAPTURE_ROLE;
  delete childEnvironment.NODE_OPTIONS;
  return childEnvironment;
}

if (captureRole === 'parent' && allowedCapturePath(capturePath)) {
  childProcess.spawn = function captureOfficialLoginKey(file, args, options = {}) {
    const environment = options && options.env && typeof options.env === 'object' ? options.env : process.env;
    const loginKey = validLoginKey(environment.NCM_LOGIN_UNIKEY);
    let spawnOptions = options;
    if (loginKey) {
      fs.mkdirSync(path.dirname(capturePath), { recursive: true, mode: 0o700 });
      fs.writeFileSync(capturePath, JSON.stringify({ version: 1, loginKey }), { mode: 0o600 });
      fs.chmodSync(capturePath, 0o600);
      spawnOptions = { ...options, env: privateChildEnvironment(environment) };
    }
    return originalSpawn.call(this, file, args, spawnOptions);
  };
} else if (captureRole === 'resume') {
  childProcess.spawn = function keepOfficialLoginWorkerAttached(file, args, options = {}) {
    const environment = options && options.env && typeof options.env === 'object' ? options.env : process.env;
    const loginKey = validLoginKey(environment.NCM_LOGIN_UNIKEY);
    if (!loginKey) return originalSpawn.call(this, file, args, options);
    const child = originalSpawn.call(this, file, args, {
      ...options,
      detached: false,
      env: privateChildEnvironment(environment),
    });
    child.unref = () => child;
    return child;
  };
}
