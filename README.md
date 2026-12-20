# Juno

A spherical AI companion for your desktop. The sphere is Juno, DeepSeek Flash (via the Architect Inference API) is its brain, and a small set of validated tools are its hands.

## Run it

```bash
npm install
cp .env.example .env     # optional: prefill API settings
npm run dev              # development
npm run build && npm start   # production build
```

Needs Node 20+. On Linux you may need `--no-sandbox` if your system restricts user namespaces.

## Connecting Architect (required before Juno can think)

Defaults (verified live against the router): base URL `https://router.inference.ai.exchange/v1` and model `deepseek-v4.1-flash-1017`, which resolves to `deepseek-ai/DeepSeek-V4.1-Flash-1017`. Other flash ids it lists: `deepseek-v4.1-flash` (unpinned alias), `deepseek-v4-flash-0731`, `deepseek-v4-flash`. `architect.free` is a different model and is not used.

Add your **API key** in **Settings → AI** (stored encrypted in the OS keychain, main process only), or set `JUNO_ARCHITECT_API_KEY`.

**Provider data retention** defaults to *Strict*: Architect only routes to providers that promise not to keep your conversations. Some models (e.g. plain `deepseek-v4-flash`) have only providers that may keep data; Juno tells you and lets you opt in explicitly.

Then press **Test connection**. It checks the model against the provider's model list. If the id is missing, Juno says so and lists what is offered. It never switches models or providers. `JUNO_ARCHITECT_BASE_URL`, `JUNO_ARCHITECT_MODEL`, `JUNO_ARCHITECT_API_KEY` work as defaults.

If Architect's API is not OpenAI-compatible, add a provider in `src/main/brain/` implementing `LLMProvider` and register it in `providers.ts`.

## Architecture

| System | Where | Notes |
|---|---|---|
| Brain | `src/main/brain` | Provider interface, streaming client (retry, timeout, rate-limit handling), agent loop, persona |
| Memory | `src/main/memory` | User-controlled notes, keyword + recency retrieval, encrypted at rest when the OS allows |
| Hands | `src/main/hands` | Tool registry: zod-validated args, per-tool permissions, confirmation flow, action history, path guard |
| Voice | `src/renderer/src/voice` | Mic + VAD, local Whisper (transformers.js), system TTS, barge-in, wake word |
| Character | `src/renderer/src/orb` | Shader sphere with idle / listening / thinking / speaking / working / error states |
| Interface | `src/renderer/src` | Centre view, full thread, settings, memory manager |

Electron over Tauri: the tool layer (process launch, trash, clipboard, tray, global shortcut, keychain) is first-class in Node and the whole app stays TypeScript.

## Safety model

- The renderer is sandboxed with no Node access; the API key never leaves the main process.
- The model can only call registered tools. There is no shell tool. Arguments are validated before anything runs.
- Anything that reads or writes your data asks first; deleting (move to trash) always asks and cannot be set to "allow". Every action is logged in Settings → Computer.
- File tools are limited to Documents, Downloads, Desktop and folders you add; credential/key files are always blocked; symlinks are resolved.
- The mic is only open while the "Mic is on" notice is visible. Audio is transcribed on-device and never stored or sent. The first use downloads the Whisper model (~40 MB) from Hugging Face.

## Integrations (Settings → Connections)
| What | How it works | You provide |
|---|---|---|
| Spotify | Web API, PKCE sign-in on `http://127.0.0.1:43817/callback`; tokens in the OS keychain | A free developer app's Client ID, Spotify Premium |
| WiZ lights | UDP broadcast on the LAN (port 38899) | "Allow local communication" in the WiZ app |
| Philips Hue | Local bridge API v1; paired with the bridge button | Nothing else |
| Home Assistant | REST API with a long-lived token | Address + token |
| Notes, to-dos, reminders | Markdown files in Documents/Juno Notes; to-dos and reminders stored on this computer | Nothing |
| News, currency, crypto, dictionary, Wikipedia | Google News RSS, Frankfurter (ECB), CoinGecko, dictionaryapi.dev, Wikipedia | Nothing |
| Web search / pages / weather | DuckDuckGo (Wikipedia fallback), Open-Meteo; pages are fetched in the main process with private addresses blocked | Nothing |

Every integration is a tool in the same registry as the rest: validated arguments, per-tool permissions in Settings → Computer, and an action history. There is still no arbitrary command execution.

## Plug-ins (MCP)
Settings → Plug-ins runs any [Model Context Protocol](https://modelcontextprotocol.io) server over stdio (for example `npx -y @modelcontextprotocol/server-github`). Its tools join the registry as `mcp_<name>_<tool>`, ask before running by default, and appear in Settings → Computer. Environment keys are kept in the encrypted vault. Only you can add a server: the AI cannot change settings. Remote (HTTP) servers are not supported yet.

## Known limits
- Email and calendar are drafts and files you confirm yourself; Juno can't read your inbox or calendar (that needs its own OAuth app per provider). Not built: messaging, purchases; LIFX, Tuya and Govee directly (use Home Assistant); Spotify without Premium.
- Web search scrapes DuckDuckGo's HTML page, so it can break if they change it (it then falls back to Wikipedia).

- Spoken replies use the OS voices (Chromium `speechSynthesis`); quality depends on what is installed. The sphere pulses on word boundaries because the API exposes no audio level.
- Wake word works by transcribing short clips locally, so it costs CPU and only runs in the full window.
- `open_app` is tuned for macOS/Windows; Linux uses `gtk-launch`.
- No installer config yet (electron-builder); run from source.
- Tests: `npm test` (unit), `node tests/e2e.cjs` (real Electron against a mock endpoint; needs a display or `xvfb-run`).
