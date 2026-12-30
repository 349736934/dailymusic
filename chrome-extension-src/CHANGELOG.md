# Changelog

## 1.6.4 — 2026-12-30

- Lyrics appear with the first line. They used to wait until the whole song's lyrics were drawn,
  which could leave the screen empty on slower computers.
- Lyrics for Apple Music songs, from LRCLIB, once you agree to online lyrics. Everyone is asked about
  Apple Music again, because the song's title, artist, album and length are now part of that.
- Lyrics files can be picked together with songs or added later to songs in the library. GBK, Big5,
  Shift JIS, EUC-KR and UTF-16 files are readable, and so are song tags with the wrong encoding.
- Word-by-word times, [offset:] tags, translations and two voices at the same time are read properly.
- Better choice between several LRCLIB entries: not a live version, and not one with odd timing.
- Lyrics without times are shown at once, and lined up with the singing much more closely.

## 1.6.3 — 2026-12-30

- Visuals are back for Apple Music. Daily Music can't hear Apple's player, so they move to a made-up
  beat, not the song's own. Nothing is recorded, analyzed or looked up to make it. The Apple Music
  panel has a switch to turn them off. Lyrics and captions are still for local files only.

## 1.6.2 — 2026-12-30

- Google backup: signing out now stops everything at once, in every open tab. An upload,
  download or deletion that is under way is cancelled, no new sign-in is requested, and a late
  answer can no longer sign you back in.
- Google backup: restoring on another computer keeps the songs in your playlists, and deleted
  playlists and saved visuals no longer come back.
- Two new visuals, Sound Terrain and Pulse Grid, take the place of Sonic Topography and Sonic
  Workshop, whose licences did not allow them here. Your saved settings carry over.
- Requiem has a new skull, and the interface has a new animation engine, for the same reason.
- Pressing pause just after a song starts now always works. Before, the song could carry on and
  the play button could stop responding.
- Songs deleted on another computer leave the queue as well as the library, and a computer that was
  uploading one at that moment no longer leaves a copy behind in Google Drive.
- Artwork stored inside your music files now colours the visuals, fills Emily Cover and shows in the
  player bar.
- Synced lyrics found online are no longer replaced by automatic captions that finish later, and
  songs without a voice no longer show made-up captions such as “Thank you”.
- Captions for a short or repeated song now finish instead of starting over each time it plays.
- Chinese and other names in WAV and older MP3 files are read correctly, and damaged music files can
  no longer freeze the import.
- Fixed an error when clicking an Apple Music playlist card.
- Credits link to the source code of the version you have.

## 1.6.1 — 2026-12-29

- Separate standard Apple Music playback from local-file visuals, lyrics and captions.
- Apple Music requires a subscription; direct preview playback and synthetic beat feeds are removed.
- Apple connection no longer enables online lyrics; only local songs can use the optional lookup.
- Updated Apple consent, privacy and attribution text, hidden unavailable providers, and corrected local sign-out cleanup.

## 1.6.0 — 2026-12-29

- Apple Music: sign in from the Account panel, search the catalog, open your
  library, playlists, charts and radio, and play full songs with a subscription.
  It plays in Apple's own web player, in a separate frame that loads only after
  you agree to the notice.
- 网易云音乐 (NetEase Cloud Music) is listed as Coming Soon and sends nothing.
- Lyrics: Daily Music now finds synced lyrics on LRCLIB for Apple Music songs and
  your own files, the same way the Mac app does. It asks once before the first
  lookup. Earlier versions blocked these lookups by mistake. Lyrics that have no
  timing are shown straight away, and the lrclib.net permission is gone.
- If the app can't start, it says so and offers to try again or reset the visual
  settings instead of staying on the intro.
- Fixed the errors listed on Chrome's extensions page, and Home cards that could
  keep an old action.
- The app no longer freezes after the intro when Chrome can't provide 3D graphics.
  It opens, plays music and explains how to turn the visuals back on.
- Click a connected service's logo to sign out.
- Search shows each service's results as soon as they arrive.
- Christmas Galaxy comes after Tunnel in Visual presets, and importing from the
  Home shuffle card works again.
- Fuller Chinese labels and a centred close button.

## 1.5.6 — 2026-12-28

- The extension is now called Daily Music in Chrome and the Chrome Web Store
  (previously MineRadio Local).

## 1.5.5 — 2026-12-28

- All code now loads from the extension package. Removed unused CDN defaults and
  blob-URL script loading from the caption engine, and moved the tempo worker
  into its own packaged file.
- Google backup now explains what is uploaded and asks for agreement before
  sign-in. Backup is paused for people signed in from an earlier version until
  they agree.
- Rewrote the privacy policy and in-app notices to describe Google backup and
  online lyrics accurately.
- Fixed automatic captions on computers without a supported GPU.

## 1.5.3 — 2026-11-30

- New Daily Music icon (the DM logo) for the toolbar, the extensions page and
  the Web Store listing.
- The intro wordmark no longer jumps sideways or redraws when its animation
  ends, and entering the app fades the intro out without nudging or zooming it.
- The Account button shows only the icon of the service you are signed in to.
- Home: the Daily Review card now ends where the right-hand column ends instead
  of stretching to the bottom of the window.
- Optional online lyrics: turn on "Online lyrics" in the Lyrics panel to find
  synced lyrics on LRCLIB for songs that have none. It is off by default, asks
  Chrome for lrclib.net only when turned on, and sends only the song's title,
  artist, album and length. Matching handles "(feat. …)", remasters, several
  artists and untagged "Artist - Title" files, only uses timed lyrics whose
  length matches the song, and lines up untimed lyrics with on-device captions
  when it can.

## 1.5.2 — 2026-08-25

- Added a separately gated official Spotify read-only metadata architecture:
  Authorization Code with PKCE, encrypted server-side sessions, an exact
  worker-only Chrome Identity callback, provider-scoped permission/state, and
  normalized profile/search/playlist/saved-track results. Spotify access and
  refresh tokens never enter the extension; no client secret is used.
- Kept Spotify disabled in the production build and kept every Spotify gateway
  capability false pending real packaged-extension redirect, consent, account,
  refresh, reload, denial, expiry, and logout QA. Spotify playback, audio,
  lyrics, downloads, writes, email, follows, SDK, and remote scripts are absent.
- Rechecked every advertised non-authentication NetEase capability against the
  pinned official package and current official dynamic-command guidance. No
  stable bounded JSON contract was proven, so no route or flag was added and
  each remains `BLOCKED_BY_PROVIDER`.
- Upgraded the exact official `@music163/ncm-cli` dependency to 0.1.7 and kept
  the fixed-command, shell-free authentication boundary.
- Added bounded encrypted portable CLI snapshots for Vercel: only allowlisted
  config/device files enter a private Blob, sealed with runtime-bound
  HKDF-SHA-256 and AES-256-GCM, with ETag writes and logout/expiry cleanup.
- Added the canonical Vercel Node adapter, private Blob integration, exact
  published-extension CORS, and a Chrome service-worker-to-gateway contract
  test covering QR start, authorization, session restoration, CSRF logout, and
  hostile-origin rejection.
- Preserved the official QR poll across independent Vercel invocations by
  capturing its one-time worker key only inside the private CLI home, encrypting
  it with the existing snapshot, and resuming the official CLI before each
  status check.
- Verified a real production QR authorization, independent encrypted-Blob
  restoration after extension reload, and logout followed by a signed-out
  reload. No stable profile fields were returned, so the UI uses a generic
  connected state and keeps profile disabled.
- Kept all non-authentication NetEase capabilities false. Qishui, Kugou, and QQ
  Music remain zero-network Coming Soon entries; Local Music, Google Sync, all
  nine visuals, customization, User FX, captions, playlists, and bilingual
  state remain unchanged.

## 1.5.1 — 2026-08-24

- Replaced the separate Music Services and Google Sync controls with one
  permanent bilingual Account center modeled on MineRadio's dark glass visual
  language.
- Kept optional Google Drive appData sync functional for Local Music and kept
  NetEase in the same account surface.
- Added a fixed-command gateway adapter for official `@music163/ncm-cli` 0.1.6
  QR login, isolated persistent CLI homes, local QR encoding, safe normalized
  login states, and logout cleanup. Only authentication can be enabled.
- Disabled NetEase authentication on Vercel Functions and every non-persistent
  runtime; profile, discovery, lyrics, and playback remain capability false.
- Added disabled Qishui, Kugou, and QQ Music Coming Soon entries. They register
  no provider, request no permission, and perform no authentication, playback,
  or network activity.
- Preserved offline Local Music, all nine original visuals, customization, User
  FX, playlists, lyrics/captions, queue state, and live language switching.

## 1.5.0 — 2026-08-24

- Added persistent IndexedDB deletion tombstones. Folder reconnection cannot
  resurrect deliberately deleted tracks; explicit re-import clears the matching
  tombstone. Device audio files are never deleted.
- Fixed import playback to use `importedTrackIds` and stable IDs, preserving the
  queue while selecting the newly imported song at 0:00.
- Added optional Google Drive appDataFolder sync with `drive.appdata`, explicit
  sign-in/sync, deterministic merging, tombstones, and backup-before-apply.
- Added ordered authorized lyric resolution, strict candidate matching, a
  confidence-gated monotonic plain-lyric aligner, and a versioned local cache.
- Added one-shot WebGPU-to-WASM fallback for caption initialization, language
  detection, transcription, and recoverable runtime failures.
- Completed the English localization audit at static and dynamic UI generation
  points and fixed Chrome-only native-control leakage from the Visual Console.
- Preserved all nine original visual presets, customization controls, User FX,
  the NetEase gateway architecture, and Qishui zero-network/Coming Soon state.
