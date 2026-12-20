import { useEffect, useState } from 'react'
import type { IntegrationStatus, McpServerStatus } from '@shared/types'
import type { Tab } from './Settings'

interface Row { area: string; say: string; setup?: { label: string; tab: Tab } }

/** What Juno can do right now, as things to say, and where to switch on what isn't ready. */
export function Starters({ onSay, onSetup }: { onSay(t: string): void; onSetup(t: Tab): void }) {
  const [int, setInt] = useState<IntegrationStatus | null>(null)
  const [plugins, setPlugins] = useState<McpServerStatus[]>([])
  useEffect(() => {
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
