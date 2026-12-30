import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const extensionRoot = path.join(root, 'chrome-extension');
const expectedExtensionId = 'ebedknclnfgfbfdbcefeaoebaaokffah';
const resumeMode = process.argv.includes('--resume');
const profileArgument = process.argv.find((argument) => argument.startsWith('--profile='));
const explicitProfileRoot = profileArgument ? path.resolve(profileArgument.slice('--profile='.length)) : '';

if (explicitProfileRoot) {
  assert.equal(path.isAbsolute(explicitProfileRoot), true, 'The resumed Chrome profile path must be absolute');
  assert.match(path.basename(explicitProfileRoot), /^daily-music-netease-live-/, 'Refusing to use an unrelated Chrome profile');
  assert.equal(fs.existsSync(explicitProfileRoot), true, 'The resumed Chrome profile does not exist');
}
if (resumeMode) assert.ok(explicitProfileRoot, '--resume requires --profile=/absolute/daily-music-netease-live-*');

const profileRoot = explicitProfileRoot || fs.mkdtempSync(path.join(os.tmpdir(), 'daily-music-netease-live-'));

async function extensionIdFor(context) {
  let workers = context.serviceWorkers();
  if (!workers.length) await context.waitForEvent('serviceworker', { timeout: 15_000 });
  workers = context.serviceWorkers();
  const worker = workers.find((candidate) => candidate.url().startsWith('chrome-extension://'));
  assert.ok(worker, 'Daily Music service worker did not start');
  return new URL(worker.url()).host;
}

async function enterThroughSplash(page) {
  if (!await page.locator('#splash').count()) return;
  if (!await page.evaluate(() => document.body.classList.contains('splash-active'))) return;
  await page.waitForFunction(() => document.getElementById('splash')?.classList.contains('ready'), null, { timeout: 15_000 });
  await page.locator('#splash').click();
  await page.waitForFunction(() => !document.body.classList.contains('splash-active'), null, { timeout: 10_000 });
}

async function providerRequest(page, operation) {
  return page.evaluate((requestedOperation) => new Promise((resolve) => {
    chrome.runtime.sendMessage({
      type: 'provider:request',
      providerId: 'netease',
      operation: requestedOperation,
      params: {},
    }, (response) => resolve(response || {
      ok: false,
      error: { code: 'NO_RESPONSE' },
    }));
  }), operation);
}

function safeProviderResult(result) {
  return {
    ok: result?.ok === true,
    status: typeof result?.data?.status === 'string' ? result.data.status : null,
    authenticated: result?.data?.authenticated === true,
    accountPresent: Boolean(result?.data?.account),
    errorCode: typeof result?.error?.code === 'string' ? result.error.code : null,
  };
}

function safeContractResult(result) {
  const data = result?.data && typeof result.data === 'object' ? result.data : {};
  const capabilities = data.capabilities && typeof data.capabilities === 'object' ? data.capabilities : {};
  return {
    ok: result?.ok === true,
    commandNames: Array.isArray(data.commandNames) ? data.commandNames.map(String) : [],
    capabilityNames: Object.keys(capabilities).filter((name) => capabilities[name] === true).sort(),
    operationNames: data.operations && typeof data.operations === 'object' ? Object.keys(data.operations).sort() : [],
    errorCode: typeof result?.error?.code === 'string' ? result.error.code : null,
  };
}

const context = await chromium.launchPersistentContext(profileRoot, {
  headless: false,
  viewport: { width: 1440, height: 1000 },
  args: [
    `--disable-extensions-except=${extensionRoot}`,
    `--load-extension=${extensionRoot}`,
    '--no-first-run',
    '--no-default-browser-check',
  ],
});

try {
  const extensionId = await extensionIdFor(context);
  assert.equal(extensionId, expectedExtensionId, 'The unpacked build does not have the published extension ID');
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/app/index.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.MineRadioAccountUI && window.NeteaseMusicProvider && window.MineRadioI18n, null, { timeout: 30_000 });
  await enterThroughSplash(page);

  if (resumeMode) {
    const session = await providerRequest(page, 'getSession');
    const contract = session?.data?.authenticated === true
      ? await providerRequest(page, 'inspectOfficialContract')
      : null;
    process.stdout.write(`${JSON.stringify({
      event: 'RESUMED_QR_SESSION',
      extensionId,
      session: safeProviderResult(session),
      contract: contract ? safeContractResult(contract) : null,
    })}\n`);
    await context.close();
    process.exit(0);
  }

  await page.evaluate(() => window.MineRadioI18n.setLocale('en-US'));
  await page.locator('#mineradio-account-entry').click();
  await page.locator('#mineradio-account-modal').waitFor({ state: 'visible' });
  await page.locator('[data-account-action="select-provider"][data-account-provider="netease"]').click();
  await page.waitForFunction(() => window.NeteaseMusicProvider.getState().initialized === true, null, { timeout: 15_000 });
  const initial = await page.evaluate(() => window.NeteaseMusicProvider.getState().status);
  process.stdout.write(`${JSON.stringify({ event: 'NETEASE_INITIALIZED', status: initial, extensionId })}\n`);
  await page.locator('[data-account-action="netease-login"]').click();
  await page.waitForFunction(() => ['pending', 'scanned', 'authenticated'].includes(window.NeteaseMusicProvider.getState().status), null, { timeout: 120_000 });
  const ready = await page.evaluate(() => {
    const state = window.NeteaseMusicProvider.getState();
    const image = document.querySelector('.mineradio-provider-qr');
    return {
      status: state.status,
      qrVisible: Boolean(image && image.getBoundingClientRect().width > 0 && image.getBoundingClientRect().height > 0),
      qrIsLocalData: /^data:image\//i.test(String(state.qrImageDataUrl || '')),
    };
  });
  assert.equal(ready.qrVisible, true, 'The official NetEase QR code is not visible');
  assert.equal(ready.qrIsLocalData, true, 'The QR image was not delivered as bounded local image data');
  process.stdout.write(`${JSON.stringify({ event: 'QR_READY', ...ready })}\n`);

  let reportedAuthorization = false;
  setInterval(async () => {
    if (reportedAuthorization || page.isClosed()) return;
    const state = await page.evaluate(() => window.NeteaseMusicProvider.getState());
    if (state.status !== 'authenticated') return;
    reportedAuthorization = true;
    process.stdout.write(`${JSON.stringify({
      event: 'AUTHORIZED',
      accountPresent: Boolean(state.account),
      commandNames: Array.from(state.officialContract?.commandNames || []),
      contractLineCount: Array.from(state.officialContract?.lines || []).length,
    })}\n`);
  }, 1_000);

  await new Promise((resolve) => context.once('close', resolve));
} catch (error) {
  process.stderr.write(`${JSON.stringify({ event: 'LIVE_QA_FAILED', message: String(error?.message || error) })}\n`);
  await context.close();
  process.exitCode = 1;
}
