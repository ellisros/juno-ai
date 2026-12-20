import type { Settings } from './types'

export const DEFAULT_SETTINGS: Settings = {
  // baseUrl/model are intentionally empty: they must come from the Architect docs/dashboard,
  // never from a guess. See README "Connecting Architect".
  ai: { provider: 'architect', baseUrl: '', model: '', temperature: 0.7, maxTokens: 1500, timeoutSec: 45 },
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
