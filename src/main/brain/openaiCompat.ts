import type { AiTestResult } from '@shared/types'
import { ProviderError, type ChatRequest, type LLMProvider, type StreamEvent } from './provider'
import { SSEParser, ToolCallAccumulator } from './sse'

export interface ProviderConfig { baseUrl: string; model: string; apiKey: string | null; timeoutMs: number; retentionAllowed?: boolean }

const RETRYABLE = new Set([429, 502, 503, 504])
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((res, rej) => {
    const t = setTimeout(res, ms)
    signal.addEventListener('abort', () => { clearTimeout(t); rej(new ProviderError('aborted', 'Cancelled')) }, { once: true })
  })

export function mapHttpError(status: number, body: string, retryAfterMs?: number): ProviderError {
  const detail = body.slice(0, 300).replace(/\s+/g, ' ').trim()
  if (/no_eligible_offer/.test(body) && /retention/.test(body))
    return new ProviderError('model_unavailable', 'No provider for this model promises to keep your conversations private.',
      'To use it anyway, set Provider data retention to “Allow” in Settings → AI. Providers may then keep what you send.')
  if (status === 401 || status === 403)
    return new ProviderError('auth', 'The API key was rejected.', 'Check the key in Settings → AI.')
  if (status === 404 || /model.*(not found|does not exist|unavailable)/i.test(detail))
    return new ProviderError('model_unavailable', `The model is not available on this endpoint. ${detail}`,
      'Juno will not switch models on its own. Check the model id in Settings → AI.')
  if (status === 429) return new ProviderError('rate_limit', 'Rate limit reached.', 'Wait a moment and try again.', retryAfterMs)
  if (status >= 500) return new ProviderError('server', `The provider had a problem (HTTP ${status}).`, 'Try again shortly.', retryAfterMs)
  return new ProviderError('bad_request', `The provider rejected the request (HTTP ${status}). ${detail}`)
}

/** Chat-completions client for any OpenAI-compatible endpoint (which is how Architect is addressed). */
export class OpenAICompatProvider implements LLMProvider {
  readonly id = 'architect'
  constructor(private cfg: () => ProviderConfig) {}

  private endpoint(path: string): string {
    const c = this.cfg()
    if (!c.baseUrl) throw new ProviderError('not_configured', 'No API base URL is set.', 'Open Settings → AI and enter the Architect base URL.')
    if (!c.apiKey) throw new ProviderError('not_configured', 'No API key is set.', 'Open Settings → AI and add your Architect API key.')
    if (!c.model) throw new ProviderError('not_configured', 'No model id is set.', 'Open Settings → AI and enter the DeepSeek Flash model id from Architect.')
    let u: URL
    try { u = new URL(c.baseUrl) } catch { throw new ProviderError('not_configured', 'The base URL is not a valid URL.') }
    if (u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname))
      throw new ProviderError('not_configured', 'The base URL must use https.', 'The API key would otherwise be sent unencrypted.')
    return `${c.baseUrl.replace(/\/+$/, '')}${path}`
  }

  async *stream(req: ChatRequest): AsyncGenerator<StreamEvent> {
    const c = this.cfg()
    const url = this.endpoint('/chat/completions')
    const body = JSON.stringify({
      model: c.model, messages: req.messages, stream: true,
      temperature: req.temperature, max_tokens: req.maxTokens,
      ...(req.tools?.length ? { tools: req.tools, tool_choice: 'auto' } : {})
    })

    for (let attempt = 0; ; attempt++) {
      const ctl = new AbortController()
      const onAbort = () => ctl.abort('user')
      req.signal.addEventListener('abort', onAbort, { once: true })
      let timedOut = false
      let timer = setTimeout(() => { timedOut = true; ctl.abort('timeout') }, c.timeoutMs)
      const bump = () => { clearTimeout(timer); timer = setTimeout(() => { timedOut = true; ctl.abort('timeout') }, c.timeoutMs) }
      let yielded = false
      try {
        const res = await fetch(url, {
          method: 'POST', signal: ctl.signal, body,
          headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', Authorization: `Bearer ${c.apiKey}`, ...(c.retentionAllowed ? { 'x-architect-retention': 'allowed' } : {}) }
        })
        if (!res.ok) {
          const ra = Number(res.headers.get('retry-after'))
          throw mapHttpError(res.status, await res.text().catch(() => ''), ra > 0 ? ra * 1000 : undefined)
        }
        if (!res.body) throw new ProviderError('server', 'The provider returned an empty response.')

        const parser = new SSEParser(), acc = new ToolCallAccumulator(), dec = new TextDecoder()
        let reason = 'stop'
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          bump()
          for (const data of parser.push(dec.decode(chunk, { stream: true }))) {
            if (data === '[DONE]') continue
            let j: { choices?: { delta?: { content?: string; tool_calls?: never[] }; finish_reason?: string }[]; error?: { message?: string } }
            try { j = JSON.parse(data) } catch { continue }
            if (j.error) throw new ProviderError('server', j.error.message ?? 'The provider reported an error.')
            const ch = j.choices?.[0]
            if (!ch) continue
            if (ch.delta?.content) { yielded = true; yield { type: 'text', text: ch.delta.content } }
            if (ch.delta?.tool_calls) { yielded = true; acc.add(ch.delta.tool_calls) }
            if (ch.finish_reason) reason = ch.finish_reason
          }
        }
        const calls = acc.result()
        if (calls.length) yield { type: 'tool_calls', calls }
        yield { type: 'finish', reason }
        return
      } catch (err) {
        const e = this.normalise(err, timedOut, req.signal.aborted)
        const retry = !yielded && attempt < 3 && !req.signal.aborted && (e.code === 'rate_limit' || e.code === 'server' || e.code === 'network' || e.code === 'timeout')
        if (!retry) throw e
        await sleep(Math.min(e.retryAfterMs ?? 1000 * 2 ** attempt, 20000), req.signal)
      } finally {
        clearTimeout(timer)
        req.signal.removeEventListener('abort', onAbort)
      }
    }
  }

  private normalise(err: unknown, timedOut: boolean, userAborted: boolean): ProviderError {
    if (err instanceof ProviderError) return err
    if (userAborted) return new ProviderError('aborted', 'Cancelled')
    if (timedOut) return new ProviderError('timeout', 'The provider took too long to respond.', 'Try again, or raise the timeout in Settings → AI.')
    return new ProviderError('network', 'Could not reach the provider.', 'Check your internet connection and the base URL in Settings → AI.')
  }

  /** Verifies the configured model is really offered. It never swaps in another one. */
  async test(): Promise<AiTestResult> {
    const c = this.cfg()
    try {
      const url = this.endpoint('/models')
      const res = await fetch(url, { headers: { Authorization: `Bearer ${c.apiKey}` }, signal: AbortSignal.timeout(c.timeoutMs) })
      if (res.status === 401 || res.status === 403) return { ok: false, message: 'Connected, but the API key was rejected.' }
      if (res.ok) {
        const j = (await res.json().catch(() => null)) as { data?: { id?: string; auto?: { models?: string[] } }[] } | null
        // Standard servers list {id}; Architect's router nests ids under auto.models.
        const ids = (j?.data ?? []).flatMap((m) => (m.id ? [m.id] : m.auto?.models ?? []))
        if (ids.length) {
          if (ids.includes(c.model)) return { ok: true, message: `Connected. “${c.model}” is available.` }
          const flash = ids.filter((id) => /flash/i.test(id) && /deepseek/i.test(id))
          return {
            ok: false, availableModels: flash.length ? flash : ids.slice(0, 20),
            message: `Connected, but “${c.model}” is not in the provider's model list. Juno will not substitute another model.`,
            detail: flash.length ? 'DeepSeek Flash ids offered are listed below.' : 'No DeepSeek Flash id was found in the list.'
          }
        }
      }
      // No usable /models route: prove the model works with a 1-token completion instead.
      const probe = await fetch(this.endpoint('/chat/completions'), {
        method: 'POST', signal: AbortSignal.timeout(c.timeoutMs),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.apiKey}`, ...(c.retentionAllowed ? { 'x-architect-retention': 'allowed' } : {}) },
        body: JSON.stringify({ model: c.model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 1 })
      })
      if (probe.ok) return { ok: true, message: `Connected. “${c.model}” answered a test request.` }
      const e = mapHttpError(probe.status, await probe.text().catch(() => ''))
      return { ok: false, message: e.message, detail: e.hint }
    } catch (err) {
      if (err instanceof ProviderError) return { ok: false, message: err.message, detail: err.hint }
      return { ok: false, message: 'Could not reach the provider.', detail: 'Check your connection and base URL.' }
    }
  }
}
