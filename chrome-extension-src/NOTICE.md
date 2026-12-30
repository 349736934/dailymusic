# Daily Music for Chrome notices

Daily Music 1.6.4 (formerly MineRadio Local) is a modified browser edition of MineRadio. Upstream copyright (C) 2026
XxHuberrr. This distribution is licensed under GPL-3.0-only; see `LICENSE`.

The extension preserves the upstream MineRadio renderer, interface, lyrics,
queue, playlists, nine visual presets, and User FX system. Chrome-specific local
storage, durable tombstones, optional Google Drive app data sync, captions,
bilingual UI, lyrics resolution, and provider-boundary changes are modifications to the
upstream project. See the source-distribution requirement below. Optional Google backup copies songs to the
user's own Google Drive only after the user agrees and signs in.

Bundled third-party components retain their own notices and licenses, including
Three.js, music-tempo, music-metadata and its dependencies, Transformers.js, ONNX
Runtime Web and the revision-pinned Whisper model. The list and the licence texts are in
`third-party-licenses/`.

The Sound Terrain and Pulse Grid visuals, the Requiem skull, the animation engine and
the spectrum monitor are original Daily Music work under GPL-3.0-only.

The traditional-to-simplified Chinese character table in lyrics/simplified.js comes from
Open Chinese Convert (OpenCC), Apache License 2.0.

Local music remains local by default. Apple Music is an optional integration
using Apple's MusicKit player in an isolated cross-origin iframe. The extension
does not download, record or analyze Apple Music audio. If online lyrics are
turned on, a song's title, artist, album and length are sent to LRCLIB, for
local files and Apple Music songs alike. Captions are for local files only.
Apple Music is
a trademark of Apple Inc.; this independent extension is not endorsed by Apple.

Spotify, NetEase, QQ, Kugou and Qishui integrations are unavailable and hidden
in the public Chrome release. Their dormant code is not provided with access
credentials or enabled network configuration.

The GPL-3.0-only license applies to the modified player. The publisher must
make complete corresponding source for the exact distributed build, including
modifications and required build scripts, available in accordance with the
license. Upstream project: https://github.com/XxHuberrr/Mineradio .
The upstream link alone is not a source distribution for this modified build.
The complete source for this version is at
https://github.com/349736934/dailymusic/tree/chrome-v1.6.4 .

MineRadio name, MR logo, original interface design, particle visuals, and
cinematic camera expression belong to their respective creator(s), as described
in the source notices. Emily is credited by the upstream project as a
co-creator/inspiration for the early visual foundation and `emily` preset.
