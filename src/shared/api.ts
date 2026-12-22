import type {
  ActionRecord, AiStatus, AiTestResult, AppInfo, ChatEvent, ConfirmDecision, Conversation,
  ConversationMeta, DeepPartial, IntegrationStatus, LightInfo, McpServerStatus, UpdateStatus, Memory, MemoryCategory, Settings, ToolInfo, WindowMode
} from './types'

/** The only surface the renderer can use to reach the main process. */
export interface JunoApi {
  app: { info(): Promise<AppInfo>; requestMic(): Promise<string> }
  settings: { get(): Promise<Settings>; update(patch: DeepPartial<Settings>): Promise<Settings>; onChange(cb: (s: Settings) => void): () => void }
  ai: {
    status(): Promise<AiStatus>
    saveKey(key: string): Promise<AiStatus>
    clearKey(): Promise<AiStatus>
    test(): Promise<AiTestResult>
  }
  chat: {
    list(): Promise<ConversationMeta[]>
    get(id: string): Promise<Conversation | null>
    create(): Promise<Conversation>
    remove(id: string): Promise<void>
    rename(id: string, title: string): Promise<void>
    send(conversationId: string, text: string, via: 'voice' | 'text'): Promise<void>
    cancel(conversationId: string): Promise<void>
    onEvent(cb: (e: ChatEvent) => void): () => void
    onListChange(cb: () => void): () => void
  }
  memory: {
    list(): Promise<Memory[]>
    add(text: string, category: MemoryCategory): Promise<Memory>
    update(id: string, text: string, category: MemoryCategory): Promise<Memory | null>
    remove(id: string): Promise<void>
    clear(): Promise<void>
    onChange(cb: () => void): () => void
  }
  hands: {
    tools(): Promise<ToolInfo[]>
    setPermission(tool: string, permission: 'allow' | 'ask' | 'deny'): Promise<void>
    history(): Promise<ActionRecord[]>
    clearHistory(): Promise<void>
    confirm(id: string, decision: ConfirmDecision): Promise<void>
    addFolder(): Promise<string | null>
  }
  integrations: {
    status(): Promise<IntegrationStatus>
    spotifyConnect(): Promise<IntegrationStatus>
    spotifyDisconnect(): Promise<IntegrationStatus>
    hueFind(): Promise<string[]>
    huePair(ip: string): Promise<IntegrationStatus>
    hueForget(): Promise<IntegrationStatus>
    haSaveToken(url: string, token: string): Promise<IntegrationStatus>
    haForget(): Promise<IntegrationStatus>
    scanLights(): Promise<LightInfo[]>
  }
  mcp: { status(): Promise<McpServerStatus[]>; restart(name: string): Promise<void>; setEnv(name: string, text: string): Promise<void>; onChange(cb: () => void): () => void }
  updates: { status(): Promise<UpdateStatus>; check(): Promise<UpdateStatus>; install(): Promise<void>; onChange(cb: () => void): () => void }
  window: {
    setMode(mode: WindowMode): Promise<void>
    minimize(): void
    close(): void
    summon(): void
    onMode(cb: (m: WindowMode) => void): () => void
    onSummon(cb: () => void): () => void
  }
}
declare global { interface Window { juno: JunoApi } }
