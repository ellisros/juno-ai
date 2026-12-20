First public build of Juno: a spherical AI desktop companion.

## What's in it
- Animated 3D sphere with idle, listening, thinking, speaking, working and error states. While it speaks, the sphere follows the real audio.
- Natural on-device voice (Kokoro neural TTS, 10 voices) with system-voice fallback; interruptible.
- Local speech recognition (Whisper) with a visible mic indicator; optional wake word.
- Chat with DeepSeek Flash through the Architect Inference API (default `deepseek-v4.1-flash-1017`), streaming, multiple saved conversations.
- Memory you control, and a permissioned computer-control tool system (every action confirmed or allowed by you, with a history).
- Full window, compact window, floating sphere, tray and a global shortcut (Ctrl/Cmd+Alt+J).

## New in 0.1.1
- Opening apps now works properly: Juno reads your installed apps (Start menu on Windows), matches what you said ("notes" finds Sticky Notes) and asks if it is unclear, instead of triggering a Windows error box.

- Juno now uses the newer DeepSeek V4.1 Flash by default (existing installs are upgraded automatically).

## Set up
1. Install (below), open Juno, go to **Settings → AI**, paste your Architect API key and press **Test connection**.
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
