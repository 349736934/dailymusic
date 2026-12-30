# Building Daily Music for Chrome

You need Node.js 20 or newer with npm. Packaging also uses the `zip` and `unzip` commands, which macOS and most Linux systems have. The 1.6.4 release check was last run with Node.js 22.23.

```sh
npm ci --ignore-scripts
npm run build:chrome      # writes chrome-extension/
npm run verify:release    # compares it with the 1.6.4 package
```

`npm ci` installs the exact versions in `package-lock.json`. If esbuild reports a missing binary, run `npm rebuild esbuild`.

## Try it in Chrome

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `chrome-extension` folder.

Your own music, visuals, captions and lyrics work straight away. Google backup and Apple Music only accept the published extension ID. To test them, uninstall the store version and build with that ID:

```sh
DAILY_MUSIC_PIN_EXTENSION_ID=1 npm run build:chrome
```

Do not upload that build: the store package must not contain a `key`.

## Make the upload package

```sh
npm run package:chrome
```

This writes to `release/`:

- `Daily-Music-1.6.4-chrome-web-store.zip`: upload this to the Chrome Web Store.
- `Daily-Music-Complete-Source.zip`: this project, for GPL-3.0. Publish it with the matching version.

## Tests

```sh
npm test                           # unit, package and release checks
npx playwright install chromium    # once
npm run test:browser               # the built extension in real Chromium
```

See [docs/TEST_STATUS.md](docs/TEST_STATUS.md).

## Publishing your own version

- Change `version` in `chrome-extension-src/manifest.json` and in `package.json`. `npm run package:chrome` writes the file for that version in `release-checksums/` that `verify:release` reads.
- `chrome-extension-src/release-config.json` holds two public values: the Google OAuth client ID, which ships in every copy's manifest, and the extension's public key. Use your own client ID through that file or `MINERADIO_GOOGLE_OAUTH_CLIENT_ID`. Set it to an empty value to build without Google backup.
- For Apple Music, host `website/` yourself, copy `apple-music-token.example.js` to `apple-music-token.js`, and add your own MusicKit web token. Then change the address in `chrome-extension-src/apple/chrome-shell.js`, `chrome-extension-src/manifest.json` and the CSP check in `scripts/build-chrome-extension.js`, and your extension ID in `website/apple-music.js`.

## How the build works

`scripts/build-chrome-extension.js`:

1. joins the modules listed in `public/js/index-loader.js` with `chrome-extension-src/local-only-adapter.js` and moves inline click handlers out of the HTML, as Chrome requires;
2. bundles `metadata-entry.js` and `captions/worker-entry.js` with esbuild;
3. applies `captions/caption-worker.packaged-only.patch`, which removes the CDN and blob-URL loaders from Transformers.js and ONNX Runtime Web, so only packaged code runs;
4. copies the caption model after checking its SHA-256, and the ONNX Runtime files from `node_modules`;
5. checks the result: permissions, CSP, required files, translations, and no remote or dynamic code.

The caption model (about 116 MB) is included. `npm run fetch:model` downloads it again from its pinned revision and checks it.
