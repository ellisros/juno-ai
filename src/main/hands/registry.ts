import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { ActionRecord, ConfirmDecision, ConfirmRequest, Permission, Settings, ToolInfo, ToolRisk } from '@shared/types'
import type { WireTool } from '../brain/provider'
import { JsonStore } from '../store'
import { settings } from '../settings'

export interface ToolContext {
  signal: AbortSignal
  confirm(req: ConfirmRequest): Promise<ConfirmDecision>
}
export interface ToolResult { output: unknown; summary: string }

export interface ToolDef<S extends z.ZodType = z.ZodType> {
  name: string
  description: string
  schema: S
  risk: ToolRisk
  /** Used when the user has not chosen a permission. Destructive tools ignore it and always ask. */
  defaultPermission: Permission
  /** JSON Schema sent to the model instead of one derived from `schema` (plug-in tools bring their own). */
  jsonSchema?: Record<string, unknown>
  /** Hide the tool from the model entirely when false. */
  available?(s: Settings): boolean
  describe(args: z.infer<S>): string
  /** Return true to skip the prompt (e.g. an app the user already allowed). */
  preapproved?(args: z.infer<S>, s: Settings): boolean
  alwaysLabel?(args: z.infer<S>): string
  onAlways?(args: z.infer<S>): void
  run(args: z.infer<S>, ctx: ToolContext): Promise<ToolResult>
}

export interface Outcome { ok: boolean; denied?: boolean; modelText: string; summary: string }

const history = new JsonStore<{ items: ActionRecord[] }>('actions.json', { items: [] }, true)
const tools = new Map<string, ToolDef>()

export function registerTool<S extends z.ZodType>(t: ToolDef<S>): void { tools.set(t.name, t as unknown as ToolDef) }

export function unregisterTool(name: string): void { tools.delete(name) }

export function effectivePermission(t: ToolDef, s: Settings): Permission {
  const chosen = s.hands.permissions[t.name]
  if (t.risk === 'destructive') return chosen === 'deny' ? 'deny' : 'ask'
  return chosen ?? t.defaultPermission
}

export const hands = {
  info(): ToolInfo[] {
    const s = settings.get()
    return [...tools.values()].map((t) => ({
      name: t.name, description: t.description, risk: t.risk,
      permission: effectivePermission(t, s), locked: t.risk === 'destructive'
    }))
  },
  wireTools(): WireTool[] {
    const s = settings.get()
    if (!s.hands.enabled) return []
    return [...tools.values()].filter((t) => effectivePermission(t, s) !== 'deny' && (t.available?.(s) ?? true))
      .map((t) => ({ type: 'function' as const, function: { name: t.name, description: t.description, parameters: t.jsonSchema ?? z.toJSONSchema(t.schema, { target: 'draft-7' }) } }))
  },
  history: (): ActionRecord[] => [...history.get().items].reverse(),
  clearHistory(): void { history.update((d) => { d.items = [] }) },

  /** Validate → check permission → confirm if needed → run → record. The model never executes anything directly. */
  async execute(name: string, rawArgs: string, ctx: ToolContext): Promise<Outcome> {
    const started = Date.now()
    const record = (status: ActionRecord['status'], summary: string, detail?: string) =>
      history.update((d) => {
        d.items.push({ id: randomUUID(), at: Date.now(), tool: name, summary, status, detail, durationMs: Date.now() - started })
        if (d.items.length > 500) d.items.splice(0, d.items.length - 500)
      })
    const s = settings.get()
    const tool = tools.get(name)
    if (!tool || !s.hands.enabled || tool.available?.(s) === false) {
      const why = !tool ? `Unknown tool “${name}”.` : 'Computer control is switched off.'
      record('error', why)
      return { ok: false, modelText: `Error: ${why}`, summary: why }
    }
    let parsed: unknown
    try { parsed = JSON.parse(rawArgs || '{}') } catch {
      return { ok: false, modelText: 'Error: arguments were not valid JSON. Retry with a valid JSON object.', summary: 'Invalid tool arguments' }
    }
    const check = tool.schema.safeParse(parsed)
    if (!check.success) {
      const msg = check.error.issues.map((i) => `${i.path.join('.') || 'args'}: ${i.message}`).join('; ')
      record('error', `Invalid arguments for ${name}`, msg)
      return { ok: false, modelText: `Error: invalid arguments (${msg}).`, summary: `Invalid arguments for ${name}` }
    }
    const args = check.data
    const summary = tool.describe(args)
    const perm = effectivePermission(tool, s)
    if (perm === 'deny') {
      record('denied', summary, 'Disabled in settings')
      return { ok: false, denied: true, modelText: 'The user has disabled this tool. Do not retry; tell them how to enable it if relevant.', summary: `${summary} (disabled)` }
    }
    const needsAsk = tool.risk === 'destructive' || (perm === 'ask' && !tool.preapproved?.(args, s))
    if (needsAsk) {
      const decision = await ctx.confirm({
        id: randomUUID(), tool: name, risk: tool.risk, summary,
        alwaysLabel: tool.risk === 'destructive' ? undefined : tool.alwaysLabel?.(args) ?? `Always allow ${name.replace(/_/g, ' ')}`
      })
      if (decision === 'deny') {
        record('denied', summary, 'Declined by user')
        return { ok: false, denied: true, modelText: 'The user declined this action. Do not retry it; acknowledge and offer an alternative.', summary: `${summary} (declined)` }
      }
      if (decision === 'always' && tool.risk !== 'destructive') {
        if (tool.onAlways) tool.onAlways(args)
        else settings.update({ hands: { permissions: { ...settings.get().hands.permissions, [name]: 'allow' } } })
      }
    }
    try {
      const r = await tool.run(args, ctx)
      record('ok', r.summary)
      return { ok: true, modelText: JSON.stringify(r.output), summary: r.summary }
    } catch (err) {
      const msg = (err as Error).message || 'Failed'
      record('error', summary, msg)
      return { ok: false, modelText: `Error: ${msg}`, summary: `${summary} — failed: ${msg}` }
    }
  }
}
