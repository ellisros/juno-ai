import { useEffect, useState } from 'react'
import type { AiStatus, IntegrationStatus, McpServerStatus } from '@shared/types'
import type { Tab } from './Settings'

interface Row { area: string; say: string; setup?: { label: string; tab: Tab } }

/** What Juno can do right now, as things to say, and where to switch on what isn't ready. */
export function Starters({ onSay, onSetup }: { onSay(t: string): void; onSetup(t: Tab): void }) {
  const [int, setInt] = useState<IntegrationStatus | null>(null)
  const [plugins, setPlugins] = useState<McpServerStatus[]>([])
  const [ai, setAi] = useState<AiStatus | null>(null)
  useEffect(() => {
    void window.juno.ai.status().then(setAi)
    void window.juno.integrations.status().then(setInt)
    const load = () => void window.juno.mcp.status().then(setPlugins)
    load(); return window.juno.mcp.onChange(load)
  }, [])
  const ready = plugins.filter((p) => p.state === 'ready')
  const rows: Row[] = [
    int?.spotify.connected
      ? { area: 'Music', say: 'Play something upbeat on Spotify' }
      : { area: 'Music', say: 'Find Daft Punk on Spotify', setup: { label: 'Connect Spotify to let me press play', tab: 'connections' } },
    { area: 'Home', say: 'Find my smart lights', setup: int && !int.hue.paired && !int.homeAssistant.hasToken ? { label: 'Add Hue or Home Assistant', tab: 'connections' } : undefined },
    { area: 'Web', say: 'Search lo-fi beats on YouTube in Firefox' },
    { area: 'Today', say: 'What’s the weather and the news?' },
    { area: 'Computer', say: 'Turn the volume down to 30%' },
    { area: 'Notes', say: 'Remind me to stretch in 20 minutes' },
    ready.length
      ? { area: 'Plug-ins', say: `What can you do with ${ready.map((p) => p.name).join(' and ')}?` }
      : { area: 'Plug-ins', say: 'What else can you do?', setup: { label: 'Add GitHub, Notion, Slack and more', tab: 'plugins' } }
  ]
  if (ai && !ai.hasKey) return <FirstRun onReady={setAi} onSetup={onSetup} />
  return (
    <ul className="starters">
      {rows.map((r) => (
        <li key={r.area}>
          <span className="area">{r.area}</span>
          <span className="lines">
            <button className="say" onClick={() => onSay(r.say)}>{r.say}</button>
            {r.setup && <button className="setup" onClick={() => onSetup(r.setup!.tab)}>{r.setup.label}</button>}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** First launch: the only thing Juno needs before it can think is the Architect key. Base URL and model are already filled in. */
function FirstRun({ onReady, onSetup }: { onReady(s: AiStatus): void; onSetup(t: Tab): void }) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const connect = async () => {
    setBusy(true); setMsg(null)
    try {
      await window.juno.ai.saveKey(key.trim())
      const t = await window.juno.ai.test()
      setMsg({ ok: t.ok, text: t.ok ? 'Connected. Say hi!' : `${t.message}${t.detail ? ` ${t.detail}` : ''}` })
      if (t.ok) setTimeout(async () => onReady(await window.juno.ai.status()), 900)
    } catch (e) { setMsg({ ok: false, text: (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }) }
    setBusy(false)
  }
  return (
    <form className="firstrun" onSubmit={(e) => { e.preventDefault(); if (key.trim().length >= 8 && !busy) void connect() }}>
      <p className="firstrun-lede">First, give me a brain. Paste your Architect API key and I’ll connect to DeepSeek Flash.</p>
      <div className="firstrun-row">
        <input className="field" type="password" autoComplete="off" aria-label="Architect API key" placeholder="sk-architect-…" value={key} onChange={(e) => setKey(e.target.value)} autoFocus />
        <button className="btn primary" disabled={key.trim().length < 8 || busy}>{busy ? 'Connecting…' : 'Connect'}</button>
      </div>
      {msg && <p className={msg.ok ? 'firstrun-ok' : 'warn'} role="status">{msg.text}</p>}
      <p className="muted">Stored encrypted in your system keychain. Different endpoint or model? <button type="button" className="setup" onClick={() => onSetup('ai')}>Open AI settings</button></p>
    </form>
  )
}
