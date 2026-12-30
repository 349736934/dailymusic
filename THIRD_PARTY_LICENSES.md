# Third-party parts in the extension

Every part below has a licence that can be combined with GPL-3.0. The licence texts are in `third-party-licenses/` and, for the extension itself, in `third-party-licenses/` inside the package.

## Replaced in 1.6.2

Earlier versions contained parts, inherited from MineRadio, whose terms did not fit GPL-3.0 or whose source or origin was not available. They were taken out and replaced with original Daily Music work under GPL-3.0-only. None of their code or data is in 1.6.2.

| Taken out | Why | Replaced by |
|---|---|---|
| Sonic Topography visual, a port of [yin-yizhen/sonic-topography](https://github.com/yin-yizhen/sonic-topography) | Its licence only allows non-commercial learning | Sound Terrain, `public/sound-terrain-preset.js` |
| Beat and spectrum monitor derived from the same project | Same | `public/js/modules/03-beat/06-sonic-audio-monitor.js`, rewritten |
| Sonic Workshop visual, a Wallpaper Engine project | Minified only, with no licence and no source | Pulse Grid, `public/pulse-grid-preset.js` |
| Skull point cloud used by Requiem | No record of where the model came from | `public/assets/requiem-skull-points.bin`, made by `scripts/make-skull-points.js`, which is its complete source |
| GSAP 3.15.0 | Free of charge, but not an open source licence | `public/js/motion.js` |

Saved settings for the old visuals keep their names (`sonicGround…`, `sonicWorkshop…`), so people's saved looks still work.

## Open source parts

| Part | Version | Licence | In the extension | Licence text |
|---|---|---|---|---|
| [@borewit/text-codec](https://github.com/Borewit/text-codec) | 0.2.2 | MIT | `metadata.bundle.js` | [text](third-party-licenses/borewit__text-codec.txt) |
| [@tokenizer/inflate](https://github.com/Borewit/tokenizer-inflate) | 0.4.1 | MIT | `metadata.bundle.js` | [text](third-party-licenses/tokenizer__inflate.txt) |
| [debug](https://github.com/debug-js/debug) | 4.4.3 | MIT | `metadata.bundle.js` | [text](third-party-licenses/debug.txt) |
| [file-type](https://github.com/sindresorhus/file-type) | 21.3.4 | MIT | `metadata.bundle.js` | [text](third-party-licenses/file-type.txt) |
| [ieee754](https://github.com/feross/ieee754) | 1.2.1 | BSD-3-Clause | `metadata.bundle.js` | [text](third-party-licenses/ieee754.txt) |
| [ms](https://github.com/vercel/ms) | 2.1.3 | MIT | `metadata.bundle.js` | [text](third-party-licenses/ms.txt) |
| [music-metadata](https://github.com/Borewit/music-metadata) | 11.16.1 | MIT | `metadata.bundle.js` | [text](third-party-licenses/music-metadata.txt) |
| [content-type](https://github.com/jshttp/content-type) | 2.1.0 | MIT | `metadata.bundle.js` | [text](third-party-licenses/content-type.txt) |
| [media-typer](https://github.com/jshttp/media-typer) | 2.0.0 | MIT | `metadata.bundle.js` | [text](third-party-licenses/media-typer.txt) |
| [strtok3](https://github.com/Borewit/strtok3) | 10.3.5 | MIT | `metadata.bundle.js` | [text](third-party-licenses/strtok3.txt) |
| [token-types](https://github.com/Borewit/token-types) | 6.1.2 | MIT | `metadata.bundle.js` | [text](third-party-licenses/token-types.txt) |
| [uint8array-extras](https://github.com/sindresorhus/uint8array-extras) | 1.5.0 | MIT | `metadata.bundle.js` | [text](third-party-licenses/uint8array-extras.txt) |
| [win-guid](https://github.com/Borewit/win-guid) | 0.2.1 | MIT | `metadata.bundle.js` | [text](third-party-licenses/win-guid.txt) |
| [@huggingface/transformers](https://github.com/huggingface/transformers.js) | 4.2.0 | Apache-2.0 | `caption-worker.js` | [text](third-party-licenses/huggingface__transformers.txt) |
| [onnxruntime-web](https://github.com/microsoft/onnxruntime) | 1.26.0-dev.20260416-b7804b056c | MIT | `caption-worker.js, caption-assets/wasm` | [text](third-party-licenses/onnxruntime.txt) |
| [onnxruntime-common](https://github.com/microsoft/onnxruntime) | 1.24.3 | MIT | `caption-worker.js` | [text](third-party-licenses/onnxruntime.txt) |
| [Whisper tiny model (onnx-community/whisper-tiny)](https://huggingface.co/onnx-community/whisper-tiny) | ff417702 | MIT (Whisper) | `caption-assets/model` | [text](third-party-licenses/whisper.txt) |
| [Three.js](https://github.com/mrdoob/three.js/tree/r128) | r128 | MIT | `app/vendor/three.r128.min.js` | [text](third-party-licenses/three.js.txt) |
| [music-tempo](https://github.com/killercrush/music-tempo) | vendored | MIT | `app/vendor/music-tempo.min.js` | [text](third-party-licenses/music-tempo.txt) |
| [OpenCC character table](https://github.com/BYVoid/OpenCC) | n/a | Apache-2.0 | `lyrics/simplified.js` | [text](third-party-licenses/OpenCC.txt) |
| [@huggingface/jinja](https://github.com/huggingface/huggingface.js) | 0.5.9 | MIT | `caption-worker.js` | [text](third-party-licenses/huggingface__jinja.txt) |
| [@huggingface/tokenizers](https://github.com/huggingface/tokenizers.js) | 0.1.3 | Apache-2.0 | `caption-worker.js` | [text](third-party-licenses/huggingface__tokenizers.txt) |

`package-lock.json` pins every npm package and its checksum. The build tools (esbuild, MIT; Playwright, Apache-2.0) are not in the extension.

Apple's MusicKit is not included. It runs on Apple's terms in the separate web page in `website/`. Lyrics come from the LRCLIB service when the user agrees.
