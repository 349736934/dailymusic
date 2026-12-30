'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

function harness() {
  let reply;
  const timers = new Map();
  const window = {};
  const context = vm.createContext({ window, chrome: { runtime: { sendMessage: (_, callback) => { reply = callback; } } },
    setTimeout(callback, delay) { timers.set(1, { callback, delay }); return 1; }, clearTimeout: (id) => timers.delete(id),
  });
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../chrome-extension-src/providers/gateway-client.js'), 'utf8'), context);
  return { client: window.MineRadioGatewayClient, timers, reply: (response) => reply(response) };
}

test('an unresponsive extension worker cannot leave a provider request pending indefinitely', async () => {
  const h = harness();
  const pending = h.client.request('netease', 'search', { query: 'fixture' });
  assert.equal(h.timers.size, 1, 'the page must own a worker-response deadline');
  assert.equal(h.timers.get(1).delay, 15000);
  h.timers.get(1).callback();
  await assert.rejects(pending, { code: 'GATEWAY_OFFLINE' });
  h.reply({ ok: true, data: { items: [] } });
});

test('successful worker replies clear the deadline and interactive OAuth gets a separate allowance', async () => {
  const h = harness();
  const pending = h.client.beginOAuth('spotify');
  assert.ok(h.timers.get(1)?.delay >= 600000, 'interactive approval must not inherit a short network deadline');
  h.reply({ ok: true, data: { authenticated: true } });
  assert.equal((await pending).authenticated, true);
  assert.equal(h.timers.size, 0);
});
