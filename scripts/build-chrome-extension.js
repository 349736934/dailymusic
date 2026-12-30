'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const publicRoot = path.join(root, 'public');
const sourceRoot = path.join(root, 'chrome-extension-src');
const extensionRoot = path.join(root, 'chrome-extension');
const appRoot = path.join(extensionRoot, 'app');
const loaderPath = path.join(publicRoot, 'js', 'index-loader.js');
const captionSourceRoot = path.join(sourceRoot, 'captions');
const captionManifestPath = path.join(captionSourceRoot, 'model-manifest.json');
const visualControlContractPath = path.join(sourceRoot, 'visual-control-contract.json');
const captionWasmName = 'ort-wasm-simd-threaded.asyncify.wasm';
const captionWasmLoaderName = 'ort-wasm-simd-threaded.asyncify.mjs';
const captionWorkerPatchPath = path.join(sourceRoot, 'captions', 'caption-worker.packaged-only.patch');
const releaseConfigPath = path.join(sourceRoot, 'release-config.json');
const extensionVersion = JSON.parse(fs.readFileSync(path.join(sourceRoot, 'manifest.json'), 'utf8')).version;
const releaseSourceFiles = ['CHANGELOG.md', 'NOTICE.md', 'privacy.html', 'privacy.css', 'credits.js', 'credits.css'];
const requiredPresetIds = [
  'emily',
  'tunnel',
  'planet',
  'void',
  'vinyl',
  'galaxy',
  'requiem',
  'sound-terrain',
  'pulse-grid'
];

function resolveProviderOrigin(rawValue, development, label) {
  const rawUrl = String(rawValue || '').trim();
  if (!rawUrl) {
    return {
      development,
      enabled: false,
      gatewayConfigured: false,
      gatewayUrl: '',
      gatewayOrigin: '',
      optionalOriginPattern: '',
    };
  }
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`MineRadio ${label} gateway URL is invalid`);
  }
  if (url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
    throw new Error(`MineRadio ${label} gateway URL must be an origin with no credentials, path, query, or fragment`);
  }
  const loopback = url.protocol === 'http:' && url.hostname === '127.0.0.1' && /^\d{1,5}$/.test(url.port);
  if (!development && url.protocol !== 'https:') throw new Error('Production MineRadio gateway URLs must use HTTPS');
  if (development && url.protocol !== 'https:' && !loopback) throw new Error('Development gateway URL must use HTTPS or explicit 127.0.0.1 loopback');
  if ((url.protocol === 'https:' && !url.hostname) || (url.protocol === 'http:' && !loopback)) {
    throw new Error(`MineRadio ${label} gateway URL is not allowed`);
  }
  const gatewayOrigin = url.origin;
  return {
    development,
    enabled: true,
    gatewayConfigured: true,
    gatewayUrl: gatewayOrigin,
    gatewayOrigin,
    optionalOriginPattern: `${gatewayOrigin}/*`,
  };
}

function resolveGatewayBuildConfig(env = process.env) {
  for (const name of ['NETEASE_APP_ID', 'NETEASE_PRIVATE_KEY', 'SESSION_SECRET']) {
    if (String(env[name] || '').trim()) throw new Error(`${name} is a server credential and cannot enter the Chrome build`);
  }
  const development = env.MINERADIO_CHROME_DEVELOPMENT === '1';
  return resolveProviderOrigin(env.MINERADIO_NETEASE_GATEWAY_URL, development, 'NetEase');
}

function providerEntry(id, value, authMode) {
  return Object.freeze({
    id,
    enabled: value.enabled === true,
    networkEnabled: value.enabled === true,
    gatewayConfigured: value.gatewayConfigured === true,
    gatewayUrl: value.gatewayUrl || '',
    gatewayOrigin: value.gatewayOrigin || '',
    optionalOriginPattern: value.optionalOriginPattern || '',
    authMode: authMode || 'none',
  });
}

function disabledProviderEntry(id) {
  return providerEntry(id, {}, 'none');
}

function resolveProviderBuildConfig(env = process.env) {
  for (const name of [
    'NETEASE_APP_ID', 'NETEASE_PRIVATE_KEY', 'SESSION_SECRET',
    'SPOTIFY_CLIENT_SECRET', 'SPOTIFY_ACCESS_TOKEN', 'SPOTIFY_REFRESH_TOKEN',
    'QQ_COOKIE', 'QISHUI_COOKIE', 'QISHUI_APP_SECRET',
  ]) {
    if (String(env[name] || '').trim()) throw new Error(`${name} is a server credential or secret and cannot enter the Chrome build`);
  }
  if (String(env.MINERADIO_QQ_GATEWAY_URL || '').trim()) throw new Error('QQ network integration is not approved');
  if (String(env.MINERADIO_QISHUI_GATEWAY_URL || '').trim()) throw new Error('Qishui must remain zero-network until an approved official integration exists');
  const development = env.MINERADIO_CHROME_DEVELOPMENT === '1';
  const providers = Object.freeze({
    netease: providerEntry('netease', resolveProviderOrigin(env.MINERADIO_NETEASE_GATEWAY_URL, development, 'NetEase'), 'qr'),
    spotify: providerEntry('spotify', resolveProviderOrigin(env.MINERADIO_SPOTIFY_GATEWAY_URL, development, 'Spotify'), 'oauth'),
    qq: disabledProviderEntry('qq'),
    qishui: disabledProviderEntry('qishui'),
  });
  return Object.freeze({ development, providers });
}

function createManifestForProviders(sourceManifest, providerConfig) {
  const manifest = JSON.parse(JSON.stringify(sourceManifest));
  delete manifest.permissions;
  delete manifest.host_permissions;
  delete manifest.optional_host_permissions;
  const patterns = Array.from(new Set(Object.values(providerConfig && providerConfig.providers || {})
    .map((provider) => String(provider && provider.optionalOriginPattern || ''))
    .filter(Boolean))).sort();
  if (patterns.length) manifest.optional_host_permissions = patterns;
  return manifest;
}

function createManifestForGateway(sourceManifest, gatewayConfig) {
  if (gatewayConfig && gatewayConfig.providers) return createManifestForProviders(sourceManifest, gatewayConfig);
  const netease = providerEntry('netease', gatewayConfig || {}, 'qr');
  return createManifestForProviders(sourceManifest, { providers: { netease } });
}

function resolveGoogleBuildConfig(env = process.env) {
  for (const name of ['GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN', 'GOOGLE_ACCESS_TOKEN', 'GOOGLE_API_KEY', 'GOOGLE_PRIVATE_KEY']) {
    if (String(env[name] || '').trim()) throw new Error(`${name} is a secret and cannot enter the Chrome build`);
  }
  const clientId = String(env.MINERADIO_GOOGLE_OAUTH_CLIENT_ID || '').trim();
  if (!clientId) {
    return Object.freeze({
      enabled: false,
      clientConfigured: false,
      clientId: '',
      scope: 'https://www.googleapis.com/auth/drive.appdata',
      apiOrigin: 'https://www.googleapis.com',
      hostPattern: '',
    });
  }
  if (!/^[0-9A-Za-z][0-9A-Za-z-]{5,127}\.apps\.googleusercontent\.com$/.test(clientId)) {
    throw new Error('MINERADIO_GOOGLE_OAUTH_CLIENT_ID must be a Chrome Extension OAuth client ID');
  }
  return Object.freeze({
    enabled: true,
    clientConfigured: true,
    clientId,
    scope: 'https://www.googleapis.com/auth/drive.appdata',
    apiOrigin: 'https://www.googleapis.com',
    hostPattern: 'https://www.googleapis.com/*',
  });
}

function createManifestForBuild(sourceManifest, gatewayConfig, googleConfig) {
  const manifest = createManifestForGateway(sourceManifest, gatewayConfig);
  delete manifest.oauth2;
  delete manifest.permissions;
  delete manifest.host_permissions;
  const permissions = [];
  let oauth2 = null;
  const spotify = gatewayConfig && gatewayConfig.providers && gatewayConfig.providers.spotify;
  if (spotify && spotify.enabled === true && spotify.networkEnabled === true && spotify.gatewayConfigured === true) {
    permissions.push('identity');
  }
  if (googleConfig && googleConfig.enabled) {
    if (!permissions.includes('identity')) permissions.push('identity');
    oauth2 = {
      client_id: googleConfig.clientId,
      scopes: [googleConfig.scope],
    };
  }
  if (permissions.length) manifest.permissions = permissions;
  if (oauth2) manifest.oauth2 = oauth2;
  return manifest;
}

function createGoogleSyncConfigSource(googleConfig) {
  const config = {
    version: extensionVersion,
    enabled: googleConfig && googleConfig.enabled === true,
    clientConfigured: googleConfig && googleConfig.clientConfigured === true,
    scope: googleConfig && googleConfig.scope || 'https://www.googleapis.com/auth/drive.appdata',
    apiOrigin: googleConfig && googleConfig.apiOrigin || 'https://www.googleapis.com',
  };
  return `'use strict';\n(function publishMineRadioGoogleSyncConfig(global){\n  global.MineRadioGoogleSyncConfig = Object.freeze(${JSON.stringify(config)});\n})(globalThis);\n`;
}

function createProviderConfigSource(gatewayConfig) {
  const providerMap = gatewayConfig && gatewayConfig.providers ? gatewayConfig.providers : {
    netease: providerEntry('netease', gatewayConfig || {}, 'qr'),
    spotify: disabledProviderEntry('spotify'),
    qq: disabledProviderEntry('qq'),
    qishui: disabledProviderEntry('qishui'),
  };
  const publicConfig = {
    version: extensionVersion,
    providers: providerMap,
  };
  return `'use strict';\n(function publishMineRadioProviderConfig(global){\n  var raw = ${JSON.stringify(publicConfig.providers)};\n  var providers = {};\n  Object.keys(raw).forEach(function(id){ providers[id] = Object.freeze(raw[id]); });\n  providers = Object.freeze(providers);\n  global.MineRadioProviderConfig = Object.freeze({ version: ${JSON.stringify(publicConfig.version)}, providers: providers, netease: providers.netease });\n})(globalThis);\n`;
}

function transformDynamicHandlers(text) {
  return text.replace(/\bon(click|input|change|keydown|mousemove|mouseleave|error)=([\\]?")/g, 'data-mr-on$1=$2');
}

function transformChromeSplash(html) {
  const wordmarkPattern = /<div class="splash-wordmark" id="splash-wordmark" aria-label="Mineradio">[\s\S]*?<\/div>/;
  const wordmark = [
    '<div class="splash-wordmark" id="splash-wordmark" aria-label="Daily Music">',
    '          <span class="splash-word-mine">Daily</span>',
    '          <span class="splash-word-radio" aria-label="Music">Music</span>',
    '        </div>',
  ].join('\n');
  const branded = html.replace(wordmarkPattern, wordmark);
  if (branded === html) throw new Error('Could not locate the desktop splash wordmark for the Chrome build');
  const translated = branded.replace(
    '<div class="splash-enter" aria-hidden="true">点击进入</div>',
    '<div class="splash-enter" aria-hidden="true" data-i18n="splash.enter">Click to enter</div>',
  );
  if (translated === branded) throw new Error('Could not locate the desktop splash entry prompt for the Chrome build');
  return translated;
}

function extractStaticHandlers(html) {
  const bindings = [];
  let nextId = 0;
  const transformed = html.replace(/\s(onclick|oninput|onchange|onkeydown|onmousemove|onmouseleave|onerror)="([^"]*)"/g, (_match, attribute, code) => {
    const type = attribute.slice(2);
    const id = `mr-static-${nextId++}`;
    bindings.push({ id, type, code });
    return ` data-mr-static-${type}="${id}"`;
  });
  const script = ["'use strict';", '(function bindMineRadioStaticHandlers(){', '  function bind(){'];
  for (const binding of bindings) {
    script.push(`    (function(){ var element = document.querySelector('[data-mr-static-${binding.type}="${binding.id}"]'); if (!element) return; element.addEventListener('${binding.type}', function(event){ ${binding.code} }); })();`);
  }
  script.push('  }', "  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();", '})();', '');
  return { html: transformed, script: script.join('\n'), count: bindings.length };
}

function modulePaths() {
  const loader = fs.readFileSync(loaderPath, 'utf8');
  const match = /const modulePaths = \[([\s\S]*?)\];/.exec(loader);
  if (!match) throw new Error('Could not read MineRadio module order');
  return Array.from(match[1].matchAll(/'([^']+\.js)'/g), (item) => item[1]);
}

function walkFiles(rootPath) {
  const files = [];
  for (const entry of fs.readdirSync(rootPath, { withFileTypes: true })) {
    const fullPath = path.join(rootPath, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(fullPath));
    else if (entry.isFile()) files.push(fullPath);
  }
  return files;
}

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function readCaptionManifest(filePath = captionManifestPath) {
  const manifest = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!manifest || !/^[a-f0-9]{40}$/.test(manifest.revision || '')) {
    throw new Error('Caption model manifest must pin an immutable revision');
  }
  if (!Array.isArray(manifest.languages) || !manifest.languages.includes('en') || !manifest.languages.includes('zh')) {
    throw new Error('Caption model manifest must support English and Mandarin');
  }
  if (!Array.isArray(manifest.files) || !manifest.files.length) throw new Error('Caption model manifest has no files');
  return manifest;
}

function cspSafeOnnxWasmLoader(source) {
  const startMarker = 'function Pb(a,b,c){';
  const endMarker = 'function Rb(a,b){';
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  if (start < 0 || end < 0 || source.indexOf(startMarker, start + 1) >= 0) {
    throw new Error('Pinned ONNX Runtime loader no longer matches the CSP-safe transform');
  }
  const replacement = 'function Pb(a,b,c){var[d,...e]=Jg(a,b>>>0),f=d.Sc.bind(d),h=e.map(k=>k.Rc.bind(k));a--;var k=function(m,p,C,D){var ba=h.map((Ea,Fa)=>Ea(D+8*Fa)),ca;switch(c){case 0:ca=R(m>>>0)(...ba);break;case 1:ca=R(m>>>0)[Mg(p>>>0)](...ba);break;case 2:ca=new (R(m>>>0))(...ba);break;case 3:ca=ba.length?ba[ba.length-1]:void 0;break;default:throw new ag("Unknown method caller kind")}if(d.ee)return;return Kg(f,C,ca)};return Ig(Object.defineProperty(k,"name",{value:`methodCaller<(${e.map(m=>m.name)}) => ${d.name}>`}))}';
  const transformed = source.slice(0, start) + replacement + source.slice(end);
  if (/\bnew\s+Function\s*\(/.test(transformed)) throw new Error('ONNX Runtime loader remains CSP-unsafe after transformation');
  return transformed;
}

function copyCaptionAssets() {
  const manifest = readCaptionManifest();
  const targetRoot = path.join(extensionRoot, 'caption-assets');
  const targetModelRoot = path.join(targetRoot, 'model', ...manifest.modelId.split('/'));
  const targetWasmRoot = path.join(targetRoot, 'wasm');
  fs.rmSync(targetRoot, { recursive: true, force: true });
  fs.mkdirSync(targetModelRoot, { recursive: true });
  fs.mkdirSync(targetWasmRoot, { recursive: true });

  for (const item of manifest.files) {
    if (!item || path.isAbsolute(item.path) || item.path.includes('..')) throw new Error('Unsafe caption model path');
    const sourcePath = path.join(captionSourceRoot, 'model', item.path);
    if (!fs.existsSync(sourcePath)) throw new Error(`Missing caption model source: ${item.path}`);
    if (fs.statSync(sourcePath).size !== item.bytes || sha256(sourcePath) !== item.sha256) {
      throw new Error(`Caption model checksum mismatch: ${item.path}`);
    }
    const targetPath = path.join(targetModelRoot, item.path);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.copyFileSync(sourcePath, targetPath);
  }

  fs.copyFileSync(captionManifestPath, path.join(targetRoot, 'model-manifest.json'));
  fs.copyFileSync(path.join(captionSourceRoot, 'THIRD_PARTY_NOTICES.md'), path.join(targetRoot, 'THIRD_PARTY_NOTICES.md'));

  const onnxDist = path.join(root, 'node_modules', 'onnxruntime-web', 'dist');
  const wasmSource = path.join(onnxDist, captionWasmName);
  const loaderSource = path.join(onnxDist, captionWasmLoaderName);
  fs.copyFileSync(wasmSource, path.join(targetWasmRoot, captionWasmName));
  fs.writeFileSync(
    path.join(targetWasmRoot, captionWasmLoaderName),
    cspSafeOnnxWasmLoader(fs.readFileSync(loaderSource, 'utf8')),
  );
  return manifest;
}

// Applies a unified diff strictly: every context and removed line must match, or the build stops.
function applyStrictPatch(source, patchText, label) {
  const lines = source.split('\n');
  const output = [];
  let cursor = 0;
  let inHunk = false;
  for (const line of patchText.replace(/\n$/, '').split('\n')) {
    const header = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/.exec(line);
    if (header) {
      const start = Number(header[1]) - (header[2] === '0' ? 0 : 1);
      if (start < cursor) throw new Error(`Overlapping hunks in ${label}`);
      while (cursor < start) output.push(lines[cursor++]);
      inHunk = true;
      continue;
    }
    if (!inHunk) continue;
    const kind = line[0];
    const text = line.slice(1);
    if (kind === '+') { output.push(text); continue; }
    if (kind !== ' ' && kind !== '-') throw new Error(`Unexpected line in ${label}: ${line}`);
    if (lines[cursor] !== text) throw new Error(`${label} no longer matches the bundled dependency at line ${cursor + 1}`);
    if (kind === ' ') output.push(text);
    cursor += 1;
  }
  while (cursor < lines.length) output.push(lines[cursor++]);
  return output.join('\n');
}

// The Chrome Web Store build must run packaged code only, so the CDN and blob-URL loaders inside
// Transformers.js and ONNX Runtime Web are removed from the bundled caption worker.
function restrictCaptionWorkerToPackagedCode() {
  const workerPath = path.join(extensionRoot, 'caption-worker.js');
  const patched = applyStrictPatch(fs.readFileSync(workerPath, 'utf8'), fs.readFileSync(captionWorkerPatchPath, 'utf8'), 'caption-worker.packaged-only.patch');
  if (/cdn\.jsdelivr\.net|huggingface\.co\/"/.test(patched)) throw new Error('Caption worker still refers to a remote code or model host');
  fs.writeFileSync(workerPath, patched);
}

// Public values of the published build. Environment variables override them.
function releaseEnvironment(env = process.env) {
  const config = JSON.parse(fs.readFileSync(releaseConfigPath, 'utf8'));
  return Object.assign({ MINERADIO_GOOGLE_OAUTH_CLIENT_ID: config.googleOAuthClientId || '' }, env);
}

function presetIdsFromRuntime(source) {
  const match = /var presetMeta = \[([\s\S]*?)\];\s*var presetIcons/.exec(source);
  if (!match) throw new Error('Generated runtime is missing the visual preset registry');
  return Array.from(match[1].matchAll(/\bid:\s*'([^']+)'/g), (item) => item[1]);
}

function userFxShareKeysFromRuntime(source) {
  const match = /var USER_FX_SHARE_KEYS = \[([\s\S]*?)\];/.exec(source);
  if (!match) throw new Error('Generated runtime is missing the User FX share-key registry');
  return Array.from(match[1].matchAll(/'([^']+)'/g), (item) => item[1]);
}

function readVisualControlContract(filePath = visualControlContractPath) {
  const contract = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!contract || contract.schemaVersion !== 1 || contract.presetCount !== requiredPresetIds.length) {
    throw new Error('Visual control contract has an unsupported schema or preset count');
  }
  if (!contract.browserCompatibleControls || !Array.isArray(contract.desktopOnlyControls) || !Array.isArray(contract.requiredCustomizationKeys)) {
    throw new Error('Visual control contract is incomplete');
  }
  return contract;
}

function readI18nDictionary(filePath, locale) {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(filePath, 'utf8'), sandbox, { filename: filePath });
  const dictionary = sandbox.window.MineRadioMessages && sandbox.window.MineRadioMessages[locale];
  if (!dictionary || typeof dictionary !== 'object') throw new Error(`Missing ${locale} i18n dictionary`);
  return dictionary;
}

function validateManifestMessages(manifest, english, chinese) {
  if (manifest.default_locale !== 'en') throw new Error('Generated extension default_locale must be en');
  const englishKeys = Object.keys(english).sort();
  const chineseKeys = Object.keys(chinese).sort();
  if (englishKeys.length !== chineseKeys.length || englishKeys.some((key, index) => key !== chineseKeys[index])) {
    throw new Error('Generated manifest locale keysets do not match');
  }
  const manifestText = JSON.stringify(manifest);
  const messageKeys = Array.from(manifestText.matchAll(/__MSG_([A-Za-z0-9_]+)__/g), (match) => match[1]);
  for (const key of messageKeys) {
    if (!english[key] || !chinese[key] || !english[key].message || !chinese[key].message) {
      throw new Error(`Generated manifest locale is missing message: ${key}`);
    }
  }
}

function requireVisualAsset(targetRoot, relativePath) {
  const assetPath = path.join(targetRoot, relativePath);
  if (!fs.existsSync(assetPath) || !fs.statSync(assetPath).isFile()) {
    throw new Error(`Missing required visual asset: ${relativePath}`);
  }
  return assetPath;
}

function validateLocalHtmlAssetReferences(targetRoot, htmlPath, html) {
  const htmlRelativePath = path.relative(targetRoot, htmlPath).split(path.sep).join('/');
  const attributePattern = /\b(?:src|href)\s*=\s*["']([^"']+)["']/gi;
  for (const match of html.matchAll(attributePattern)) {
    const reference = match[1].trim();
    if (!reference || reference.startsWith('#') || reference.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(reference)) continue;
    const cleanReference = reference.split(/[?#]/, 1)[0];
    if (!cleanReference) continue;
    const assetPath = cleanReference.startsWith('/')
      ? path.join(targetRoot, cleanReference.slice(1))
      : path.resolve(path.dirname(htmlPath), cleanReference);
    const relativePath = path.relative(targetRoot, assetPath);
    if (relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath)) {
      throw new Error(`Local asset reference escapes the generated extension: ${htmlRelativePath}: ${reference}`);
    }
    if (!fs.existsSync(assetPath) || !fs.statSync(assetPath).isFile()) {
      throw new Error(`Missing local asset referenced by ${htmlRelativePath}: ${reference}`);
    }
  }
}

function validateAccountPresentation(source) {
  const text = String(source || '');
  const logo = (text.match(/mineradio-account-logo',\s*'([^']+)'/) || [])[1] || '';
  const wordmark = (text.match(/mineradio-account-wordmark',\s*'([^']+)'/) || [])[1] || '';
  const orderBlock = (text.match(/PRIMARY_PRESENTATION_ORDER\s*=\s*Object\.freeze\(\[([^\]]+)\]\)/) || [])[1] || '';
  const primaryProviderIds = Array.from(orderBlock.matchAll(/'([a-z0-9-]+)'/g), (match) => match[1]);
  if (logo !== 'DM') throw new Error('Generated Daily Music Account logo must be DM');
  if (wordmark !== 'DAILY MUSIC') throw new Error('Generated Daily Music Account wordmark is invalid');
  if (!/login-node-orb',\s*'DM'/.test(text) || !/hubCopy\.appendChild\(make\('b',\s*'',\s*'DM'\)\)/.test(text)) {
    throw new Error('Generated Daily Music Account hub must be DM');
  }
  if (primaryProviderIds.join(',') !== 'netease,qishui,qq,kugou') {
    throw new Error('Generated Daily Music Account provider order is invalid');
  }
  if (!/make\('div',\s*'login-node-graph'\)/.test(text)
    || !/login-node-providers/.test(text)
    || !/login-node-hub/.test(text)
    || !/login-auth-drawer/.test(text)
    || !/data-login-provider-output/.test(text)
    || !/data-login-mr-target/.test(text)
    || !/mineradio-account-authorization/.test(text)) {
    throw new Error('Generated Daily Music Account node graph is incomplete');
  }
  return Object.freeze({ logo, wordmark, primaryProviderIds: Object.freeze(primaryProviderIds) });
}

function validateGeneratedExtension(targetRoot = extensionRoot) {
  const requiredAssets = [
    'app/sound-terrain-preset.js',
    'app/pulse-grid-preset.js',
    'app/assets/requiem-skull-points.bin',
    'app/js/motion.js',
    'app/index.html',
    'original-runtime.js',
    'manifest.json',
    'background.js',
    'provider-config.js',
    'google-sync-config.js',
    'provider-integration.js',
    'provider-ui.js',
    'extension-local.js',
    'local-only-adapter.js',
    'extension-local.css',
    'visual-control-contract.json',
    'i18n/en-US.js',
    'i18n/zh-CN.js',
    'i18n/i18n.js',
    'i18n/language-control.js',
    'providers/models.js',
    'providers/music-provider.js',
    'providers/provider-auth-state.js',
    'providers/local-music-provider.js',
    'providers/provider-search.js',
    'providers/main-provider-search.js',
    'providers/provider-library.js',
    'providers/provider-catalog.js',
    'providers/provider-sidebar.js',
    'providers/gateway-client.js',
    'providers/background-provider-routes.js',
    'providers/netease-music-provider.js',
    'providers/spotify-music-provider.js',
    'providers/qq-music-provider.js',
    'providers/kugou-music-provider.js',
    'providers/qishui-music-provider.js',
    '_locales/en/messages.json',
    '_locales/zh_CN/messages.json',
    'caption-worker.js',
    'local-caption-core.js',
    'local-caption-engine.js',
    'local-library-core.js',
    'local-import-core.js',
    'google-sync/drive-client.js',
    'google-sync/background-controller.js',
    'google-sync/sync-schema.js',
    'google-sync/sync-merge.js',
    'google-sync/sync-coordinator.js',
    'google-sync/runtime.js',
    'google-sync-ui.js',
    'lyrics/lyrics-match.js',
    'lyrics/lyrics-aligner.js',
    'lyrics/lyrics-provider.js',
    'lyrics/lyrics-resolver.js',
    'lyrics/runtime.js',
    'caption-assets/model-manifest.json',
    'caption-assets/THIRD_PARTY_NOTICES.md',
    'CHANGELOG.md',
    'credits.js',
    'credits.css',
    'apple/chrome-shell.js',
    'apple/apple-music.js',
    'apple/apple-music-browse.js',
    'apple/apple-music.css',
    'dailymusic/start-guard.js',
    'dailymusic/intro.js',
    'visuals/winter-tree.js',
    'visuals/winter-tree.css',
    'app/music-tempo-worker.js',
    'google-sync/drive-media-client.js',
    'lyrics/lrclib-client.js',
    'lyrics/simplified.js',
    'lyrics/text-decode.js',
    'privacy.html',
    'privacy.css',
    'NOTICE.md',
    'LICENSE',
    'THIRD_PARTY_LICENSES.md',
    'third-party-licenses/three.js.txt',
    'third-party-licenses/whisper.txt',
    'icons/icon-16.png',
    'icons/icon-32.png',
    'icons/icon-48.png',
    'icons/icon-128.png',
    `caption-assets/wasm/${captionWasmName}`,
    `caption-assets/wasm/${captionWasmLoaderName}`
  ];
  const assetPaths = {};
  for (const relativePath of requiredAssets) {
    assetPaths[relativePath] = requireVisualAsset(targetRoot, relativePath);
  }

  const skullBytes = fs.statSync(assetPaths['app/assets/requiem-skull-points.bin']).size;
  if (skullBytes !== 1060280) {
    throw new Error(`Invalid Requiem skull point-cloud asset size: ${skullBytes}`);
  }

  const runtime = fs.readFileSync(assetPaths['original-runtime.js'], 'utf8');
  validateAccountPresentation(fs.readFileSync(assetPaths['provider-ui.js'], 'utf8'));
  const generatedProviderSource = [
    fs.readFileSync(assetPaths['providers/models.js'], 'utf8'),
    fs.readFileSync(assetPaths['providers/music-provider.js'], 'utf8'),
    fs.readFileSync(assetPaths['providers/provider-auth-state.js'], 'utf8'),
    fs.readFileSync(assetPaths['providers/local-music-provider.js'], 'utf8'),
    fs.readFileSync(assetPaths['providers/provider-search.js'], 'utf8'),
    fs.readFileSync(assetPaths['providers/main-provider-search.js'], 'utf8'),
    fs.readFileSync(assetPaths['providers/provider-library.js'], 'utf8'),
    fs.readFileSync(assetPaths['providers/provider-catalog.js'], 'utf8'),
    fs.readFileSync(assetPaths['providers/provider-sidebar.js'], 'utf8'),
    fs.readFileSync(assetPaths['providers/gateway-client.js'], 'utf8'),
    fs.readFileSync(assetPaths['providers/netease-music-provider.js'], 'utf8'),
    fs.readFileSync(assetPaths['providers/spotify-music-provider.js'], 'utf8'),
    fs.readFileSync(assetPaths['providers/qq-music-provider.js'], 'utf8'),
    fs.readFileSync(assetPaths['providers/kugou-music-provider.js'], 'utf8'),
    fs.readFileSync(assetPaths['providers/qishui-music-provider.js'], 'utf8')
  ].join('\n');
  if (/NeteaseCloudMusicApi|music\.163\.com|api\.spotify\.com|sdk\.scdn\.co|qishui\.com|\bfetch\s*\(/i.test(generatedProviderSource)) {
    throw new Error('Generated providers contain a direct, unofficial, or unapproved network path');
  }
  for (const method of ['initialize', 'search', 'getLibrary', 'getPlaylists', 'getTrack', 'play', 'getArtwork']) {
    if (!new RegExp('\\b' + method.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(generatedProviderSource)) {
      throw new Error(`Generated provider boundary is missing ${method}()`);
    }
  }
  const backgroundSource = fs.readFileSync(assetPaths['background.js'], 'utf8');
  const routeSource = fs.readFileSync(assetPaths['providers/background-provider-routes.js'], 'utf8');
  if (!/['"]providers\/background-provider-routes\.js['"]/.test(backgroundSource)
      || !/MineRadioProviderRoutes/.test(routeSource)
      || !/describeNetease/.test(routeSource)) {
    throw new Error('Generated provider worker is missing fixed route descriptors');
  }
  if (/\bfetch\s*\(|XMLHttpRequest|WebSocket/.test(routeSource)) {
    throw new Error('Generated route descriptors must remain transport-free');
  }
  if (!/function activeMusicProviderId\(/.test(runtime) || !/function hasPlayableMusicSource\(/.test(runtime)) {
    throw new Error('Generated provider boundary is missing shared readiness helpers');
  }
  const generatedLocalPlatform = fs.readFileSync(assetPaths['extension-local.js'], 'utf8');
  const generatedLocalAdapter = fs.readFileSync(assetPaths['local-only-adapter.js'], 'utf8');
  if (!/getTrack:\s*getTrack/.test(generatedLocalPlatform) || /hasAnyPlatformLogin\s*=\s*function\s*\(\)\s*\{\s*return true/.test(generatedLocalAdapter)) {
    throw new Error('Generated provider boundary has an incomplete local track API or fake login state');
  }
  const visualContract = readVisualControlContract(assetPaths['visual-control-contract.json']);
  const presetIds = presetIdsFromRuntime(runtime);
  if (presetIds.length !== requiredPresetIds.length || presetIds.some((id, index) => id !== requiredPresetIds[index])) {
    throw new Error(`Generated runtime visual preset registry mismatch: ${presetIds.join(', ')}`);
  }
  if (!/global\.DailyMusicSoundTerrain\s*=/.test(runtime)) {
    throw new Error('Generated runtime is missing Sound Terrain registration');
  }
  if (!/global\.DailyMusicPulseGrid\s*=/.test(runtime)) {
    throw new Error('Generated runtime is missing Pulse Grid registration');
  }
  if (!/window\.MineRadioUserFxQA\s*=\s*Object\.freeze/.test(runtime)) {
    throw new Error('Generated runtime is missing the read-only User FX QA report');
  }
  const userFxShareKeys = userFxShareKeysFromRuntime(runtime);
  const uniqueUserFxShareKeys = new Set(userFxShareKeys);
  if (userFxShareKeys.length !== visualContract.expectedShareKeyCount || uniqueUserFxShareKeys.size !== userFxShareKeys.length) {
    throw new Error(`Generated User FX share-key registry mismatch: ${userFxShareKeys.length} keys, ${uniqueUserFxShareKeys.size} unique`);
  }
  for (const key of visualContract.requiredCustomizationKeys) {
    if (!uniqueUserFxShareKeys.has(key)) throw new Error(`Generated User FX archive is missing customization key: ${key}`);
  }

  const topographySource = fs.readFileSync(assetPaths['app/sound-terrain-preset.js'], 'utf8');
  const workshopSource = fs.readFileSync(assetPaths['app/pulse-grid-preset.js'], 'utf8');
  if (!/global\.DailyMusicSoundTerrain\s*=/.test(topographySource)) {
    throw new Error('Packaged Sound Terrain source does not register its subsystem');
  }
  if (!/global\.DailyMusicPulseGrid\s*=/.test(workshopSource)) {
    throw new Error('Packaged Pulse Grid source does not register its subsystem');
  }

  const manifest = JSON.parse(fs.readFileSync(assetPaths['manifest.json'], 'utf8'));
  if (manifest.manifest_version !== 3) throw new Error('Generated extension must use Manifest V3');
  if (manifest.version !== extensionVersion) throw new Error(`Generated Daily Music extension must be version ${extensionVersion}`);
  const providerConfigSandbox = {};
  vm.runInNewContext(fs.readFileSync(assetPaths['provider-config.js'], 'utf8'), providerConfigSandbox, { filename: assetPaths['provider-config.js'] });
  const providerConfig = providerConfigSandbox.MineRadioProviderConfig;
  if (!providerConfig || providerConfig.version !== extensionVersion || !providerConfig.providers || !providerConfig.netease
      || providerConfig.netease !== providerConfig.providers.netease) throw new Error('Generated provider config is invalid');
  for (const id of ['netease', 'spotify', 'qq', 'qishui']) {
    const provider = providerConfig.providers[id];
    if (!provider || provider.id !== id) throw new Error(`Generated provider config is missing ${id}`);
    if ((id === 'qq' || id === 'qishui') && (provider.networkEnabled || provider.gatewayConfigured || provider.gatewayUrl || provider.optionalOriginPattern)) {
      throw new Error(`Generated ${id} provider must remain zero-network`);
    }
  }
  const googleConfigSandbox = {};
  vm.runInNewContext(fs.readFileSync(assetPaths['google-sync-config.js'], 'utf8'), googleConfigSandbox, { filename: assetPaths['google-sync-config.js'] });
  const googleConfig = googleConfigSandbox.MineRadioGoogleSyncConfig;
  if (!googleConfig || googleConfig.version !== extensionVersion) throw new Error('Generated Google Sync config is invalid');
  if (googleConfig.enabled) {
    if (JSON.stringify(manifest.permissions || []) !== JSON.stringify(['identity'])) {
      throw new Error('Configured Google Sync build must use only the identity permission');
    }
    if (manifest.host_permissions) throw new Error('Google Sync build must not request host permissions');
    if (!manifest.oauth2 || !/\.apps\.googleusercontent\.com$/.test(String(manifest.oauth2.client_id || ''))
        || JSON.stringify(manifest.oauth2.scopes || []) !== JSON.stringify(['https://www.googleapis.com/auth/drive.appdata'])) {
      throw new Error('Configured Google Sync build must use an extension client and drive.appdata only');
    }
  } else {
    var spotifyConfigured = providerConfig.providers.spotify && providerConfig.providers.spotify.gatewayConfigured === true;
    if (JSON.stringify(manifest.permissions || []) !== JSON.stringify(spotifyConfigured ? ['identity'] : [])) {
      throw new Error('Identity permission must be present only for configured Spotify or Google Sync');
    }
    if (manifest.host_permissions || manifest.oauth2) {
      throw new Error('Unconfigured Google Sync build cannot request Google OAuth or host access');
    }
  }
  const optionalHosts = Array.isArray(manifest.optional_host_permissions) ? manifest.optional_host_permissions : [];
  const expectedOptionalHosts = Array.from(new Set(Object.values(providerConfig.providers)
    .map((provider) => String(provider.optionalOriginPattern || '')).filter(Boolean))).sort();
  if (JSON.stringify(optionalHosts) !== JSON.stringify(expectedOptionalHosts)) {
    throw new Error('Generated optional gateway permission does not match provider config');
  }
  if (!manifest.content_security_policy || manifest.content_security_policy.extension_pages !== "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; frame-src 'self' https://349736934.github.io") {
    throw new Error('Generated extension CSP must allow only self-hosted scripts, local WebAssembly, objects, and the Apple Music player frame');
  }
  const englishManifestMessages = JSON.parse(fs.readFileSync(assetPaths['_locales/en/messages.json'], 'utf8'));
  const chineseManifestMessages = JSON.parse(fs.readFileSync(assetPaths['_locales/zh_CN/messages.json'], 'utf8'));
  validateManifestMessages(manifest, englishManifestMessages, chineseManifestMessages);
  const englishMessages = readI18nDictionary(assetPaths['i18n/en-US.js'], 'en-US');
  const chineseMessages = readI18nDictionary(assetPaths['i18n/zh-CN.js'], 'zh-CN');
  const englishMessageKeys = Object.keys(englishMessages).sort();
  const chineseMessageKeys = Object.keys(chineseMessages).sort();
  if (englishMessageKeys.length !== chineseMessageKeys.length || englishMessageKeys.some((key, index) => key !== chineseMessageKeys[index])) {
    throw new Error('Generated in-app i18n dictionary keysets do not match');
  }
  const i18nRuntime = fs.readFileSync(assetPaths['i18n/i18n.js'], 'utf8');
  if (/MutationObserver|location\.reload|history\.go|document\.location/.test(i18nRuntime)) {
    throw new Error('Generated i18n runtime contains a reload or observer-based translation path');
  }

  const captionManifest = readCaptionManifest(assetPaths['caption-assets/model-manifest.json']);
  const captionModelRoot = path.join(targetRoot, 'caption-assets', 'model', ...captionManifest.modelId.split('/'));
  for (const item of captionManifest.files) {
    const modelPath = requireVisualAsset(captionModelRoot, item.path);
    if (fs.statSync(modelPath).size !== item.bytes || sha256(modelPath) !== item.sha256) {
      throw new Error(`Generated caption model checksum mismatch: ${item.path}`);
    }
  }
  const wasmLoader = fs.readFileSync(assetPaths[`caption-assets/wasm/${captionWasmLoaderName}`], 'utf8');
  if (/\beval\s*\(/.test(wasmLoader) || /\bnew\s+Function\s*\(/.test(wasmLoader)) {
    throw new Error('Generated ONNX Runtime loader is not Manifest V3 CSP safe');
  }
  const captionWorker = fs.readFileSync(assetPaths['caption-worker.js'], 'utf8');
  if (!/allowRemoteModels\s*=\s*false/.test(captionWorker) || !/allowLocalModels\s*=\s*true/.test(captionWorker)) {
    throw new Error('Generated caption worker does not enforce local-only model loading');
  }
  if (!/runWithBackendFallback/.test(captionWorker) || !/backend-fallback/.test(captionWorker)) {
    throw new Error('Generated caption worker is missing WebGPU-to-WASM runtime recovery');
  }

  const disclosureText = [fs.readFileSync(assetPaths['privacy.html'], 'utf8')];
  for (const document of disclosureText) {
    if (!/captions run on your computer/i.test(document) || !/drive\.appdata|private folder|app data/i.test(document)) {
      throw new Error('Generated privacy policy is missing the captions or Google backup disclosure');
    }
  }

  const appHtml = fs.readFileSync(assetPaths['app/index.html'], 'utf8');
  if (!/id="splash-wordmark" aria-label="Daily Music"/.test(appHtml)
      || !/data-i18n="splash\.enter">Click to enter<\/div>/.test(appHtml)) {
    throw new Error('Generated Chrome splash is missing Daily Music branding or its translated entry prompt');
  }
  if (/sonic-(?:topography|workshop)-preset\.js/.test(appHtml)) {
    throw new Error('Standalone visual source assets must not execute a second time from app/index.html');
  }
  const platformScriptOrder = [
    '../i18n/en-US.js',
    '../i18n/zh-CN.js',
    '../i18n/i18n.js',
    '../i18n/language-control.js',
    '../provider-config.js',
    '../google-sync-config.js',
    '../google-sync/sync-schema.js',
    '../google-sync/sync-merge.js',
    '../google-sync/sync-coordinator.js',
    '../google-sync/drive-media-client.js',
    '../google-sync/runtime.js',
    '../providers/models.js',
    '../providers/music-provider.js',
    '../providers/provider-auth-state.js',
    '../providers/provider-search.js',
    '../providers/main-provider-search.js',
    '../providers/provider-library.js',
    '../providers/provider-catalog.js',
    '../providers/provider-sidebar.js',
    '../providers/gateway-client.js',
    '../extension-local.js',
    '../providers/local-music-provider.js',
    '../providers/netease-music-provider.js',
    '../providers/spotify-music-provider.js',
    '../providers/qq-music-provider.js',
    '../providers/kugou-music-provider.js',
    '../providers/qishui-music-provider.js',
    '../lyrics/lyrics-match.js',
    '../lyrics/simplified.js',
    '../lyrics/text-decode.js',
    '../lyrics/lrclib-client.js',
    '../lyrics/lyrics-aligner.js',
    '../lyrics/lyrics-provider.js',
    '../lyrics/lyrics-resolver.js',
    '../lyrics/runtime.js',
    '../original-runtime.js',
    '../provider-integration.js',
    '../provider-ui.js'
    ,'../google-sync-ui.js'
  ].map((scriptPath) => appHtml.indexOf(`src="${scriptPath}"`));
  if (platformScriptOrder.some((index) => index < 0) || platformScriptOrder.some((index, position) => position > 0 && index <= platformScriptOrder[position - 1])) {
    throw new Error('Generated Chrome HTML has an invalid i18n/provider/runtime script order');
  }
  const requiredControlIds = Object.values(visualContract.browserCompatibleControls).flat();
  for (const controlId of requiredControlIds) {
    const idPattern = new RegExp(`\\bid=["']${controlId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`);
    if (!idPattern.test(appHtml)) throw new Error(`Generated Chrome UI is missing visual customization control: ${controlId}`);
  }
  for (const marker of visualContract.desktopOnlyControls) {
    const markerPattern = new RegExp(`data-desktop-only-control=["']${marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`);
    if (!markerPattern.test(appHtml + '\n' + runtime)) throw new Error(`Generated Chrome UI is missing native-only marker: ${marker}`);
  }
  const localCss = fs.readFileSync(assetPaths['extension-local.css'], 'utf8');
  if (!/html\[data-mineradio-edition="local"\]\s+\[data-desktop-only-control\]/.test(localCss)) {
    throw new Error('Generated Chrome CSS does not hide native-only controls by edition marker');
  }

  for (const filePath of walkFiles(targetRoot)) {
    const relativePath = path.relative(targetRoot, filePath).split(path.sep).join('/');
    if (/\.map$/i.test(relativePath)) throw new Error(`Source map found in generated extension: ${relativePath}`);
    if (filePath.endsWith('.js') || filePath.endsWith('.mjs')) {
      const source = fs.readFileSync(filePath, 'utf8');
      if (/\beval\s*\(/.test(source)) throw new Error(`CSP-unsafe eval found in ${relativePath}`);
      if (/\bnew\s+Function\s*\(/.test(source)) throw new Error(`CSP-unsafe dynamic Function found in ${relativePath}`);
      if (/sourceMappingURL\s*=/.test(source)) throw new Error(`Source map reference found in generated extension: ${relativePath}`);
    }
    if (filePath.endsWith('.html')) {
      const html = fs.readFileSync(filePath, 'utf8');
      validateLocalHtmlAssetReferences(targetRoot, filePath, html);
      if (/\son[a-z]+\s*=\s*["']/i.test(html)) throw new Error(`CSP-unsafe inline handler found in ${relativePath}`);
      if (/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/i.test(html)) throw new Error(`CSP-unsafe inline script found in ${relativePath}`);
    }
    if (/\.(?:js|mjs|json|html|css|md)$/i.test(relativePath)) {
      const text = fs.readFileSync(filePath, 'utf8');
      if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text)) throw new Error(`Private key material found in generated extension: ${relativePath}`);
      if (/Bearer\s+[A-Za-z0-9._~+\/-]{16,}/i.test(text)) throw new Error(`Bearer credential found in generated extension: ${relativePath}`);
    }
  }

  return {
    ok: true,
    version: manifest.version,
    presetIds: presetIds,
    customizationControlCount: requiredControlIds.length,
    localeCount: 2,
    providerIds: ['local', 'netease', 'spotify', 'qq', 'kugou', 'qishui'],
    captionModelVersion: captionManifest.modelVersion,
    permissions: Array.isArray(manifest.permissions) ? manifest.permissions.length : 0,
    hostPermissions: Array.isArray(manifest.host_permissions) ? manifest.host_permissions.length : 0,
    checkedFiles: requiredAssets.slice(),
    skullBytes: skullBytes,
    checkedFileCount: requiredAssets.length,
    captionAssetCount: captionManifest.files.length,
    visualControlCount: requiredControlIds.length,
    userFxShareKeyCount: userFxShareKeys.length,
    i18nMessageCount: englishMessageKeys.length,
    captionWasmSha256: sha256(assetPaths[`caption-assets/wasm/${captionWasmName}`])
  };
}

function build(options = {}) {
  const providerConfig = resolveProviderBuildConfig(options.env || process.env);
  const googleConfig = resolveGoogleBuildConfig(options.env || process.env);
  let sourceManifest = JSON.parse(fs.readFileSync(path.join(sourceRoot, 'manifest.json'), 'utf8'));
  // Local testing only: gives an unpacked copy the published extension ID. The Web Store package has no key.
  if ((options.env || process.env).DAILY_MUSIC_PIN_EXTENSION_ID === '1') {
    sourceManifest = Object.assign({}, sourceManifest, { key: JSON.parse(fs.readFileSync(releaseConfigPath, 'utf8')).extensionPublicKey });
  }
  fs.rmSync(extensionRoot, { recursive: true, force: true });
  fs.mkdirSync(extensionRoot, { recursive: true });
  fs.writeFileSync(path.join(extensionRoot, 'manifest.json'), JSON.stringify(createManifestForBuild(sourceManifest, providerConfig, googleConfig), null, 2) + '\n');
  fs.writeFileSync(path.join(extensionRoot, 'provider-config.js'), createProviderConfigSource(providerConfig));
  fs.writeFileSync(path.join(extensionRoot, 'google-sync-config.js'), createGoogleSyncConfigSource(googleConfig));
  fs.copyFileSync(path.join(sourceRoot, 'background.js'), path.join(extensionRoot, 'background.js'));
  fs.copyFileSync(visualControlContractPath, path.join(extensionRoot, 'visual-control-contract.json'));
  for (const directory of ['i18n', '_locales', 'providers', 'google-sync', 'lyrics', 'icons', 'apple', 'dailymusic', 'visuals']) {
    const target = path.join(extensionRoot, directory);
    fs.rmSync(target, { recursive: true, force: true });
    fs.cpSync(path.join(sourceRoot, directory), target, { recursive: true });
  }
  for (const file of releaseSourceFiles) {
    fs.copyFileSync(path.join(sourceRoot, file), path.join(extensionRoot, file));
  }
  fs.copyFileSync(path.join(root, 'LICENSE'), path.join(extensionRoot, 'LICENSE'));
  fs.copyFileSync(path.join(root, 'THIRD_PARTY_LICENSES.md'), path.join(extensionRoot, 'THIRD_PARTY_LICENSES.md'));
  fs.cpSync(path.join(root, 'third-party-licenses'), path.join(extensionRoot, 'third-party-licenses'), { recursive: true });
  fs.rmSync(appRoot, { recursive: true, force: true });
  fs.cpSync(publicRoot, appRoot, { recursive: true });

  const paths = modulePaths();
  const localAdapter = fs.readFileSync(path.join(sourceRoot, 'local-only-adapter.js'), 'utf8');
  const runtimeParts = [];
  for (const modulePath of paths) {
    if (modulePath === 'js/modules/10-shell/05-startup-bindings.js') {
      runtimeParts.push('\n/* MineRadio browser platform adapter */\n' + localAdapter + '\n');
    }
    runtimeParts.push('\n/* ' + modulePath + ' */\n' + transformDynamicHandlers(fs.readFileSync(path.join(publicRoot, modulePath), 'utf8')) + '\n');
  }
  fs.writeFileSync(path.join(extensionRoot, 'original-runtime.js'), runtimeParts.join(''));
  const scripts = [
    '  <script src="../original-runtime.js"></script>',
    '  <script src="../provider-integration.js"></script>',
    '  <script src="../provider-ui.js"></script>',
    '  <script src="../inline-handlers.js"></script>',
    '  <script src="../google-sync-ui.js"></script>',
    '  <link rel="stylesheet" href="../apple/apple-music.css">',
    '  <script src="../apple/apple-music.js"></script>',
    '  <script src="../apple/apple-music-browse.js"></script>',
    '  <link rel="stylesheet" href="../credits.css">',
    '  <script src="../credits.js"></script>',
    '  <script src="../dailymusic/intro.js"></script>',
    '  <script src="../dailymusic/visuals-unavailable.js"></script>',
    '  <script src="../dailymusic/lyrics-offer.js"></script>',
    '  <script src="../dailymusic/auto-fullscreen.js"></script>',
    '  <link rel="stylesheet" href="../dailymusic/easter-peace.css">',
    '  <script src="../dailymusic/easter-peace.js"></script>',
    '  <script src="../dailymusic/english-everywhere.js"></script>',
    '  <script src="../dailymusic/chinese-labels.js"></script>',
    '  <link rel="stylesheet" href="../visuals/winter-tree.css">',
    '  <script src="../visuals/winter-tree.js"></script>'
  ];

  let html = transformChromeSplash(fs.readFileSync(path.join(publicRoot, 'index.html'), 'utf8'));
  html = html.replace(/\s*<link\s+href="https:\/\/fonts\.googleapis\.com[\s\S]*?rel="stylesheet">/i, '');
  // Lyrics files can be picked together with songs, or on their own.
  html = html.replace(/(<input type="file" id="(?:file|folder)-input"\s+accept=")/g, '$1.lrc,');
  html = html.replace('<input type="file" id="file-input"', '<input type="file" id="file-input" multiple');
  html = html.replace('<script src="vendor/three.r128.min.js"></script>', '<script src="../dailymusic/start-guard.js"></script>\n  <script src="../apple/chrome-shell.js"></script>\n  <script src="vendor/three.r128.min.js"></script>');
  html = html.replace('<script src="js/preload-mode.js"></script>', '<script src="../metadata.bundle.js"></script>\n  <script src="../local-caption-core.js"></script>\n  <script src="../local-caption-engine.js"></script>\n  <script src="../local-library-core.js"></script>\n  <script src="../local-import-core.js"></script>\n  <script src="../i18n/en-US.js"></script>\n  <script src="../i18n/zh-CN.js"></script>\n  <script src="../i18n/i18n.js"></script>\n  <script src="../i18n/language-control.js"></script>\n  <script src="../provider-config.js"></script>\n  <script src="../google-sync-config.js"></script>\n  <script src="../google-sync/sync-schema.js"></script>\n  <script src="../google-sync/sync-merge.js"></script>\n  <script src="../google-sync/sync-coordinator.js"></script>\n  <script src="../google-sync/drive-media-client.js"></script>\n  <script src="../google-sync/runtime.js"></script>\n  <script src="../providers/models.js"></script>\n  <script src="../providers/music-provider.js"></script>\n  <script src="../providers/provider-auth-state.js"></script>\n  <script src="../providers/provider-search.js"></script>\n  <script src="../providers/main-provider-search.js"></script>\n  <script src="../providers/provider-library.js"></script>\n  <script src="../providers/gateway-client.js"></script>\n  <script src="../extension-local.js"></script>\n  <script src="../providers/local-music-provider.js"></script>\n  <script src="../providers/netease-music-provider.js"></script>\n  <script src="../providers/spotify-music-provider.js"></script>\n  <script src="../providers/qq-music-provider.js"></script>\n  <script src="../providers/kugou-music-provider.js"></script>\n  <script src="../providers/qishui-music-provider.js"></script>\n  <script src="../lyrics/lyrics-match.js"></script>\n  <script src="../lyrics/simplified.js"></script>\n  <script src="../lyrics/text-decode.js"></script>\n  <script src="../lyrics/lrclib-client.js"></script>\n  <script src="../lyrics/lyrics-aligner.js"></script>\n  <script src="../lyrics/lyrics-provider.js"></script>\n  <script src="../lyrics/lyrics-resolver.js"></script>\n  <script src="../lyrics/runtime.js"></script>\n  <script src="js/preload-mode.js"></script>\n  <link rel="stylesheet" href="../extension-local.css">');
  html = html.replace('<script src="../providers/provider-library.js"></script>', '<script src="../providers/provider-library.js"></script>\n  <script src="../providers/provider-catalog.js"></script>\n  <script src="../providers/provider-sidebar.js"></script>');
  html = html.replace(/\s*<script src="js\/index-loader\.js"><\/script>/, `\n${scripts.join('\n')}`);
  const staticOutput = extractStaticHandlers(html);
  fs.writeFileSync(path.join(appRoot, 'index.html'), staticOutput.html);
  fs.writeFileSync(path.join(extensionRoot, 'inline-handlers.js'), staticOutput.script);

  // Shared modules execute from original-runtime.js. The two named special
  // preset sources remain as auditable packaged assets, but index.html does
  // not load them a second time.
  fs.rmSync(path.join(appRoot, 'js', 'modules'), { recursive: true, force: true });
  fs.rmSync(path.join(appRoot, 'js', 'index-loader.js'), { force: true });
  fs.rmSync(path.join(appRoot, 'desktop-lyrics.html'), { force: true });

  for (const file of ['extension-local.js', 'local-only-adapter.js', 'extension-local.css', 'local-caption-core.js', 'local-caption-engine.js', 'local-library-core.js', 'local-import-core.js', 'provider-integration.js', 'provider-ui.js', 'google-sync-ui.js']) {
    fs.copyFileSync(path.join(sourceRoot, file), path.join(extensionRoot, file));
  }

  execFileSync(path.join(root, 'node_modules', '.bin', 'esbuild'), [
    path.join(sourceRoot, 'metadata-entry.js'),
    '--bundle',
    '--format=iife',
    '--platform=browser',
    '--target=chrome120',
    '--outfile=' + path.join(extensionRoot, 'metadata.bundle.js'),
    '--log-level=warning'
  ], { cwd: root, stdio: 'inherit' });

  copyCaptionAssets();
  execFileSync(path.join(root, 'node_modules', '.bin', 'esbuild'), [
    path.join(captionSourceRoot, 'worker-entry.js'),
    '--bundle',
    '--format=esm',
    '--platform=browser',
    '--target=chrome120',
    '--conditions=onnxruntime-web-use-extern-wasm,browser',
    '--outfile=' + path.join(extensionRoot, 'caption-worker.js'),
    '--log-level=warning'
  ], { cwd: root, stdio: 'inherit' });
  restrictCaptionWorkerToPackagedCode();

  const validation = validateGeneratedExtension(extensionRoot);
  console.log(`[MineRadio Release Validation] ${JSON.stringify(validation)}`);
  console.log(`Built MineRadio Local with ${paths.length} original runtime modules, ${staticOutput.count} CSP-safe UI handlers, ${validation.presetIds.length} verified visual presets, and ${validation.captionAssetCount} verified caption model files.`);
}

if (require.main === module) build({ env: releaseEnvironment() });

module.exports = {
  applyStrictPatch,
  build,
  extensionVersion,
  releaseEnvironment,
  createManifestForGateway,
  createManifestForProviders,
  createManifestForBuild,
  createGoogleSyncConfigSource,
  createProviderConfigSource,
  resolveGatewayBuildConfig,
  resolveProviderBuildConfig,
  resolveGoogleBuildConfig,
  transformChromeSplash,
  validateAccountPresentation,
  validateGeneratedExtension
};
