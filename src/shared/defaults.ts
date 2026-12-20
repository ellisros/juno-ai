import type { Settings } from './types'

export const DEFAULT_SETTINGS: Settings = {
  // Architect's router, and the DeepSeek Flash id it lists (resolves to deepseek-ai/DeepSeek-V4.1-Flash-1017).
  // retention 'none' only uses providers that promise not to keep your conversations.
  ai: { provider: 'architect', baseUrl: 'https://router.inference.ai.exchange/v1', model: 'deepseek-v4.1-flash-1017', retention: 'none', temperature: 0.7, maxTokens: 1500, timeoutSec: 45 },
  persona: { tone: 'balanced', custom: '' },
  voice: {
    autoSpeak: true, engine: 'neural', neuralVoice: 'af_heart', voiceURI: '', rate: 1, pitch: 1, micDeviceId: '', silenceMs: 900, bargeIn: true,
    handsFree: false, sttModel: 'tiny.en', wakeWord: { enabled: false, phrase: 'hey juno' }
  },
  memory: { enabled: true, saveMode: 'ask', maxInContext: 8 },
  hands: { enabled: true, permissions: {}, allowedApps: [], folders: [] },
  appearance: { theme: 'void', motion: 'system', orbGlow: 0.7, showTimestamps: false },
  mcp: { servers: [] },
  integrations: { spotify: { clientId: '' }, hue: { bridgeIp: '' }, homeAssistant: { url: '' } },
  app: { launchAtLogin: false, closeToTray: true, startMode: 'full', floatOpacity: 1, hotkey: 'CommandOrControl+Alt+J' }
}
