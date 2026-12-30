#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const modePath = path.join(process.cwd(), '.fake-ncm-mode');
const mode = fs.existsSync(modePath) ? fs.readFileSync(modePath, 'utf8').trim() : 'ok';
const args = process.argv.slice(2);

if (mode === 'hang') {
  setInterval(() => {}, 60_000);
} else if (mode === 'failed') {
  process.stderr.write('private diagnostic output must stay discarded');
  process.exitCode = 19;
} else if (mode === 'failed-module') {
  process.stderr.write("Cannot find module 'private-package-name'");
  process.exitCode = 1;
} else if (mode === 'overflow') {
  process.stdout.write('x'.repeat(32 * 1024));
} else if (mode === 'malformed') {
  process.stdout.write('not json');
} else if (args[0] === 'config' && args[1] === 'set') {
  process.stdout.write(JSON.stringify({ success: true, echoed: args[3] }));
} else if (args[0] === 'config' && args[1] === 'get') {
  process.stdout.write(`${args[2]}: ${mode === 'missing-config' ? '(未配置)' : 'fixture-secret-value (凭证文件)'}`);
} else if (args[0] === '--version') {
  process.stdout.write('0.1.7\n');
} else if (args[0] === 'login' && args.includes('--background')) {
  if (process.env.NCM_LOGIN_UNIKEY) {
    process.stdout.write(JSON.stringify({ success: true, message: 'fixture detached authorization resumed' }));
  } else {
    const child = spawn(process.execPath, ['-e', ''], {
      detached: true,
      env: { ...process.env, NCM_LOGIN_UNIKEY: 'fixture-one-time-login-key-1234' },
      stdio: 'ignore',
    });
    child.unref();
    process.stdout.write(JSON.stringify({
      success: true,
      data: { loginUrl: 'https://music.163.com/official-login?code=fixture' },
    }));
  }
} else if (args[0] === 'login' && process.env.NCM_LOGIN_UNIKEY) {
  const workerDelayMs = mode === 'resume-hang' ? 60_000 : 80;
  const child = spawn(process.execPath, ['-e', `setTimeout(() => {}, ${workerDelayMs})`], {
    detached: true,
    env: { ...process.env },
    stdio: 'ignore',
  });
  child.unref();
  process.stdout.write(JSON.stringify({ success: true, message: 'fixture foreground authorization completed' }));
} else if (args[0] === 'login' && args.includes('--check')) {
  process.stdout.write(JSON.stringify({ success: false, message: '未登录' }));
} else if (args[0] === 'logout') {
  process.stdout.write(JSON.stringify({ success: true, message: '已退出登录' }));
} else if (args[0] === 'commands') {
  process.stdout.write('search song --keyword <text>  Search songs\n  --limit <number>  Page size\nplaylist list  List authorized playlists\n');
} else if (args[0] === '--help') {
  process.stdout.write('Usage: ncm-cli <command>\nCommands: search playlist login logout\n');
} else if (args[0] === 'search' && args[1] === '--help') {
  process.stdout.write('Usage: ncm-cli search song --keyword <text> --output json\n');
} else {
  process.stderr.write(JSON.stringify({ args }));
  process.exitCode = 2;
}
