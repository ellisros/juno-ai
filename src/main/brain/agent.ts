import { randomUUID } from 'node:crypto'
import type { ChatEventBody, ErrorCode, Message, ToolCall } from '@shared/types'
import { conversations } from '../conversations'
import { hands } from '../hands/registry'
import { memory } from '../memory/memory'
import { settings } from '../settings'
import { requestConfirmation } from './confirmations'
import { buildSystemPrompt } from './persona'
import { ProviderError, type WireMessage } from './provider'
import { getProvider } from './providers'

const MAX_STEPS = 6
const MAX_CONTEXT_CHARS = 28_000

/** Convert stored messages to the wire format, dropping the oldest turns first. Never splits a tool exchange. */
export function toWire(msgs: Message[]): WireMessage[] {
  let size = 0, start = msgs.length
  while (start > 0 && size + msgs[start - 1].content.length < MAX_CONTEXT_CHARS) { start--; size += msgs[start].content.length + 80 }
  while (start < msgs.length && msgs[start].role !== 'user') start++ // begin on a user turn so tool results keep their calls
  return msgs.slice(start).map((m): WireMessage => {
    if (m.role === 'tool') return { role: 'tool', content: m.content, tool_call_id: m.toolCallId }
    if (m.role === 'assistant' && m.toolCalls?.length)
      return { role: 'assistant', content: m.content || null, tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments } })) }
    return { role: m.role, content: m.content }
  })
}

export async function runTurn(opts: {
  conversationId: string
  text: string
  via: 'voice' | 'text'
  emit: (e: ChatEventBody) => void
  signal: AbortSignal
}): Promise<void> {
  const { conversationId: cid, emit, signal } = opts
  const conv = conversations.get(cid)
  if (!conv) return emit({ type: 'error', code: 'unknown', message: 'That conversation no longer exists.' })

  const push = (m: Message) => { conversations.append(cid, m); emit({ type: 'message', message: m }) }
  push({ id: randomUUID(), role: 'user', content: opts.text, createdAt: Date.now(), via: opts.via })
  if (conv.messages.length === 1) {
    const title = opts.text.replace(/\s+/g, ' ').slice(0, 48)
    conversations.rename(cid, title)
    emit({ type: 'title', title })
  }

  const provider = getProvider()
  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const s = settings.get()
      const mems = s.memory.enabled ? memory.relevant(opts.text, s.memory.maxInContext) : []
      const wireTools = hands.wireTools()
      const messages: WireMessage[] = [
        { role: 'system', content: buildSystemPrompt(s, mems, wireTools.map((t) => t.function.name)) },
        ...toWire(conv.messages)
      ]

      const id = randomUUID()
      let text = '', calls: ToolCall[] = []
      emit({ type: 'start', messageId: id })
      for await (const ev of provider.stream({ messages, tools: wireTools, temperature: s.ai.temperature, maxTokens: s.ai.maxTokens, signal })) {
        if (ev.type === 'text') { text += ev.text; emit({ type: 'delta', messageId: id, text: ev.text }) }
        else if (ev.type === 'tool_calls') calls = ev.calls
      }
      const reply: Message = { id, role: 'assistant', content: text, createdAt: Date.now(), ...(calls.length ? { toolCalls: calls } : {}) }
      if (text || calls.length) conversations.append(cid, reply)
      emit({ type: 'message', message: reply })
      if (!calls.length) return emit({ type: 'done' })

      for (const call of calls) {
        if (signal.aborted) throw new ProviderError('aborted', 'Cancelled')
        emit({ type: 'tool_start', callId: call.id, tool: call.name, summary: call.name.replace(/_/g, ' ') })
        const out = await hands.execute(call.name, call.arguments, {
          signal,
          confirm: (req) => requestConfirmation(req, (confirm) => emit({ type: 'tool_confirm', confirm }), signal)
        })
        emit({ type: 'tool_end', callId: call.id, ok: out.ok, summary: out.summary })
        if (call.name === 'remember' || call.name === 'update_memory' || call.name === 'forget') emit({ type: 'memory_changed' })
        push({ id: randomUUID(), role: 'tool', content: out.modelText.slice(0, 8000), createdAt: Date.now(), toolCallId: call.id, toolName: call.name, toolSummary: out.summary, toolOk: out.ok })
      }
    }
    // Ran out of steps: say so rather than looping silently.
    push({ id: randomUUID(), role: 'assistant', content: 'I took a lot of steps on that and stopped to check in. Want me to keep going?', createdAt: Date.now() })
    emit({ type: 'done' })
  } catch (err) {
    if (signal.aborted) return emit({ type: 'done' })
    const e = err instanceof ProviderError ? err : new ProviderError('unknown' as ErrorCode, (err as Error).message || 'Something went wrong.')
    emit({ type: 'error', code: e.code, message: e.message, hint: e.hint })
  }
}
