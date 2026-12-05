# Afterglow

A free Windows take on the "late-night desk setup" reels: full-screen album art with
synced lyrics, plus a glow around the edges of your screen that takes the album's
colours and pulses with the music.

It works with anything that shows up in the Windows volume flyout: Spotify, Apple Music,
YouTube / YouTube Music in Chrome or Edge, VLC, etc.

## Install it

1. Double-click **dist\Afterglow-Setup-0.5.1.exe**. It installs in a few seconds and
   opens Afterglow. Nothing to set up, no admin rights needed.
2. The first time, Windows may show "Windows protected your PC" (the app isn't signed,
   because that costs money). Click **More info**, then **Run anyway**.
3. After that, open it from the **Start menu** or the **desktop icon**, like any app.

It also starts quietly with Windows (glow only, lyrics window closed). Turn that off in
the tray menu under "Start with Windows". To remove it: Settings > Apps > Installed apps >
Afterglow > Uninstall. Your settings and lyrics cache stay in `%APPDATA%\afterglow`.

To share it, send someone the Setup file. It's all they need.

## Using it

Play a song in any player, then open Afterglow. It lives in the system tray (the
glowing ring by the clock; it may be under the ^ arrow). Close the lyrics window and the
glow keeps running; click the tray icon to bring the lyrics back. Right-click the tray
icon for everything else: glow brightness and size, the screensaver, room lights, the
phone screen, the Windows lock-screen cover, every-screen mode and updates.

## Lock-screen view (the reel look)

Press **M** on the lyrics screen (then **F** for full screen). It copies the lock screen in
the @arkcurates reel:
- the album cover fills the whole screen and drifts and zooms very slowly;
- the date and a big clock sit at the top. The clock's digits are frosted glass, so they
  take the cover's colours;
- **depth effect**: when the cover has people in it, they stand in front of the clock,
  like the iPhone lock screen (press **D** to turn it off). A small AI model that comes with
  the app finds them; it runs on your PC, nothing is uploaded;
- a glass control strip: back 10 s, previous, play/pause, next, forward 10 s, plus toggles
  for the lyrics, the edge glow and going back to the lyrics view;
- the lyrics, in one of four styles (press **S** to switch):
  - **Constellation**: one word at a time, each with a small star, joined by thin lines.
    Words land on the beat when the music has a clear kick;
  - **Pulse**: one big word at a time, punching in;
  - **Karaoke**: the line fills in word by word, with the next line under it;
  - **Vinyl**: a record made from the cover spins while the line plays beside it.

Lyric sites only time whole lines, so the timing of each word inside a line is estimated
from its length and nudged onto the beat. Lines start exactly on time.

## Karaoke mode (K)

Press **K** on the lyrics screen to sing along. Two big lines sit on a dark, blurred cover:
the line being sung fills with colour from left to right, word by word, in time with the
song, and the next line waits in the other row (like a karaoke machine, lines take turns
top and bottom). Before a line that comes after a break, three dots count you in. With
**E** on, the English meaning sits under each line. Press **K** again (or **Exit karaoke**)
to go back.

The colour is the brightest vivid shade of the album cover. When the lyrics have real
word timings the fill follows them exactly; otherwise each word's timing is estimated
from its length. Songs without timed lyrics show a note; press **Ctrl+E** to sync them.

## Readable on any cover

Afterglow measures how light the cover is, and where. On pale or busy covers it dims the
picture behind the lyrics, gives the lock-screen words a dark outline where they land on a
light patch, and darkens the glass clock if the cover is light behind it. Nothing to set.

## English meaning

Press **E** to show what Hindi (or Punjabi, Spanish, Korean...) lyrics mean, in small
letters under each line. It works for Hindi in English letters too. The lines are sent to
Google Translate (MyMemory if that fails) once per song and kept on your PC. English songs
are left alone. Machine translation of poetry is rough, so treat it as a guide.

## Fixing or adding lyrics (Ctrl+E)

When a song has no lyrics, wrong ones, or lyrics without timing, press **Ctrl+E**:
1. Paste the lyrics, one line per line. Lines that already have times like `[01:23.45]`
   are used as they are, so you can also fix a single timing by hand.
2. Click **Sync by tapping**, play the song and press **Space** the moment each line starts
   (**Backspace** undoes, **←/→** jump 10 s). It saves when the last line is tapped.

Your lyrics are kept in `%APPDATA%\afterglow\user-lyrics.json` and always win over the
downloaded ones. **Use downloaded lyrics** in the same box goes back.

## Record a reel (R)

Press **R** on the lyrics screen to start recording, **R** again to stop (it stops by itself
after 3 minutes). You get a vertical 1080 x 1920 video of the lock-screen look (cover,
glass clock, depth cut-out, word constellation and the song name) with the music that's
playing on the PC. It's drawn straight into the video, so the window size doesn't matter
and nothing else on screen gets in. Videos go to **Videos\Afterglow** (MP4).

## Phone as a second screen

Tray > Phone as a second screen > **Show the QR code**. Scan it with your phone's camera
(same Wi-Fi as the PC) and the phone shows the lock-screen view with the live clock,
lyrics and controls. Prop it next to the laptop or put it on a stand.
- The first time, Windows may ask about the firewall: allow Afterglow on **private**
  networks.
- The link has a secret code, so other people on the Wi-Fi can't open it. "New link"
  makes a new code and the old one stops working.
- The phone picks its own layout and lyric style; play/pause and other buttons control
  the PC.

## Room lights

Smart bulbs can take the album's colours and pulse with the music, like the glow.
Tray > Room lights:
- **WiZ** (Philips WiZ, sold in most Indian shops): just click **Find WiZ / Govee lights**.
- **Govee**: first switch on **LAN Control** for each light in the Govee app, then
  **Find WiZ / Govee lights**.
- **Philips Hue**: press the round button on the Hue Bridge, then within 30 seconds click
  **Pair Philips Hue**.

Then tick **Sync lights with the music**. Everything stays on your Wi-Fi; no accounts.

## Album cover on the Windows lock screen (optional)

Tray > **Album cover on the Windows lock screen**. While music plays, the real Windows
lock screen (Win+L) shows the cover, blurred across the screen with the sharp cover and
the song name under Windows' clock. Your old lock-screen picture is saved first and put
back when the music has been stopped or paused for a minute, when you quit Afterglow,
when Windows shuts down or you sign out, and when you untick the option.

Closing the lyrics window doesn't quit Afterglow (it stays in the tray), so the cover keeps
following your music. Use **Quit Afterglow** in the tray menu to stop it completely. If you used Windows Spotlight (changing pictures), switch it back
on in Settings > Personalisation > Lock screen afterwards.

## Screensaver (when you step away)

After a few minutes of no mouse or keyboard while music plays, Afterglow shows the
lock-screen view above over the whole screen. Moving the mouse or
pressing a key ends it and **locks the PC**, so you sign in as usual (Windows'
own lock screen can't show other apps, so Afterglow shows its screen first and locks
when you come back).

Tray > Screensaver:
- **Off / 2 / 5 / 10 / 15 minutes**: how long to wait (default 5).
- **Lock PC when it ends**: untick if you don't want the lock.
- **Only while music is playing**: untick to show it even when paused.
- **Preview now**: see it straight away (a preview never locks).

It never starts during videos. Keep it shorter than Windows' own "turn off my screen
after" time (Settings > System > Power), or the screen goes dark first. While it shows,
Afterglow keeps the screen on.

## More than one monitor

With **Use every screen** ticked in the tray (the default), every monitor gets the edge
glow and the screensaver. The main screen listens to the music and the others follow it.

## Keys (lyrics screen)

| Key | Does |
| --- | --- |
| Space | play / pause |
| ← / → | previous / next track |
| M | switch layout: lyrics, or the lock-screen view (the reel look) |
| K | karaoke mode on / off |
| S | lock-screen lyric style: constellation, pulse, karaoke, vinyl |
| L | lock-screen lyrics on / off |
| D | depth effect on / off |
| E | English meaning under the lines |
| Ctrl+E | add, fix or sync this song's lyrics |
| R | record a reel / stop |
| G | edge glow on / off |
| T | Hindi lyrics in Hindi script or in English letters (Hinglish) |
| F or double-click | full screen |
| [ / ] | nudge lyric timing if they feel late or early |

Anywhere: **Ctrl+Alt+G** toggles the glow, **Ctrl+Alt+L** opens the lyrics screen.

## Filming the reel

Dark room, laptop the only light. Open the lyrics screen full screen (F), press M for
the cover + clock layout if you want the reel look, set glow to Bright in the tray.
Lock exposure on the screen with your phone and slowly push in. Or skip the camera and
press R.

## Updates

The installed app checks for a new version a few times a day and installs it when you
quit (or from the tray). This needs the releases to be published somewhere (GitHub
Releases): set `build.publish` in package.json to your repo and publish with
`npx electron-builder --win nsis --publish always` (needs a `GH_TOKEN`). Until then
"Check for updates" just says no update server is set up.

## How it works

- `helper/nowplaying.ps1` reads Windows' media session (title, artist, position, cover art)
  and prints a JSON line whenever it changes. It also sends play/pause/skip/seek.
- `src/lyrics.js` gets time-stamped lyrics from [LRCLIB](https://lrclib.net) (free, no key)
  and caches them in `%APPDATA%\afterglow\lyrics-cache.json`; your own lyrics come first.
- `src/cover.js` fills in the real album cover when the player sends none, a small one, a
  wide video thumbnail (YouTube) or a browser logo. It asks Apple's iTunes Search first,
  then MusicBrainz + the Cover Art Archive. Only the artist and title are sent.
- `src/translate.js` adds English meanings; `src/lights.js` drives WiZ, Govee and Hue
  lights; `src/remote.js` is the phone screen's small web server; `helper/lockscreen.ps1`
  sets the Windows lock-screen picture.
- `src/stage/` is the lyrics screen (`depth.js` the depth effect, `constellation.js` and
  `lockstyles.js` the lyric styles, `karaoke.js` karaoke mode, `contrast.js` the cover
  brightness map that keeps lyrics readable, `editor.js` the lyrics editor, `recorder.js` the reel
  recorder). `src/glow/` is a transparent, click-through window per screen that draws the
  edge glow.
- The glow listens to the system audio level (Windows loopback) to pulse on the beat.
  Nothing is recorded or sent anywhere unless you press R, and then it's saved on your PC.

## Limits

- Lyrics depend on LRCLIB having the song (or you adding them with Ctrl+E).
- YouTube videos are matched from the video title ("Artist - Song (Official Video)"),
  so oddly named uploads may not get lyrics or a real cover.
- Hindi in English letters is spelled by rules (src/shared/translit.js), so it won't
  always match how a lyric site writes it.
- The depth effect needs people in the cover; covers with only objects or text keep the
  plain clock.
- Pressing Win+L yourself goes straight to Windows' lock screen, which no app can draw
  on. Let the screensaver start on its own, or turn on the lock-screen cover.

## For developers

- Run from source: `npm install`, then `npm start` (or double-click **Start Afterglow.bat**).
- Build the installer: `npm run dist` writes `dist\Afterglow-Setup-<version>.exe`.
  If electron-builder fails extracting `winCodeSign` ("Cannot create symbolic link"),
  extract that archive once by hand with its bundled 7za into
  `%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\winCodeSign-2.6.0` (the macOS
  link errors are harmless), or turn on Windows Developer Mode, then build again.
- Dev checks: `AFTERGLOW_SNAP=<folder> npm start` saves screenshots of the windows.
  Add one of `AFTERGLOW_SNAP_LOCK=1` (lock-screen styles), `AFTERGLOW_SNAP_LYRICS=1`
  (meanings + editor), `AFTERGLOW_SNAP_KARAOKE=1` (karaoke + readability), `AFTERGLOW_SNAP_REC=1` (records a short reel) or
  `AFTERGLOW_SS_PREVIEW=1 AFTERGLOW_NO_LOCK=1` (screensaver without locking).
  `AFTERGLOW_WINLOCK_DRY=1` makes the lock-screen picture without setting it;
  `AFTERGLOW_WINLOCK_STOP_MS` shortens the wait before the old picture comes back;
  `AFTERGLOW_SNAP_QUIT=<ms>` quits after that long (tests the restore on quit);
  `AFTERGLOW_REMOTE_HOST=127.0.0.1` keeps the phone server on this PC only.
