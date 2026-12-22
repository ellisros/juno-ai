First public build of Juno: a spherical AI desktop companion.

## What's in it
- Animated 3D sphere with idle, listening, thinking, speaking, working and error states. While it speaks, the sphere follows the real audio.
- Natural on-device voice (Kokoro neural TTS, 10 voices) with system-voice fallback; interruptible.
- Local speech recognition (Whisper) with a visible mic indicator; optional wake word.
- Chat with DeepSeek Flash through the Architect Inference API (default `deepseek-v4.1-flash-1017`), streaming, multiple saved conversations.
- Memory you control, and a permissioned computer-control tool system (every action confirmed or allowed by you, with a history).
- Full window, compact window, floating sphere, tray and a global shortcut (Ctrl/Cmd+Alt+J).

## New in 0.5.0
- **Proper Windows installer** (`Juno-Setup-x.y.z.exe`, installs per user, Start menu + desktop shortcut). The zip is still there if you prefer it.
- **Automatic updates** on Windows and Linux (AppImage): Juno checks GitHub for new releases, downloads in the background and installs on restart. Settings → Application → Updates shows the status and a "Check now" button. On macOS it tells you when a new version is out (unsigned apps can't self-update there).
- **First-run setup on the home screen**: paste your Architect key, Juno tests the connection and you're talking.
- **Crash safety net**: if the window ever hits an error you get a "Reload Juno" screen instead of a blank window. Chats and settings are never lost.

## New in 0.4.0
- **A friendly new look**: Juno has eyes now. They follow your cursor, blink, glance around while thinking, go wide when listening, turn into happy ^ ^ while talking, and droop if something goes wrong. Click the sphere to talk.
- **Home screen shows what Juno can do right now**, and where to switch on anything that isn't set up yet.
- **Plug-ins (MCP)**: add GitHub, Notion, Slack, Google Drive, databases or any MCP server in Settings → Plug-ins and Juno can use its tools. Keys are stored encrypted; plug-in tools ask before running until you allow them.
- **Spotify without setup**: if Spotify isn't connected, Juno opens the search in the Spotify app and uses media keys for play/pause/skip.
- Settings → Computer groups the 50+ tools by area.

## New in 0.3.0
- **Files**: make folders, move/rename, copy, add to text files, search inside files, download files to Downloads (never overwrites, never downloads programs, private addresses blocked). All ask first.
- **Notes and to-dos**: "take a note" saves markdown in Documents/Juno Notes (works with Obsidian); a to-do list you can add to, tick off and read back.
- **Reminders that survive restarts**, plus list and cancel.
- **Email, calendar, maps, video**: email *drafts* in your mail app (Juno never sends), calendar events open in your calendar app to confirm, directions in the browser, "play X on YouTube".
- **Answers**: news headlines, currency conversion, crypto prices, dictionary, Wikipedia summaries, time in any time zone.
- **Computer**: battery/memory/disk status, dark mode, brightness, lock screen, open a Settings page, politely close an app.

## New in 0.2.0
- **Spotify**: play songs, albums, artists and playlists by name, pause/skip/volume/shuffle/queue, like the current song. Settings → Connections (needs Spotify Premium and your own free Spotify developer Client ID; no secret is stored).
- **Smart lights**: finds WiZ bulbs on your Wi-Fi automatically, plus Philips Hue (pair with the bridge button) and anything in Home Assistant. Ask for on/off, brightness, colours, warm/cool, "which one is that?" (it blinks it) and rename lights.
- **Home Assistant**: thermostats, plugs, blinds, fans, TVs, scenes. Always asks before acting; locks, alarms and scripts are deliberately unreachable.
- **Browser**: "search cats on Firefox", YouTube, Maps, Amazon and more, in Firefox, Chrome, Edge, Brave or your default browser.
- **Web**: web search, reading pages (private networks are blocked), weather.
- **System**: volume, mute and media keys, reminders/timers, open files and folders, read the clipboard (asks first).
- **Faster voice**: the voice model is warmed up when it loads, uses more CPU threads, and Juno starts speaking from the first clause instead of waiting for a full sentence.

## New in 0.1.1
- Opening apps now works properly: Juno reads your installed apps (Start menu on Windows), matches what you said ("notes" finds Sticky Notes) and asks if it is unclear, instead of triggering a Windows error box.

- Juno now uses the newer DeepSeek V4.1 Flash by default (existing installs are upgraded automatically).

## Set up
1. Install (below) and open Juno. Paste your Architect API key on the home screen and press **Connect**.
2. First time you talk to it, it downloads the voice (~90 MB) and speech (~40 MB) models once.

## Please read: pre-release
- These builds are **unsigned**. macOS: right-click → Open. Windows: SmartScreen → More info → Run anyway. Linux: `chmod +x` the AppImage.
- Everything was type-checked, unit-tested, and the AI connection, the voice pipeline and the UI were exercised against the real services and in a browser. **The packaged desktop app itself has not been launched on a real machine yet**, so expect rough edges (window management, tray, global shortcut, mic permission prompts). Please report anything odd.
- Neural voice speed depends on your CPU. If it is slower than real time Juno switches to your system voice and tells you.
- Architect only routes to providers that don't keep your data unless you turn on *Provider data retention* in Settings → AI.

| Platform | File |
|---|---|
| Windows (x64) | `Juno-0.1.1-win-x64.zip` (unzip, run `Juno.exe`) |
| macOS Apple silicon | `Juno-0.1.1-mac-arm64.zip` |
| macOS Intel | `Juno-0.1.1-mac-x64.zip` |
| Linux | `Juno-0.1.1-linux-x86_64.AppImage` or `Juno-0.1.1-linux-x64.tar.gz` |
