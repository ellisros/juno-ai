import type { Settings } from './types'

export const DEFAULT_SETTINGS: Settings = {
  // Base URL is Architect's router. The model id is left blank on purpose: it must be the exact
  // DeepSeek Flash id Architect lists (see Settings → AI → Test connection), never a guess.
  ai: { provider: 'architect', baseUrl: 'https://router.inference.ai.exchange/v1', model: '', temperature: 0.7, maxTokens: 1500, timeoutSec: 45 },
  persona: { tone: 'balanced', custom: '' },
  voice: {
    autoSpeak: true, voiceURI: '', rate: 1, pitch: 1, micDeviceId: '', silenceMs: 900, bargeIn: true,
    handsFree: false, sttModel: 'tiny.en', wakeWord: { enabled: false, phrase: 'hey juno' }
  },
  memory: { enabled: true, saveMode: 'ask', maxInContext: 8 },
  hands: { enabled: true, permissions: {}, allowedApps: [], folders: [] },
  appearance: { theme: 'void', motion: 'system', orbGlow: 0.7, showTimestamps: false },
  app: { launchAtLogin: false, closeToTray: true, startMode: 'full', floatOpacity: 1, hotkey: 'CommandOrControl+Alt+J' }
}
