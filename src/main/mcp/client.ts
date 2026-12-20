import { spawn, type ChildProcess } from 'node:child_process'

export interface McpTool { name: string; description?: string; inputSchema?: Record<string, unknown> }
type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }

/**
 * Minimal Model Context Protocol client over stdio (newline-delimited JSON-RPC 2.0).
 * Only tools are used: Juno does not offer sampling or roots, so it answers those requests with "method not found".
 */
export class McpClient {
  private proc: ChildProcess | null = null
  private buf = ''
  private id = 0
  private pending = new Map<number, Pending>()
  stderr = ''
  onToolsChanged: () => void = () => {}
  onExit: (why: string) => void = () => {}
  private command: string
  private args: string[]
  private env: Record<string, string>

  constructor(command: string, args: string[], env: Record<string, string> = {}) { this.command = command; this.args = args; this.env = env }

  async start(timeoutMs = 30_000): Promise<void> {
    // shortcut: on Windows npx/uvx are .cmd files, which Node only runs through the shell; arguments with spaces then need quoting by the user.
    const p = spawn(this.command, this.args, { env: { ...process.env, ...this.env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: process.platform === 'win32' })
    this.proc = p
    p.stdout!.setEncoding('utf8').on('data', (d: string) => this.read(d))
    p.stderr!.setEncoding('utf8').on('data', (d: string) => { this.stderr = (this.stderr + d).slice(-4000) })
    const died = new Promise<never>((_, rej) => {
      p.once('error', (e) => rej(new Error(`Could not start “${this.command}”: ${e.message}`)))
      p.once('exit', (code) => { const why = `exited (code ${code})${this.stderr ? `: ${this.stderr.trim().split('\n').pop()}` : ''}`; this.failAll(why); this.onExit(why); rej(new Error(`The server ${why}`)) })
    })
    died.catch(() => {})
    await Promise.race([this.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'juno', version: '1' } }, timeoutMs), died])
    this.notify('notifications/initialized')
  }

  async listTools(): Promise<McpTool[]> {
    const out: McpTool[] = []
    let cursor: string | undefined
    do {
      const r = (await this.request('tools/list', cursor ? { cursor } : {})) as { tools?: McpTool[]; nextCursor?: string }
      out.push(...(r.tools ?? [])); cursor = r.nextCursor
    } while (cursor && out.length < 500)
    return out
  }

  /** Text of the result; non-text parts are summarised so binary data never reaches the model. */
  async callTool(name: string, args: unknown, signal?: AbortSignal): Promise<{ text: string; isError: boolean }> {
    const r = (await this.request('tools/call', { name, arguments: args ?? {} }, 120_000, signal)) as { content?: { type: string; text?: string }[]; structuredContent?: unknown; isError?: boolean }
    const text = (r.content ?? []).map((c) => (c.type === 'text' ? c.text ?? '' : `[${c.type} omitted]`)).join('\n') || (r.structuredContent ? JSON.stringify(r.structuredContent) : '')
    return { text: text.slice(0, 20_000), isError: !!r.isError }
  }

  stop(): void { this.failAll('stopped'); this.proc?.kill(); this.proc = null }

  private request(method: string, params: unknown, timeoutMs = 60_000, signal?: AbortSignal): Promise<unknown> {
    if (!this.proc?.stdin?.writable) return Promise.reject(new Error('The server is not running.'))
    const id = ++this.id
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`${method} timed out`)) }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      signal?.addEventListener('abort', () => { if (this.pending.delete(id)) { clearTimeout(timer); this.notify('notifications/cancelled', { requestId: id }); reject(new Error('Cancelled')) } }, { once: true })
      this.send({ jsonrpc: '2.0', id, method, params })
    })
  }
  private notify(method: string, params?: unknown): void { this.send({ jsonrpc: '2.0', method, ...(params ? { params } : {}) }) }
  private send(m: unknown): void { this.proc?.stdin?.write(`${JSON.stringify(m)}\n`) }
  private failAll(why: string): void { for (const [, p] of this.pending) { clearTimeout(p.timer); p.reject(new Error(`The server ${why}`)) } this.pending.clear() }

  private read(chunk: string): void {
    this.buf += chunk
    let nl: number
    while ((nl = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, nl).trim(); this.buf = this.buf.slice(nl + 1)
      if (!line) continue
      let m: { id?: number | string; method?: string; result?: unknown; error?: { message?: string } }
      try { m = JSON.parse(line) } catch { continue } // servers sometimes log to stdout
      if (m.method && m.id !== undefined) this.send(m.method === 'ping' ? { jsonrpc: '2.0', id: m.id, result: {} } : { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Not supported by Juno' } })
      else if (m.method === 'notifications/tools/list_changed') this.onToolsChanged()
      else if (typeof m.id === 'number' && this.pending.has(m.id)) {
        const p = this.pending.get(m.id)!; this.pending.delete(m.id); clearTimeout(p.timer)
        m.error ? p.reject(new Error(m.error.message ?? 'Server error')) : p.resolve(m.result)
      }
    }
  }
}

/** Tool names the model sees: letters, digits, _ and -, at most 64 characters. */
export const mcpToolName = (server: string, tool: string) => `mcp_${server}_${tool}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64)
