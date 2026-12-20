import { EventEmitter } from 'node:events'
import { z } from 'zod'
import type { McpServerConfig, McpServerStatus } from '@shared/types'
import { registerTool, unregisterTool } from '../hands/registry'
import { vault } from '../secrets'
import { settings } from '../settings'
import { McpClient, mcpToolName } from './client'

interface Running { cfg: McpServerConfig; client: McpClient; status: McpServerStatus; names: string[] }
const running = new Map<string, Running>()
const events = new EventEmitter()
const envKey = (name: string) => `mcp.env.${name}`
const same = (a: McpServerConfig, b: McpServerConfig) => a.command === b.command && a.args.join('\u0000') === b.args.join('\u0000')

/** KEY=value lines → env object. Values are kept in the encrypted vault, never in settings. */
export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line)
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
  }
  return out
}
const envFor = (name: string) => parseEnv(vault.get(envKey(name)) ?? '')

function setStatus(r: Running, patch: Partial<McpServerStatus>): void { Object.assign(r.status, patch); events.emit('change') }

async function registerAll(r: Running): Promise<void> {
  const list = await r.client.listTools()
  r.names.forEach(unregisterTool)
  r.names = []
  for (const t of list) {
    const name = mcpToolName(r.cfg.name, t.name)
    r.names.push(name)
    registerTool({
      name,
      description: `[${r.cfg.name}] ${(t.description ?? t.name).slice(0, 900)}`,
      schema: z.record(z.string(), z.unknown()),
      jsonSchema: { type: 'object', ...(t.inputSchema ?? {}) },
      // Plug-in tools can do anything their server can, so they ask until the user says otherwise.
      risk: 'sensitive', defaultPermission: 'ask',
      describe: (a) => `${r.cfg.name}: ${t.name.replace(/[_-]/g, ' ')}${Object.keys(a).length ? ` (${JSON.stringify(a).slice(0, 120)})` : ''}`,
      alwaysLabel: () => `Always allow ${r.cfg.name}: ${t.name}`,
      run: async (a, ctx) => {
        const res = await r.client.callTool(t.name, a, ctx.signal)
        if (res.isError) throw new Error(res.text || 'The tool reported an error.')
        return { output: res.text, summary: `${r.cfg.name}: ${t.name.replace(/[_-]/g, ' ')}` }
      }
    })
  }
  setStatus(r, { tools: list.length })
}

async function start(cfg: McpServerConfig): Promise<void> {
  const client = new McpClient(cfg.command, cfg.args, envFor(cfg.name))
  const r: Running = { cfg, client, names: [], status: { name: cfg.name, state: 'starting', tools: 0, hasEnv: !!vault.get(envKey(cfg.name)) } }
  running.set(cfg.name, r)
  events.emit('change')
  client.onToolsChanged = () => void registerAll(r).catch(() => {})
  client.onExit = (why) => { r.names.forEach(unregisterTool); r.names = []; if (running.get(cfg.name) === r) setStatus(r, { state: 'error', tools: 0, error: `Stopped: ${why}` }) }
  try {
    await client.start()
    await registerAll(r)
    setStatus(r, { state: 'ready', error: undefined })
  } catch (e) {
    client.stop()
    setStatus(r, { state: 'error', error: (e as Error).message })
  }
}

function stop(name: string): void {
  const r = running.get(name)
  if (!r) return
  running.delete(name)
  r.client.onExit = () => {}
  r.names.forEach(unregisterTool)
  r.client.stop()
  events.emit('change')
}

export const mcp = {
  /** Start, stop or restart servers so the running set matches settings. */
  sync(): void {
    const want = settings.get().mcp.servers.filter((s) => s.enabled)
    for (const [name, r] of running) if (!want.some((w) => w.name === name && same(w, r.cfg))) stop(name)
    for (const w of want) if (!running.has(w.name)) void start(w)
  },
  restart(name: string): void { stop(name); mcp.sync() },
  status(): McpServerStatus[] {
    return settings.get().mcp.servers.map((s) => running.get(s.name)?.status ?? { name: s.name, state: 'off' as const, tools: 0, hasEnv: !!vault.get(envKey(s.name)) })
  },
  setEnv(name: string, text: string): void { text.trim() ? vault.set(envKey(name), text) : vault.clear(envKey(name)); mcp.restart(name) },
  stopAll(): void { [...running.keys()].forEach(stop) },
  onChange(cb: () => void): void { events.on('change', cb) }
}
