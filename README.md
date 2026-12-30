# Daily Music for Chrome: complete source, version 1.6.3

This is the editable development project for the Daily Music Chrome extension (formerly MineRadio Local), Chrome Web Store item `ebedknclnfgfbfdbcefeaoebaaokffah`. Daily Music is a modified version of [MineRadio](https://github.com/XxHuberrr/Mineradio) by XxHuberrr and is distributed under the GNU General Public License, version 3 only. See `LICENSE`.

Building this project gives the 1.6.3 package. `npm run verify:release` proves it file by file.

| Start here | |
|---|---|
| Build the extension | [BUILDING.md](BUILDING.md) |
| What Daily Music changed, and when | [MODIFICATIONS.md](MODIFICATIONS.md) |
| Credits and notices | [NOTICE.md](NOTICE.md) |
| Bundled third-party parts and their licences | [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) |

## What is where

- `public/`: the interface and visuals, from MineRadio with Daily Music's changes. The build joins `public/js/modules/` into `original-runtime.js`.
- `chrome-extension-src/`: the Chrome-specific code: manifest, service worker, local library, captions, lyrics, Google backup, Apple Music, translations, icons and the on-device caption model.
- `scripts/`: build, packaging, release check, model download, translation audit and browser QA.
- `website/`: the page that holds Apple's MusicKit player. The extension shows it in a frame. It has no token in this archive.
- `netease-gateway/`, `spotify-gateway/`: optional server code for sign-in features that are switched off and hidden in 1.6.3. The extension does not use or contain them.
- `store/`: text and images for the Chrome Web Store listing.
- `tests/`: automated tests. See [docs/TEST_STATUS.md](docs/TEST_STATUS.md).
- `release-checksums/`: SHA-256 of every file in the published package.
- `docs/`: design notes, the original MineRadio notice, and the diff against MineRadio.

## Not included

- MineRadio's Windows desktop app (Electron shell, local server and its music-service clients). Daily Music did not change it and the extension contains none of it. Get it from the [MineRadio repository](https://github.com/XxHuberrr/Mineradio) at commit `89c0d230c3f1f792e5d9639781ebbf724c4efbfe`.
- `node_modules`, build output, internal work logs and test screenshots.
- Passwords, tokens and private keys. None are needed to build.
