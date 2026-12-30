# Tests for 1.6.4

## `npm test`

Builds the extension and runs 480 unit, package and release checks. None are skipped.

1.6.1 had 41 skipped tests. 34 described 1.5.2: they were rewritten for how the extension works now, or, where they only checked 1.5.2 version numbers and documents, replaced by `tests/chrome-release.test.js`, which checks whatever version is being built. The other 7 only started old browser scripts for 1.3 to 1.5. Those are replaced by the journeys below.

## `npm run test:browser`

Runs the built extension in real Chromium. Run `npx playwright install chromium` first, or set `CHROMIUM_PATH`.

| Journey | Checks |
|---|---|
| Opening | English and Chinese, no errors, nothing contacted |
| Import and playback | Consent first, plays, next, seek, pause, search, survives a restart, delete |
| Pause | Holds however soon after a song starts, and play resumes |
| Playlists | Make, fill, rename, delete |
| Visuals | All nine draw, react to sound and free their memory |
| Artwork | A cover inside a file reaches the visuals and the player bar |
| Old looks | Names and settings from 1.6.1 and earlier still work |
| Online lyrics | Nothing sent before a yes or after switching off, only title, artist, album and length |
| Lyrics before captions | Lyrics found online stay when captions finish later |
| Captions | English and Mandarin speech, on the computer, no network |
| Google backup | Two computers: songs, details, playlists and deletions |
| Google sign-out | Stops an upload under way in every tab, lasts through a restart |
| Apple Music | Consent, sign-in, search, play, pause, seek, sign-out, forged messages ignored; visuals move to the made-up beat and can be switched off; lyrics asked for only after a yes, on screen and in step with Apple’s clock; no captions |
| Lyrics files | Chosen with a song or by themselves, GBK and UTF-8, word times, kept after a restart, nothing sent |
| Updating | `OLD_EXTENSIONS=<unzipped 1.5.3>:<unzipped 1.6.1>`: songs, playlists, language and saved look stay |

Google Drive, Apple's MusicKit and LRCLIB are stand-ins on the same computer in these tests. They cannot show that Google's or Apple's own servers behave the same way: sign in with real accounts before a release.
