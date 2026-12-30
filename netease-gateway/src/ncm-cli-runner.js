import path from 'node:path';
import fs from 'node:fs';
import { spawn as nodeSpawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gatewayError } from './errors.js';
import './ncm-cli-runtime-dependencies.cjs';
// This module is inert unless a short-lived CLI child receives the capture role.
// Importing it here makes Vercel trace the preload file into the function bundle.
import './ncm-cli-login-capture.cjs';
import contractTrace from './ncm-cli-contract-trace.cjs';

const RUNTIME_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const LOGIN_CAPTURE_PRELOAD = path.resolve(MODULE_DIR, 'ncm-cli-login-capture.cjs');
const CONTRACT_TRACE_PRELOAD = path.resolve(MODULE_DIR, 'ncm-cli-contract-trace.cjs');
const LOGIN_KEY_RELATIVE_PATH = path.join('.config', 'ncm-cli', 'daily-music-login-key.json');
const INSPECTABLE_COMMAND_NAMES = new Set([
  'album',
  'history',
  'like',
  'liked',
  'lyric',
  'play',
  'playlist',
  'profile',
  'recommend',
  'search',
  'song',
  'track',
  'user',
]);

function boundedValue(value, name, maxLength, allowNewlines = false) {
  const result = String(value ?? '');
  if (!result || result.length > maxLength || (!allowNewlines && /[\u0000-\u001f\u007f]/.test(result))) {
    throw gatewayError('CLI_COMMAND_INVALID', 400, `The ${name} value is invalid`);
  }
  if (allowNewlines && /[\u0000\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(result)) {
    throw gatewayError('CLI_COMMAND_INVALID', 400, `The ${name} value is invalid`);
  }
  return result;
}

function commandArguments(operation, input = {}) {
  if (operation === 'verifyConfigAppId' || operation === 'verifyConfigPrivateKey') {
    const key = operation === 'verifyConfigAppId' ? 'appId' : 'privateKey';
    return { args: ['config', 'get', key], configPresenceKey: key };
  }
  if (operation === 'inspectVersion') return { args: ['--version'], versionOutput: true };
  if (operation === 'inspectCommandsTrace') return { args: ['commands'], textOutput: true, trace: true };
  if (operation === 'configureAppId') {
    return { args: ['config', 'set', 'appId', boundedValue(input.appId, 'application ID', 256)], discardOutput: true };
  }
  if (operation === 'configurePrivateKey') {
    return { args: ['config', 'set', 'privateKey', boundedValue(input.privateKey, 'private key', 32768, true)], discardOutput: true };
  }
  if (operation === 'loginStart') return { args: ['login', '--background', '--output', 'json'], captureLogin: true, discardOutput: false };
  if (operation === 'loginResume') return { args: ['login', '--output', 'json'], discardOutput: false, parseFailureOutput: true, resumeLogin: true };
  if (operation === 'loginCheck') return { args: ['login', '--check', '--output', 'json'], discardOutput: false };
  if (operation === 'logout') return { args: ['logout', '--output', 'json'], discardOutput: false };
  if (operation === 'inspectCommands') return { args: ['commands'], discardOutput: false, textOutput: true };
  if (operation === 'inspectRootHelp') return { args: ['--help'], discardOutput: false, textOutput: true };
  if (operation === 'inspectCommandHelp') {
    const commandName = boundedValue(input.commandName, 'command name', 64);
    if (!INSPECTABLE_COMMAND_NAMES.has(commandName)) {
      throw gatewayError('CLI_COMMAND_INVALID', 400, 'The NetEase CLI command is not allowed');
    }
    return { args: [commandName, '--help'], discardOutput: false, textOutput: true };
  }
  throw gatewayError('CLI_COMMAND_INVALID', 400, 'The NetEase CLI command is not allowed');
}

function loginKeyPath(runtimePath) {
  const destination = path.resolve(runtimePath, LOGIN_KEY_RELATIVE_PATH);
  if (!destination.startsWith(`${runtimePath}${path.sep}`)) throw gatewayError('CLI_STATE_INVALID', 502, 'The official NetEase login state is invalid');
  return destination;
}

function readLoginKey(runtimePath) {
  const destination = loginKeyPath(runtimePath);
  let stat;
  let payload;
  try {
    stat = fs.lstatSync(destination);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1 || stat.size > 4096) throw new Error('invalid file');
    payload = JSON.parse(fs.readFileSync(destination, 'utf8'));
  } catch {
    throw gatewayError('CLI_STATE_INVALID', 502, 'The official NetEase login state is unavailable');
  }
  const loginKey = String(payload?.loginKey || '');
  if (payload?.version !== 1 || loginKey.length < 8 || loginKey.length > 2048 || /[\u0000-\u0020\u007f-\u009f]/.test(loginKey)) {
    throw gatewayError('CLI_STATE_INVALID', 502, 'The official NetEase login state is invalid');
  }
  return loginKey;
}

function validDeviceRecord(input = {}) {
  const deviceId = String(input.deviceId || '');
  const createdAt = Number(input.createdAt);
  if (!/^ncmcli_[0-9a-f]{24}$/.test(deviceId) || !Number.isSafeInteger(createdAt) || createdAt < 0) {
    throw gatewayError('CLI_DEVICE_INVALID', 400, 'The NetEase CLI device identity is invalid');
  }
  return { deviceId, createdAt };
}

function childEnvironment(runtimePath, spec) {
  const env = {
    HOME: runtimePath,
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    NODE_ENV: 'production',
    PATH: String(process.env.PATH || ''),
  };
  if (spec.captureLogin) {
    const destination = loginKeyPath(runtimePath);
    fs.mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });
    env.NODE_OPTIONS = `--require=${LOGIN_CAPTURE_PRELOAD}`;
    env.MINERADIO_NCM_CAPTURE_PATH = destination;
    env.MINERADIO_NCM_CAPTURE_ROLE = 'parent';
  }
  if (spec.resumeLogin) {
    env.NCM_LOGIN_UNIKEY = readLoginKey(runtimePath);
    env.NODE_OPTIONS = `--require=${LOGIN_CAPTURE_PRELOAD}`;
    env.MINERADIO_NCM_CAPTURE_ROLE = 'resume';
  }
  if (process.platform === 'win32') {
    if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
    if (process.env.COMSPEC) env.COMSPEC = process.env.COMSPEC;
  }
  return env;
}

function parseJsonObject(output) {
  const text = String(output || '').replace(/\u001b\[[0-9;]*m/g, '').trim();
  if (!text || text[0] !== '{' || text[text.length - 1] !== '}') {
    throw gatewayError('CLI_OUTPUT_INVALID', 502, 'The official NetEase CLI returned invalid output');
  }
  try {
    const value = JSON.parse(text);
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error('not an object');
    return value;
  } catch {
    throw gatewayError('CLI_OUTPUT_INVALID', 502, 'The official NetEase CLI returned invalid output');
  }
}

function parsePlainText(output) {
  const text = String(output || '')
    .replace(/\u001b\[[0-9;]*m/g, '')
    .replace(/\r\n?/g, '\n')
    .trim();
  if (!text || /[\u0000\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
    throw gatewayError('CLI_OUTPUT_INVALID', 502, 'The official NetEase CLI returned invalid output');
  }
  return Object.freeze({ text });
}

function failureDiagnostic(stderr) {
  const value = String(stderr || '');
  if (/cannot find module|module_not_found/i.test(value)) return 'RUNTIME_MODULE_MISSING';
  if (/eacces|permission denied|read-only file system|erofs/i.test(value)) return 'FILESYSTEM_PERMISSION';
  if (/enoent|no such file or directory/i.test(value)) return 'RUNTIME_FILE_MISSING';
  if (/unknown option|missing required argument|usage:/i.test(value)) return 'ARGUMENT_REJECTED';
  if (/api key.*(?:未设置|not set|missing)/i.test(value)) return 'CREDENTIAL_NOT_CONFIGURED';
  return 'UNCLASSIFIED';
}

export function createNcmCliRunner(options = {}) {
  const executable = path.resolve(String(options.executable || ''));
  const stateRoot = path.resolve(String(options.stateRoot || ''));
  const spawnImpl = typeof options.spawnImpl === 'function' ? options.spawnImpl : nodeSpawn;
  const timeoutMs = Math.max(25, Math.min(30_000, Number(options.timeoutMs) || 10_000));
  const resumeTimeoutMs = Math.max(25, Math.min(timeoutMs, Number(options.resumeTimeoutMs) || 6_500));
  const maxOutputBytes = Math.max(1024, Math.min(1024 * 1024, Number(options.maxOutputBytes) || 64 * 1024));

  if (!path.isAbsolute(String(options.executable || ''))) {
    throw gatewayError('CLI_CONFIG_INVALID', 500, 'The NetEase CLI executable path must be absolute');
  }
  if (!path.isAbsolute(String(options.stateRoot || '')) || stateRoot === path.parse(stateRoot).root) {
    throw gatewayError('CLI_CONFIG_INVALID', 500, 'The NetEase CLI state root must be a non-root absolute path');
  }

  function runtimePath(runtimeId) {
    const id = String(runtimeId || '');
    if (!RUNTIME_ID.test(id)) throw gatewayError('CLI_RUNTIME_INVALID', 400, 'The NetEase CLI runtime ID is invalid');
    const resolved = path.resolve(stateRoot, id);
    if (path.dirname(resolved) !== stateRoot) throw gatewayError('CLI_RUNTIME_INVALID', 400, 'The NetEase CLI runtime ID is invalid');
    return resolved;
  }

  async function run(runtimeId, operation, input = {}) {
    const spec = commandArguments(operation, input);
    const cwd = runtimePath(runtimeId);
    const signal = input.signal;
    if (signal?.aborted) throw gatewayError('CLI_ABORTED', 499, 'The NetEase CLI request was cancelled');
    const traceDir = spec.trace ? fs.mkdtempSync(path.join(cwd, '.contract-trace-')) : '';
    const tracePath = traceDir && path.join(traceDir, 'trace.json');

    return new Promise((resolve, reject) => {
      let output = '';
      let outputBytes = 0;
      let stderrDiagnostic = '';
      let settled = false;
      let failure = null;
      let child;

      function finish(error, value) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', abort);
        if (traceDir) fs.rmSync(traceDir, { recursive: true, force: true });
        if (error) reject(error);
        else resolve(value);
      }

      function stop(error) {
        if (failure) return;
        failure = error;
        if (!child || child.killed) return;
        if (process.platform !== 'win32' && Number.isInteger(child.pid) && child.pid > 1) {
          try {
            process.kill(-child.pid, 'SIGTERM');
            return;
          } catch {
            // Fall back to terminating the direct child when no process group exists.
          }
        }
        child.kill('SIGTERM');
      }

      function abort() {
        stop(gatewayError('CLI_ABORTED', 499, 'The NetEase CLI request was cancelled'));
      }

      const operationTimeoutMs = spec.resumeLogin ? resumeTimeoutMs : timeoutMs;
      const timer = setTimeout(() => {
        stop(gatewayError('CLI_TIMEOUT', 504, 'The official NetEase CLI timed out', true));
      }, operationTimeoutMs);

      try {
        const env = childEnvironment(cwd, spec);
        if (spec.trace) {
          env.NODE_OPTIONS = `--require=${CONTRACT_TRACE_PRELOAD}`;
          env.MINERADIO_NCM_DIAGNOSTIC_PATH = tracePath;
          env.MINERADIO_NCM_DIAGNOSTIC_ROLE = 'contract';
        }
        child = spawnImpl(executable, spec.args, {
          cwd,
          detached: process.platform !== 'win32',
          env,
          shell: false,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        });
      } catch (error) {
        finish(error?.code
          ? error
          : gatewayError('CLI_UNAVAILABLE', 503, 'The official NetEase CLI is unavailable', true));
        return;
      }

      if (signal) signal.addEventListener('abort', abort, { once: true });

      function collect(chunk) {
        outputBytes += chunk.length;
        if (outputBytes > maxOutputBytes) {
          stop(gatewayError('CLI_OUTPUT_INVALID', 502, 'The official NetEase CLI returned too much output'));
          return;
        }
        if (!spec.discardOutput) output += chunk.toString('utf8');
      }

      child.stdout?.on('data', collect);
      child.stderr?.on('data', (chunk) => {
        outputBytes += chunk.length;
        if (stderrDiagnostic.length < 8192) stderrDiagnostic += chunk.toString('utf8').slice(0, 8192 - stderrDiagnostic.length);
        if (outputBytes > maxOutputBytes) stop(gatewayError('CLI_OUTPUT_INVALID', 502, 'The official NetEase CLI returned too much output'));
      });
      child.once('error', () => finish(gatewayError('CLI_UNAVAILABLE', 503, 'The official NetEase CLI is unavailable', true)));
      child.once('close', (code) => {
        if (failure) return finish(failure);
        if (code !== 0) {
          if (spec.parseFailureOutput) {
            try {
              return finish(null, parseJsonObject(output));
            } catch {
              // Fall through to the bounded fixed diagnostic below.
            }
          }
          const error = gatewayError('CLI_FAILED', 502, 'The official NetEase CLI could not complete the request');
          error.operation = operation;
          error.exitCode = Number.isInteger(code) ? code : -1;
          error.diagnostic = failureDiagnostic(stderrDiagnostic);
          return finish(error);
        }
        if (spec.discardOutput) return finish(null, { success: true });
        try {
          if (spec.captureLogin) readLoginKey(cwd);
          if (spec.configPresenceKey) {
            // Pinned 0.1.7 exits zero for both configured and missing values.
            const value = String(output).trim();
            return finish(null, { success: value.startsWith(spec.configPresenceKey + ': ')
              && /\(凭证文件\)$/.test(value) && !/\(未配置\)/.test(value) });
          }
          if (spec.versionOutput) {
            const value = String(output).trim();
            if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(value)) throw gatewayError('CLI_OUTPUT_INVALID', 502, 'The official CLI version is invalid');
            return finish(null, { text: value });
          }
          const value = spec.textOutput ? parsePlainText(output) : parseJsonObject(output);
          if (spec.trace) {
            let trace;
            try {
              const stat = fs.lstatSync(tracePath);
              if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16384) throw new Error('invalid trace');
              trace = contractTrace.normalizeTrace(JSON.parse(fs.readFileSync(tracePath, 'utf8')));
            } catch { throw gatewayError('CLI_DIAGNOSTIC_UNAVAILABLE', 502, 'The official CLI diagnostic is unavailable'); }
            return finish(null, { ...value, networkTrace: trace });
          }
          finish(null, value);
        } catch (error) {
          finish(error);
        }
      });
    });
  }

  async function prepareDevice(runtimeId, input = {}) {
    const cwd = runtimePath(runtimeId);
    const record = validDeviceRecord(input);
    const destination = path.resolve(cwd, '.netease_mcp_device.json');
    if (path.dirname(destination) !== cwd) throw gatewayError('CLI_DEVICE_INVALID', 400, 'The NetEase CLI device path is invalid');
    try {
      fs.writeFileSync(destination, JSON.stringify(record), { flag: 'wx', mode: 0o600 });
      fs.chmodSync(destination, 0o600);
    } catch (error) {
      if (error?.code === 'EEXIST') throw gatewayError('CLI_DEVICE_CONFLICT', 409, 'The NetEase CLI device identity already exists');
      throw error;
    }
    return Object.freeze({ prepared: true });
  }

  return Object.freeze({ prepareDevice, run });
}
