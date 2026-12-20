import type { AiTestResult, ErrorCode, ToolCall } from '@shared/types'

export interface WireMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[]
  tool_call_id?: string
}
export interface WireTool { type: 'function'; function: { name: string; description: string; parameters: unknown } }

export interface ChatRequest {
  messages: WireMessage[]
  tools?: WireTool[]
  temperature: number
  maxTokens: number
  signal: AbortSignal
}
export type StreamEvent =
  | { type: 'text'; text: string }
  | { type: 'tool_calls'; calls: ToolCall[] }
  | { type: 'finish'; reason: string }

export class ProviderError extends Error {
  constructor(public code: ErrorCode, message: string, public hint?: string, public retryAfterMs?: number) {
    super(message)
  }
}

/** Anything that can serve Juno's brain. Add providers by implementing this and registering in providers.ts. */
export interface LLMProvider {
  readonly id: string
  stream(req: ChatRequest): AsyncGenerator<StreamEvent>
  test(): Promise<AiTestResult>
}
