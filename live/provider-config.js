'use strict';
(function publishMineRadioProviderConfig(global){
  var raw = {"netease":{"id":"netease","enabled":false,"networkEnabled":false,"gatewayConfigured":false,"gatewayUrl":"","gatewayOrigin":"","optionalOriginPattern":"","authMode":"qr"},"spotify":{"id":"spotify","enabled":false,"networkEnabled":false,"gatewayConfigured":false,"gatewayUrl":"","gatewayOrigin":"","optionalOriginPattern":"","authMode":"oauth"},"qq":{"id":"qq","enabled":false,"networkEnabled":false,"gatewayConfigured":false,"gatewayUrl":"","gatewayOrigin":"","optionalOriginPattern":"","authMode":"none"},"qishui":{"id":"qishui","enabled":false,"networkEnabled":false,"gatewayConfigured":false,"gatewayUrl":"","gatewayOrigin":"","optionalOriginPattern":"","authMode":"none"}};
  var providers = {};
  Object.keys(raw).forEach(function(id){ providers[id] = Object.freeze(raw[id]); });
  providers = Object.freeze(providers);
  global.MineRadioProviderConfig = Object.freeze({ version: "1.5.4", providers: providers, netease: providers.netease });
})(globalThis);
