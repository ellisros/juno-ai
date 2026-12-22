export type JunoState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'working' | 'error'

export interface ToolCall { id: string; name: string; arguments: string }

export interface Message {
  id: string
  role: 'user' | 'assistant' | 'tool'
  content: string
  createdAt: number
  via?: 'voice' | 'text'
  toolCalls?: ToolCall[]
  toolCallId?: string
  toolName?: string
  /** Human-readable one-liner for tool messages ("Opened Spotify"). */
  toolSummary?: string
  toolOk?: boolean
}

export interface Conversation {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messages: Message[]
}
export interface ConversationMeta { id: string; title: string; updatedAt: number; messageCount: number }

export type MemoryCategory = 'profile' | 'preference' | 'project' | 'app' | 'instruction' | 'other'
export interface Memory {
  id: string
  text: string
  category: MemoryCategory
  source: 'user' | 'juno'
  createdAt: number
  updatedAt: number
}

export type ToolRisk = 'safe' | 'sensitive' | 'destructive'
export type Permission = 'allow' | 'ask' | 'deny'
export interface ToolInfo {
  name: string
  description: string
  risk: ToolRisk
  permission: Permission
  /** Destructive tools always ask; their permission can only be ask/deny. */
  locked: boolean
}
export interface ActionRecord {
  id: string
  at: number
  tool: string
  summary: string
  status: 'ok' | 'error' | 'denied'
  detail?: string
  durationMs: number
}
export interface ConfirmRequest {
  id: string
  tool: string
  risk: ToolRisk
  summary: string
  alwaysLabel?: string
}
export type ConfirmDecision = 'allow' | 'always' | 'deny'

export type ErrorCode =
  | 'not_configured' | 'auth' | 'rate_limit' | 'timeout' | 'network'
  | 'model_unavailable' | 'server' | 'bad_request' | 'aborted' | 'unknown'

export type ChatEventBody =
  | { type: 'message'; message: Message }
  | { type: 'start'; messageId: string }
  | { type: 'delta'; messageId: string; text: string }
  | { type: 'tool_start'; callId: string; tool: string; summary: string }
  | { type: 'tool_confirm'; confirm: ConfirmRequest }
  | { type: 'tool_end'; callId: string; ok: boolean; summary: string }
  | { type: 'title'; title: string }
  | { type: 'memory_changed' }
  | { type: 'done' }
  | { type: 'error'; code: ErrorCode; message: string; hint?: string }
export type ChatEvent = ChatEventBody & { conversationId: string; originId: number }

export interface Settings {
  ai: { provider: 'architect'; baseUrl: string; model: string; retention: 'none' | 'allowed'; temperature: number; maxTokens: number; timeoutSec: number }
  persona: { tone: 'balanced' | 'playful' | 'concise'; custom: string }
  voice: {
    autoSpeak: boolean; engine: 'neural' | 'system'; neuralVoice: string; voiceURI: string; rate: number; pitch: number
    micDeviceId: string; silenceMs: number; bargeIn: boolean; handsFree: boolean
    sttModel: 'tiny.en' | 'base.en'
    wakeWord: { enabled: boolean; phrase: string }
  }
  memory: { enabled: boolean; saveMode: 'ask' | 'auto' | 'off'; maxInContext: number }
  hands: { enabled: boolean; permissions: Record<string, Permission>; allowedApps: string[]; folders: string[] }
  appearance: { theme: 'void' | 'dusk'; motion: 'system' | 'full' | 'reduced'; orbGlow: number; showTimestamps: boolean }
  mcp: { servers: McpServerConfig[] }
  integrations: { spotify: { clientId: string }; hue: { bridgeIp: string }; homeAssistant: { url: string } }
  app: { launchAtLogin: boolean; closeToTray: boolean; startMode: 'full' | 'compact' | 'floating'; floatOpacity: number; hotkey: string }
}
export type DeepPartial<T> = { [K in keyof T]?: T[K] extends Record<string, unknown> ? DeepPartial<T[K]> : T[K] }

export interface AiStatus {
  configured: boolean
  hasKey: boolean
  keySource: 'stored' | 'env' | 'none'
  secureStorage: boolean
  baseUrl: string
  model: string
}
export interface AiTestResult { ok: boolean; message: string; detail?: string; availableModels?: string[] }

export type WindowMode = 'full' | 'compact' | 'floating'
export interface AppInfo { version: string; platform: string; originId: number; mode: WindowMode; micAccess: string }

export interface IntegrationStatus {
  spotify: { clientId: boolean; connected: boolean; redirectUri: string }
  hue: { bridgeIp: string; paired: boolean }
  homeAssistant: { url: string; hasToken: boolean }
}
export interface LightInfo { id: string; name: string; backend: 'wiz' | 'hue' | 'ha'; on?: boolean; brightness?: number }

export interface McpServerConfig { name: string; command: string; args: string[]; enabled: boolean }
export interface McpServerStatus { name: string; state: 'off' | 'starting' | 'ready' | 'error'; tools: number; error?: string; hasEnv: boolean }

export interface UpdateStatus { state: 'idle' | 'unsupported' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error'; version?: string; percent?: number; error?: string }
