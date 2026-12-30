# Spotify gateway deployment gate

Daily Music uses Spotify's official Authorization Code with PKCE flow. The
extension never contains a Spotify client secret and never receives Spotify
access or refresh tokens. Playback, audio download, lyrics, writes, email, and
follow scopes are out of scope.

## Required account-holder actions

1. The account holder creates or selects the single Spotify Development Mode
   application allowed by the current Spotify rules. The app owner must meet
   Spotify's current Premium requirement, and Development Mode is limited to
   five authorized users.
2. Register exactly
   `https://ebedknclnfgfbfdbcefeaoebaaokffah.chromiumapp.org/spotify` as the
   production redirect. This is pinned by the committed Manifest key and must
   match `chrome.identity.getRedirectURL('spotify')` byte-for-byte.
3. Approve only `user-read-private`, `user-library-read`,
   `playlist-read-private`, and `playlist-read-collaborative`.
4. Create an isolated Vercel project, attach a private Vercel Blob store, and
   configure the names shown in `spotify-gateway/.env.example`. Never configure
   `SPOTIFY_CLIENT_SECRET`.
5. Keep `SPOTIFY_VERIFIED_READ_ONLY=0` for deployment and extension wiring.
6. From the packaged production extension, verify consent, safe profile,
   search (maximum 10 results per request), current-user playlists, owned or
   collaborative playlist items, saved tracks, refresh, reload, denial, expiry,
   and logout.
7. Verify browser storage, logs, build output, and both release archives contain
   no token, code, state, verifier, cookie, session secret, Blob credential, or
   client secret. Only then set `SPOTIFY_VERIFIED_READ_ONLY=1` and repeat QA.

Spotify's February 2026 Development Mode contract is used: search is capped at
10; playlist contents use `GET /v1/playlists/{id}/items`; current-user
playlists use `GET /v1/me/playlists`; saved-track reads remain
`GET /v1/me/tracks`; removed bulk and deprecated playlist-track paths are not
used. Spotify metadata must keep Spotify attribution and links in the UI.

Official references:

- <https://developer.spotify.com/documentation/web-api/tutorials/code-pkce-flow>
- <https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide>
- <https://developer.spotify.com/documentation/web-api/references/changes/february-2026>
