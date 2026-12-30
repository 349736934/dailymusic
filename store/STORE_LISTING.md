# Chrome Web Store listing for 1.6.4

Item: `ebedknclnfgfbfdbcefeaoebaaokffah`. Name and short description come from the package.

## Store listing

**Category:** Entertainment
**Language:** English, with 简体中文 as a second language
**Website:** https://349736934.github.io/dailymusic/
**Support:** https://349736934.github.io/dailymusic/support.html

### Description (English)

Daily Music plays your own songs and turns each one into live 3D visuals, with synced lyrics that light up as they're sung.

• Ten visual effects, including Emily Cover, Christmas Galaxy, Planet, Tunnel, Vinyl, Sound Terrain and Pulse Grid
• Full-screen synced lyrics, with controls for size, font and motion
• Plays MP3, FLAC, WAV, M4A, AAC, OGG and Opus files, or a whole folder
• Reads your own LRC files, and can look up synced lyrics on LRCLIB if you allow it
• Makes captions on your own computer for English and Mandarin songs without lyrics. They can contain mistakes.
• Playlists, queue, search and a 3D playlist shelf
• Works offline with your own music, in English and Simplified Chinese
• No ads and no tracking

Optional: connect Apple Music to search the catalog, open your library and playlists, and play songs. This needs an Apple Music subscription. Apple Music plays in Apple's own player. Daily Music can't hear it, so the visuals move to a made-up beat instead of the song's own, and you can turn them off. Its lyrics come from LRCLIB if you allow it. Captions are for your own files.

Optional: Google backup saves your songs, playlists and settings to a private folder in your own Google Drive. It starts only after you agree and sign in.

Your music stays on your computer unless you turn on a feature that sends it elsewhere.

Daily Music is not made or endorsed by Apple or Google. Apple Music is a trademark of Apple Inc. Google Drive is a trademark of Google LLC.

Daily Music was previously called MineRadio Local. It is a modified version of MineRadio by XxHuberrr, free software under GPL-3.0. Source code: https://github.com/349736934/dailymusic/tree/chrome-v1.6.4

### Description (简体中文)

Daily Music 播放你自己的歌曲，把每首歌变成实时的 3D 动态画面，歌词跟着歌声同步亮起。

• 十种视觉效果，包括专辑封面、圣诞星河、星球、滚筒、唱片、声浪地形和脉冲网格
• 全屏同步歌词，可调整大小、字体和动态
• 支持 MP3、FLAC、WAV、M4A、AAC、OGG 和 Opus，也可以导入整个文件夹
• 可读取你自己的 LRC 文件；经你同意后，也可在 LRCLIB 查找同步歌词
• 没有歌词时，在你的电脑上为中文和英文歌曲生成字幕（可能有误）
• 歌单、播放队列、搜索和 3D 歌单架
• 你自己的音乐可离线播放，支持简体中文和英文
• 没有广告，也没有追踪

可选：连接 Apple Music，搜索曲库、打开你的资料库和歌单并播放歌曲。需要订阅 Apple Music。Apple Music 使用 Apple 自己的播放器。Daily Music 听不到它的声音，所以画面跟随虚拟节拍，而不是歌曲本身的节拍；你可以关闭画面。经你同意后，歌词来自 LRCLIB。字幕只用于你自己的文件。

可选：Google 备份会把你的歌曲、歌单和设置保存到你自己的 Google 云端硬盘的私密文件夹。只有在你同意并登录后才会开始。

除非你开启会发送数据的功能，否则音乐只保存在你的电脑上。

Daily Music 并非由 Apple 或 Google 制作或认可。Apple Music 是 Apple Inc. 的商标，Google 云端硬盘是 Google LLC 的商标。

Daily Music 原名 MineRadio 本地版，是 XxHuberrr 的 MineRadio 的修改版，依据 GPL-3.0 发布的自由软件。源代码：https://github.com/349736934/dailymusic/tree/chrome-v1.6.4

### Images

In `store/images/`: five screenshots (1280 × 800), a small promo tile (440 × 280) and a marquee (1400 × 560). All are taken from this version.

## Privacy

**Privacy policy URL:** https://349736934.github.io/dailymusic/chrome-privacy.html
(The live listing for 1.5.3 still points to a Google Doc. Replace it.)

**Single purpose**
Play music the user chooses, from their own files or their Apple Music account, with visuals and lyrics. For their own files it adds captions, and an optional backup to their own Google Drive.

**Permission: identity**
Used only for optional Google backup. After the user reads the backup notice, agrees and clicks sign in, `chrome.identity.getAuthToken` asks Google for one scope, drive.appdata, so the extension can keep the user's songs, playlists and settings in its own hidden folder in that user's Google Drive. It cannot see other Drive files. Without sign-in the permission is not used. Signing out stops all backup activity and clears the token.

**Host permissions:** none.

**Remote code:** No, I am not using remote code.
All scripts and WebAssembly are in the package. Apple's MusicKit player runs in a separate cross-origin web page inside a frame; it has no access to the extension's page, storage or APIs.

**Data usage: tick**
- Personally identifiable information. Song file names and tags are the user's own content, and Google and Apple sign-in are linked to the user's accounts. The live listing already declares this.
- Authentication information. The Google token held by Chrome for the user's own Drive.
- User activity. Playback position, listening totals, and Apple Music searches and playback.
- Website content. Not collected: leave unticked. Also leave health, financial, personal communications, location and web history unticked.

**Certifications.** Only you can make these three statements. They match what the code does: data is not sold, is not used for unrelated purposes, and is not used for credit decisions.

## Test instructions for the reviewer

Everything except the two optional sign-ins works without an account.

1. Click the toolbar icon. Click anywhere to skip the intro.
2. Click Import Music and choose any audio file. Accept the local data notice. The song plays with visuals.
3. Bottom right button: Visuals. Choose any of the ten effects.
4. If the song has no lyrics, a card asks "Show lyrics?". Nothing is sent to lrclib.net unless you click Show lyrics. Then the title, artist, album and length are sent and text comes back.
5. Without online lyrics, captions are made on the computer by the packaged Whisper model. The first run can take a minute.
6. EN / 中文 at the top right switches the language.

Google backup: Account, Google, Sign in. A notice lists what is uploaded and asks for agreement first. The only scope is drive.appdata. To check sign-out, start a backup and choose Sign out: requests to googleapis.com stop at once in every open tab, and it stays signed out after a restart.

Apple Music: Account, Apple Music. The notice appears first and nothing is loaded until you agree. The extension then shows https://349736934.github.io/dailymusic/apple-music.html in a frame. That page holds Apple's MusicKit player. The two exchange playback commands and song details with postMessage; both sides check the sender's origin. No script from the frame runs in the extension. Playing full songs needs an Apple Music subscription. If you have no subscription you will see a message instead of playback. The visuals shown with Apple Music move to a beat made up in the extension from the song's ID and the playback position; Apple's audio is never captured or analyzed. The Apple Music panel has a switch to turn them off.

Changed since the published 1.5.3: a new name, optional Apple Music, optional Google backup (adds the identity permission), consent before online lyrics, the optional lrclib.net host permission removed, no code from the internet, and two visuals, one 3D model and the animation library replaced with original work for licence reasons. Full list: CHANGELOG.md in the package.

Source code (GPL-3.0): https://github.com/349736934/dailymusic/tree/chrome-v1.6.4
