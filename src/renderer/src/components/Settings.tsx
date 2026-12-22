import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { ActionRecord, AiStatus, AiTestResult, AppInfo, DeepPartial, IntegrationStatus, LightInfo, McpServerConfig, McpServerStatus, Memory, UpdateStatus, MemoryCategory, Settings, ToolInfo, WindowMode } from '@shared/types'
import * as Ic from './icons'
import { NEURAL_VOICES, type Speaker } from '../voice/tts'
import { Row, Select, Slider, Toggle, timeOf, dayOf } from './ui'

export type Tab = 'ai' | 'voice' | 'memory' | 'personality' | 'computer' | 'connections' | 'plugins' | 'appearance' | 'app'
const TABS: [Tab, string][] = [['ai', 'AI'], ['voice', 'Voice'], ['memory', 'Memory'], ['personality', 'Personality'], ['computer', 'Computer'], ['connections', 'Connections'], ['plugins', 'Plug-ins'], ['appearance', 'Appearance'], ['app', 'Application']]
const set = (p: DeepPartial<Settings>) => window.juno.settings.update(p)

export function SettingsView({ s, info, tab, onTab, onClose, speaker }: { s: Settings; info: AppInfo; tab: Tab; onTab(t: Tab): void; onClose(): void; speaker: Speaker }) {
  return (
    <div className="settings">
      <nav aria-label="Settings sections">
        <button className="back" onClick={onClose}><Ic.Back /> Back</button>
        {TABS.map(([id, label]) => <button key={id} className={tab === id ? 'on' : ''} onClick={() => onTab(id)}>{label}</button>)}
      </nav>
      <section className="pane" key={tab}>
        {tab === 'ai' && <AiTab s={s} />}
        {tab === 'voice' && <VoiceTab s={s} info={info} speaker={speaker} />}
        {tab === 'memory' && <MemoryTab s={s} />}
        {tab === 'personality' && <PersonalityTab s={s} />}
        {tab === 'computer' && <ComputerTab s={s} />}
        {tab === 'connections' && <ConnectionsTab s={s} />}
        {tab === 'plugins' && <PluginsTab s={s} />}
        {tab === 'appearance' && <AppearanceTab s={s} />}
        {tab === 'app' && <AppTab s={s} info={info} />}
      </section>
    </div>
  )
}
const Group = ({ title, children }: { title?: string; children: ReactNode }) => <div className="group">{title && <h3>{title}</h3>}{children}</div>

function AiTab({ s }: { s: Settings }) {
  const [st, setSt] = useState<AiStatus | null>(null)
  const [key, setKey] = useState('')
  const [res, setRes] = useState<AiTestResult | null>(null)
  const [testing, setTesting] = useState(false)
  const [base, setBase] = useState(s.ai.baseUrl), [model, setModel] = useState(s.ai.model)
  const refresh = useCallback(() => window.juno.ai.status().then(setSt), [])
  useEffect(() => { void refresh() }, [refresh, s.ai.baseUrl, s.ai.model])
  const test = async () => { setTesting(true); setRes(null); await set({ ai: { baseUrl: base.trim(), model: model.trim() } }); setRes(await window.juno.ai.test()); setTesting(false); void refresh() }
  return (
    <>
      <h2>AI</h2>
      <p className="lede">Juno thinks with DeepSeek Flash through the Architect Inference API. Enter the values from your Architect dashboard. Juno never swaps in a different model.</p>
      <Group>
        <Row label="Provider"><span className="static">Architect Inference API</span></Row>
        <Row label="Base URL" hint="The OpenAI-compatible endpoint, ending before /chat/completions."><input className="field wide" value={base} placeholder="https://…" spellCheck={false} onChange={(e) => setBase(e.target.value)} onBlur={() => set({ ai: { baseUrl: base.trim() } })} /></Row>
        <Row label="Model id" hint="The exact DeepSeek Flash identifier Architect lists."><input className="field wide" value={model} placeholder="DeepSeek Flash model id" spellCheck={false} onChange={(e) => setModel(e.target.value)} onBlur={() => set({ ai: { model: model.trim() } })} /></Row>
        <Row label="Provider data retention" hint="Strict only uses providers that promise not to keep your conversations. Allowing it unlocks more models, but those providers may keep what you send."><Select label="Provider data retention" value={s.ai.retention} onChange={(x) => set({ ai: { retention: x } })} options={[['none', 'Strict (recommended)'], ['allowed', 'Allow providers to keep data']]} /></Row>
        <Row label="API key" hint={st?.hasKey ? (st.keySource === 'env' ? 'Using JUNO_ARCHITECT_API_KEY from the environment.' : 'Saved in your system keychain. It is never shown again.') : 'Stored encrypted in your system keychain, never in the app window.'}>
          <span className="inline">
            <input className="field" type="password" autoComplete="off" value={key} placeholder={st?.hasKey ? '••••••••••••' : 'Paste key'} onChange={(e) => setKey(e.target.value)} />
            <button className="btn" disabled={key.trim().length < 8} onClick={async () => { setSt(await window.juno.ai.saveKey(key)); setKey('') }}>Save</button>
            {st?.keySource === 'stored' && <button className="btn ghost" onClick={async () => setSt(await window.juno.ai.clearKey())}>Remove</button>}
          </span>
        </Row>
        {st && !st.secureStorage && <p className="warn">This system can’t encrypt stored secrets, so a key you save here is kept only until Juno quits. Set JUNO_ARCHITECT_API_KEY to keep one permanently.</p>}
      </Group>
      <Group title="Connection">
        <Row label="Status" hint={res ? res.detail : undefined}>
          <span className="inline"><span className={`pill ${res ? (res.ok ? 'ok' : 'bad') : st?.configured ? 'idle' : 'bad'}`}>{res ? res.message : st?.configured ? 'Not tested yet' : 'Not configured'}</span>
            <button className="btn" onClick={test} disabled={testing || !base.trim() || !model.trim() || !st?.hasKey}>{testing ? 'Testing…' : 'Test connection'}</button></span>
        </Row>
        {res?.availableModels && <ul className="chips">{res.availableModels.map((m) => <li key={m}><button className="btn sm" onClick={() => { setModel(m); void set({ ai: { model: m } }) }}>{m}</button></li>)}</ul>}
      </Group>
      <Group title="Behaviour">
        <Row label="Creativity" hint="Lower is steadier, higher is more varied."><Slider label="Creativity" value={s.ai.temperature} min={0} max={1.5} step={0.1} onChange={(v) => set({ ai: { temperature: v } })} /></Row>
        <Row label="Longest reply"><Slider label="Max tokens" value={s.ai.maxTokens} min={200} max={4000} step={100} onChange={(v) => set({ ai: { maxTokens: v } })} /></Row>
        <Row label="Timeout" hint="Seconds to wait for the provider before giving up."><Slider label="Timeout seconds" value={s.ai.timeoutSec} min={10} max={120} step={5} onChange={(v) => set({ ai: { timeoutSec: v } })} /></Row>
      </Group>
    </>
  )
}

function VoiceTab(props: { s: Settings; info: AppInfo; speaker: Speaker }) {
  const { s, info } = props
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [mics, setMics] = useState<MediaDeviceInfo[]>([])
  const [access, setAccess] = useState(info.micAccess)
  useEffect(() => {
    const load = () => setVoices(speechSynthesis.getVoices())
    load(); speechSynthesis.addEventListener('voiceschanged', load)
    return () => speechSynthesis.removeEventListener('voiceschanged', load)
  }, [])
  useEffect(() => { void navigator.mediaDevices.enumerateDevices().then((d) => setMics(d.filter((x) => x.kind === 'audioinput'))) }, [access])
  const v = s.voice
  return (
    <>
      <h2>Voice</h2>
      <p className="lede">Speech recognition runs on this device. Juno only hears you while the mic indicator is showing, and nothing is recorded to disk.</p>
      <Group title="Speaking">
        <Row label="Speak replies aloud"><Toggle label="Speak replies" on={v.autoSpeak} onChange={(x) => set({ voice: { autoSpeak: x } })} /></Row>
        <Row label="Voice engine" hint="Neural sounds natural and runs on this device (downloads about 90 MB once). System uses your operating system’s voices.">
          <Select label="Voice engine" value={v.engine} onChange={(x) => set({ voice: { engine: x } })} options={[['neural', 'Neural (recommended)'], ['system', 'System voice']]} />
        </Row>
        {v.engine === 'neural' ? (
          <Row label="Voice">
            <Select label="Neural voice" value={v.neuralVoice} onChange={(x) => set({ voice: { neuralVoice: x } })} options={NEURAL_VOICES} />
            <button className="btn" onClick={() => props.speaker.speak('Hi, I’m Juno. This is how I sound. Nice to meet you.')}>Preview</button>
          </Row>
        ) : (
          <Row label="Voice" hint={voices.length ? undefined : 'No system voices were found. Install one in your operating system’s speech settings.'}>
            <select className="field" aria-label="Voice" value={v.voiceURI} onChange={(e) => set({ voice: { voiceURI: e.target.value } })} disabled={!voices.length}>
              <option value="">System default</option>
              {voices.map((x) => <option key={x.voiceURI} value={x.voiceURI}>{x.name} ({x.lang})</option>)}
            </select>
            <button className="btn" disabled={!voices.length} onClick={() => props.speaker.speak('Hi, I’m Juno. This is how I sound. Nice to meet you.')}>Preview</button>
          </Row>
        )}
        <Row label="Speed"><Slider label="Speech speed" value={v.rate} min={0.6} max={1.6} step={0.05} onChange={(x) => set({ voice: { rate: x } })} /></Row>
        {v.engine === 'system' && <Row label="Pitch"><Slider label="Pitch" value={v.pitch} min={0.6} max={1.5} step={0.05} onChange={(x) => set({ voice: { pitch: x } })} /></Row>}
      </Group>
      <Group title="Listening">
        <Row label="Microphone access" hint={access === 'granted' ? 'Juno can use the microphone.' : access === 'denied' ? 'Blocked. Allow Juno in your system’s privacy settings, then restart Juno.' : 'Juno will ask the first time you use the mic.'}>
          <span className={`pill ${access === 'granted' ? 'ok' : access === 'denied' ? 'bad' : 'idle'}`}>{access === 'not-determined' ? 'Not asked yet' : access}</span>
          {access === 'not-determined' && <button className="btn" onClick={async () => setAccess(await window.juno.app.requestMic())}>Allow</button>}
        </Row>
        <Row label="Microphone">
          <select className="field" aria-label="Microphone" value={v.micDeviceId} onChange={(e) => set({ voice: { micDeviceId: e.target.value } })}>
            <option value="">System default</option>
            {mics.filter((m) => m.deviceId).map((m) => <option key={m.deviceId} value={m.deviceId}>{m.label || 'Microphone'}</option>)}
          </select>
        </Row>
        <Row label="Pause before I reply" hint="How long you can be quiet before Juno decides you’re done."><Slider label="Silence milliseconds" value={v.silenceMs} min={400} max={2000} step={100} onChange={(x) => set({ voice: { silenceMs: x } })} /></Row>
        <Row label="Interrupt by talking" hint="Speak over Juno to stop it. Works best with headphones."><Toggle label="Interrupt by talking" on={v.bargeIn} onChange={(x) => set({ voice: { bargeIn: x } })} /></Row>
        <Row label="Speech model" hint="Downloaded once (about 40 MB for tiny, 75 MB for base), then cached."><Select label="Speech model" value={v.sttModel} onChange={(x) => set({ voice: { sttModel: x } })} options={[['tiny.en', 'Tiny (fast)'], ['base.en', 'Base (more accurate)']]} /></Row>
      </Group>
      <Group title="Wake word">
        <Row label="Listen for a wake word" hint="Keeps the mic open and checks short clips on this device for your phrase. Only works in the full window, and shows a mic notice the whole time.">
          <Toggle label="Wake word" on={v.wakeWord.enabled} onChange={(x) => set({ voice: { wakeWord: { enabled: x } } })} />
        </Row>
        <Row label="Phrase"><input className="field" value={v.wakeWord.phrase} maxLength={40} onChange={(e) => set({ voice: { wakeWord: { phrase: e.target.value } } })} /></Row>
      </Group>
    </>
  )
}

const CATS: [MemoryCategory, string][] = [['profile', 'About you'], ['preference', 'Preference'], ['project', 'Project'], ['app', 'App'], ['instruction', 'Instruction'], ['other', 'Other']]
function MemoryTab({ s }: { s: Settings }) {
  const [items, setItems] = useState<Memory[]>([])
  const [draft, setDraft] = useState(''), [cat, setCat] = useState<MemoryCategory>('other')
  const [editing, setEditing] = useState<string | null>(null), [edit, setEdit] = useState('')
  const load = useCallback(() => window.juno.memory.list().then(setItems), [])
  useEffect(() => { void load(); return window.juno.memory.onChange(() => void load()) }, [load])
  return (
    <>
      <h2>Memory</h2>
      <p className="lede">What Juno remembers about you. It only uses these notes to help in conversation, and you can edit or delete any of them.</p>
      <Group title="Preferences">
        <Row label="Use memory in conversations"><Toggle label="Use memory" on={s.memory.enabled} onChange={(x) => set({ memory: { enabled: x } })} /></Row>
        <Row label="When Juno wants to remember something"><Select label="Save mode" value={s.memory.saveMode} onChange={(x) => set({ memory: { saveMode: x } })} options={[['ask', 'Ask me first'], ['auto', 'Save automatically'], ['off', 'Never save']]} /></Row>
        <Row label="Notes shared per message" hint="Only the most relevant ones are sent."><Slider label="Notes per message" value={s.memory.maxInContext} min={2} max={20} step={1} onChange={(x) => set({ memory: { maxInContext: x } })} /></Row>
      </Group>
      <Group title={`Remembered (${items.length})`}>
        <form className="add" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) { void window.juno.memory.add(draft, cat); setDraft('') } }}>
          <input className="field wide" placeholder="Tell Juno something to remember" value={draft} maxLength={300} onChange={(e) => setDraft(e.target.value)} aria-label="New memory" />
          <Select label="Category" value={cat} onChange={setCat} options={CATS} />
          <button className="btn" disabled={!draft.trim()}>Add</button>
        </form>
        {items.length === 0 && <p className="muted">Nothing yet. Juno will suggest memories as you talk, and you can add your own above.</p>}
        <ul className="mems">
          {items.map((m) => (
            <li key={m.id}>
              {editing === m.id ? (
                <form onSubmit={(e) => { e.preventDefault(); void window.juno.memory.update(m.id, edit, m.category); setEditing(null) }} className="add">
                  <input className="field wide" autoFocus value={edit} maxLength={300} onChange={(e) => setEdit(e.target.value)} aria-label="Edit memory" />
                  <button className="btn">Save</button><button type="button" className="btn ghost" onClick={() => setEditing(null)}>Cancel</button>
                </form>
              ) : (
                <>
                  <div className="mt"><span>{m.text}</span><small>{CATS.find((c) => c[0] === m.category)?.[1]} · {m.source === 'juno' ? 'saved by Juno' : 'added by you'} · {dayOf(m.updatedAt)}</small></div>
                  <button className="btn sm ghost" onClick={() => { setEditing(m.id); setEdit(m.text) }}>Edit</button>
                  <button className="icon sm" aria-label="Delete memory" onClick={() => window.juno.memory.remove(m.id)}><Ic.Trash /></button>
                </>
              )}
            </li>
          ))}
        </ul>
        {items.length > 0 && <button className="btn danger" onClick={() => { if (confirm('Delete everything Juno remembers about you?')) void window.juno.memory.clear() }}>Forget everything</button>}
      </Group>
    </>
  )
}

function PersonalityTab({ s }: { s: Settings }) {
  return (
    <>
      <h2>Personality</h2>
      <p className="lede">Juno’s core character stays the same. These nudge how it comes across.</p>
      <Group>
        <Row label="Tone"><Select label="Tone" value={s.persona.tone} onChange={(x) => set({ persona: { tone: x } })} options={[['balanced', 'Warm and relaxed'], ['playful', 'Playful'], ['concise', 'Short and direct']]} /></Row>
        <Row label="Your own notes" hint="Anything you want Juno to keep in mind, such as how to address you. Safety rules can’t be overridden."><textarea className="field wide" rows={4} maxLength={600} value={s.persona.custom} onChange={(e) => set({ persona: { custom: e.target.value } })} /></Row>
      </Group>
    </>
  )
}

const AREAS: [string, RegExp][] = [
  ['Apps and browser', /^(open_app|open_url|browser_|open_url_in_browser|play_youtube|open_directions|close_app)/],
  ['Files', /^(find_files|list_directory|read_text_file|reveal_in_folder|create_text_file|move_to_trash|make_folder|move_file|copy_file|append_text_file|search_file_contents|download_file|open_file)$/],
  ['Music', /^spotify_/], ['Home', /^(lights_|ha_)/],
  ['Web and answers', /^(web_search|fetch_webpage|get_weather|get_news|convert_currency|crypto_price|define_word|wikipedia_summary|current_time)$/],
  ['Notes, lists and reminders', /^(notes_|todo$|set_reminder|list_reminders|cancel_reminder|compose_email|add_calendar_event)/],
  ['Computer settings', /^(system_control|system_info|set_dark_mode|set_brightness|lock_screen|open_settings|copy_to_clipboard|read_clipboard)$/],
  ['Memory', /^(remember|update_memory|forget)$/]
]
function groupTools(tools: ToolInfo[]): [string, ToolInfo[]][] {
  const out = new Map<string, ToolInfo[]>()
  for (const t of tools) {
    const plug = /^mcp_([a-z0-9-]+)_/.exec(t.name)?.[1]
    const area = plug ? `Plug-in: ${plug}` : AREAS.find(([, re]) => re.test(t.name))?.[0] ?? 'Other'
    out.set(area, [...(out.get(area) ?? []), t])
  }
  return [...out]
}

function PluginsTab({ s }: { s: Settings }) {
  const [st, setSt] = useState<McpServerStatus[]>([])
  const [draft, setDraft] = useState({ name: '', command: '' })
  const [envFor, setEnvFor] = useState<string | null>(null), [env, setEnv] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => { const load = () => void window.juno.mcp.status().then(setSt); load(); return window.juno.mcp.onChange(load) }, [])
  const save = (servers: McpServerConfig[]) => set({ mcp: { servers } }).then(() => setErr(''), (e: Error) => setErr(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')))
  // "npx -y @modelcontextprotocol/server-github" → command + args. Quoted parts stay together.
  const split = (line: string) => (line.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((x) => x.replace(/^(["'])(.*)\1$/, '$2'))
  const add = () => {
    const [command, ...args] = split(draft.command.trim())
    const name = draft.name.trim().toLowerCase()
    if (!command || !name) return
    void save([...s.mcp.servers, { name, command, args, enabled: true }]).then(() => setDraft({ name: '', command: '' }))
  }
  const stateText = (x?: McpServerStatus) => !x || x.state === 'off' ? 'Off' : x.state === 'starting' ? 'Starting…' : x.state === 'ready' ? `${x.tools} tools ready` : 'Not running'
  return (
    <>
      <h2>Plug-ins</h2>
      <p className="lede">Plug-ins are MCP servers: small programs that give Juno new abilities, such as GitHub, Notion, Slack, Google Drive, databases or your own scripts. Their tools ask before running until you allow them in Settings → Computer.</p>
      <Group title="Installed">
        {s.mcp.servers.length === 0 && <p className="muted">None yet. Most plug-ins run with Node.js installed (nodejs.org). Add one below.</p>}
        {s.mcp.servers.map((srv) => {
          const x = st.find((y) => y.name === srv.name)
          return (
            <div key={srv.name}>
              <Row label={srv.name} hint={`${srv.command} ${srv.args.join(' ')}`}>
                <span className="inline">
                  <span className={`pill ${x?.state === 'ready' ? 'ok' : x?.state === 'error' ? 'bad' : 'idle'}`}>{stateText(x)}</span>
                  <button className="btn ghost" onClick={() => { setEnvFor(envFor === srv.name ? null : srv.name); setEnv('') }}>{x?.hasEnv ? 'Change keys' : 'Add keys'}</button>
                  {srv.enabled && <button className="btn ghost" onClick={() => window.juno.mcp.restart(srv.name)}>Restart</button>}
                  <Toggle label={`Turn ${srv.name} on`} on={srv.enabled} onChange={(on) => save(s.mcp.servers.map((y) => (y.name === srv.name ? { ...y, enabled: on } : y)))} />
                  <button className="btn ghost" onClick={() => { if (confirm(`Remove the ${srv.name} plug-in?`)) void save(s.mcp.servers.filter((y) => y.name !== srv.name)) }}>Remove</button>
                </span>
              </Row>
              {x?.error && <p className="warn">{x.error}</p>}
              {envFor === srv.name && (
                <div className="add">
                  <textarea className="field wide" rows={3} spellCheck={false} value={env} placeholder={'One per line, for example\nGITHUB_PERSONAL_ACCESS_TOKEN=ghp_…'} onChange={(e) => setEnv(e.target.value)} />
                  <button className="btn" onClick={() => window.juno.mcp.setEnv(srv.name, env).then(() => setEnvFor(null))}>Save keys</button>
                  <span className="muted">Stored encrypted. Saving an empty box removes them.</span>
                </div>
              )}
            </div>
          )
        })}
      </Group>
      <Group title="Add a plug-in">
        <Row label="Name" hint="A short name, like github."><input className="field" value={draft.name} spellCheck={false} placeholder="github" onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Row>
        <Row label="Command" hint="The command from the plug-in’s instructions."><input className="field wide" value={draft.command} spellCheck={false} placeholder="npx -y @modelcontextprotocol/server-github" onChange={(e) => setDraft({ ...draft, command: e.target.value })} /></Row>
        <div className="add"><button className="btn primary" disabled={!draft.name.trim() || !draft.command.trim()} onClick={add}>Add plug-in</button></div>
        {err && <p className="warn">{err}</p>}
        <p className="muted">Popular ones: GitHub (npx -y @modelcontextprotocol/server-github), Notion (npx -y @notionhq/notion-mcp-server), Filesystem (npx -y @modelcontextprotocol/server-filesystem C:\Users\you\Projects), Fetch (uvx mcp-server-fetch). A plug-in can do anything its program can, so only add ones you trust.</p>
      </Group>
    </>
  )
}

function ComputerTab({ s }: { s: Settings }) {
  const [tools, setTools] = useState<ToolInfo[]>([])
  const [log, setLog] = useState<ActionRecord[]>([])
  const load = useCallback(() => { void window.juno.hands.tools().then(setTools); void window.juno.hands.history().then(setLog) }, [])
  useEffect(() => { load() }, [load, s.hands.permissions, s.hands.enabled, s.memory.saveMode])
  return (
    <>
      <h2>Computer</h2>
      <p className="lede">Juno can only use the tools listed here, never arbitrary commands. Anything that changes or reads your data asks first unless you say otherwise. Deleting always asks.</p>
      <Group>
        <Row label="Let Juno control this computer"><Toggle label="Computer control" on={s.hands.enabled} onChange={(x) => set({ hands: { enabled: x } })} /></Row>
      </Group>
      {groupTools(tools).map(([area, list]) => (
        <details key={area} className="toolgroup">
          <summary><span>{area}</span><small>{list.filter((t) => t.permission !== 'deny').length} of {list.length} on</small></summary>
          {list.map((t) => (
            <Row key={t.name} label={t.name.replace(/^mcp_[a-z0-9-]+_/, '').replace(/_/g, ' ')} hint={t.description}>
              <select className="field" aria-label={`${t.name} permission`} value={t.permission} onChange={(e) => window.juno.hands.setPermission(t.name, e.target.value as 'allow' | 'ask' | 'deny').then(load)}>
                {!t.locked && <option value="allow">Allow</option>}
                <option value="ask">Ask first</option>
                <option value="deny">Block</option>
              </select>
            </Row>
          ))}
        </details>
      ))}
      <Group title="Apps Juno may open without asking">
        {s.hands.allowedApps.length === 0 && <p className="muted">None yet. Choose “Always allow” when Juno asks to open an app.</p>}
        <ul className="chips">{s.hands.allowedApps.map((a) => <li key={a}><button className="btn sm" onClick={() => set({ hands: { allowedApps: s.hands.allowedApps.filter((x) => x !== a) } })}>{a} <Ic.Close /></button></li>)}</ul>
      </Group>
      <Group title="Folders Juno can see">
        <p className="muted">Documents, Downloads and Desktop are included. Credential and key files are always off limits.</p>
        <ul className="chips">{s.hands.folders.map((f) => <li key={f}><button className="btn sm" title={f} onClick={() => set({ hands: { folders: s.hands.folders.filter((x) => x !== f) } })}>{f} <Ic.Close /></button></li>)}</ul>
        <button className="btn" onClick={() => window.juno.hands.addFolder()}>Add folder…</button>
      </Group>
      <Group title="Activity">
        {log.length === 0 ? <p className="muted">Nothing yet. Every action Juno takes shows up here.</p> : (
          <>
            <ul className="log">{log.slice(0, 60).map((r) => <li key={r.id} className={r.status}><i /><span>{r.summary}{r.detail ? <small> — {r.detail}</small> : null}</span><time>{dayOf(r.at)} {timeOf(r.at)}</time></li>)}</ul>
            <button className="btn ghost" onClick={() => window.juno.hands.clearHistory().then(load)}>Clear history</button>
          </>
        )}
      </Group>
    </>
  )
}

function ConnectionsTab({ s }: { s: Settings }) {
  const api = window.juno.integrations
  const [st, setSt] = useState<IntegrationStatus | null>(null)
  const [msg, setMsg] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState('')
  const [clientId, setClientId] = useState(s.integrations.spotify.clientId)
  const [bridges, setBridges] = useState<string[]>([]), [hueIp, setHueIp] = useState(s.integrations.hue.bridgeIp)
  const [haUrl, setHaUrl] = useState(s.integrations.homeAssistant.url), [haToken, setHaToken] = useState('')
  const [lights, setLights] = useState<LightInfo[] | null>(null)
  useEffect(() => { void api.status().then(setSt) }, [api])
  // Runs one action, shows its result or plain-language error next to the control that caused it.
  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key); setMsg((m) => ({ ...m, [key]: '' }))
    try { await fn() } catch (e) { setMsg((m) => ({ ...m, [key]: (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') })) }
    setBusy('')
  }
  const note = (k: string) => msg[k] && <p className="warn">{msg[k]}</p>
  return (
    <>
      <h2>Connections</h2>
      <p className="lede">Let Juno reach your music and your home. Everything here is optional, and keys and tokens are stored encrypted on this computer, never in the app window.</p>
      <Group title="Spotify">
        <p className="muted">Playback control needs Spotify Premium. Create a free app at developer.spotify.com/dashboard, add the redirect address below, and paste its Client ID. There is no secret to copy.</p>
        <Row label="Redirect address" hint="Add this exactly to your Spotify app."><code className="static">{st?.spotify.redirectUri}</code></Row>
        <Row label="Client ID"><span className="inline">
          <input className="field wide" value={clientId} spellCheck={false} placeholder="Client ID" onChange={(e) => setClientId(e.target.value)} onBlur={() => set({ integrations: { spotify: { clientId: clientId.trim() } } }).then(() => api.status().then(setSt))} />
        </span></Row>
        <Row label="Account" hint={st?.spotify.connected ? 'Juno can play, pause, skip and queue.' : 'Opens Spotify in your browser to sign in.'}><span className="inline">
          <span className={`pill ${st?.spotify.connected ? 'ok' : 'idle'}`}>{st?.spotify.connected ? 'Connected' : 'Not connected'}</span>
          {st?.spotify.connected
            ? <button className="btn ghost" onClick={async () => setSt(await api.spotifyDisconnect())}>Disconnect</button>
            : <button className="btn" disabled={!clientId.trim() || busy === 'sp'} onClick={() => run('sp', async () => { await set({ integrations: { spotify: { clientId: clientId.trim() } } }); setSt(await api.spotifyConnect()) })}>{busy === 'sp' ? 'Waiting for browser…' : 'Connect'}</button>}
        </span></Row>
        {note('sp')}
      </Group>
      <Group title="Smart lights">
        <p className="muted">WiZ bulbs on your Wi-Fi are found automatically (turn on “Allow local communication” in the WiZ app). Hue and anything else goes through the connections below.</p>
        <Row label="Look for lights now" hint="Juno also scans whenever you ask it to."><span className="inline">
          <button className="btn" disabled={busy === 'scan'} onClick={() => run('scan', async () => setLights(await api.scanLights()))}>{busy === 'scan' ? 'Scanning…' : 'Scan'}</button>
        </span></Row>
        {note('scan')}
        {lights && (lights.length ? <ul className="chips">{lights.map((l) => <li key={l.id}><span className="btn sm" title={l.backend}>{l.name} · {l.on ? 'on' : 'off'}</span></li>)}</ul> : <p className="muted">No lights found. Check that they are on the same Wi-Fi as this computer.</p>)}
      </Group>
      <Group title="Philips Hue">
        <Row label="Bridge" hint={st?.hue.paired ? 'Paired. Juno can control your Hue lights.' : 'Find the bridge, press its round button, then pair.'}><span className="inline">
          {st?.hue.paired
            ? <><span className="pill ok">Paired · {st.hue.bridgeIp}</span><button className="btn ghost" onClick={async () => setSt(await api.hueForget())}>Forget</button></>
            : <>
              <input className="field" value={hueIp} spellCheck={false} placeholder="Bridge IP" onChange={(e) => setHueIp(e.target.value)} />
              <button className="btn" disabled={busy === 'hf'} onClick={() => run('hf', async () => { const f = await api.hueFind(); setBridges(f); if (f[0]) setHueIp(f[0]); else throw new Error('No Hue bridge found on this network.') })}>Find</button>
              <button className="btn" disabled={!hueIp.trim() || busy === 'hp'} onClick={() => run('hp', async () => setSt(await api.huePair(hueIp.trim())))}>{busy === 'hp' ? 'Pairing…' : 'Pair'}</button>
            </>}
        </span></Row>
        {bridges.length > 1 && <ul className="chips">{bridges.map((b) => <li key={b}><button className="btn sm" onClick={() => setHueIp(b)}>{b}</button></li>)}</ul>}
        {note('hf')}{note('hp')}
      </Group>
      <Group title="Home Assistant">
        <p className="muted">Covers thermostats, plugs, blinds, TVs and most other brands. In Home Assistant open your profile and create a long-lived access token.</p>
        <Row label="Address"><input className="field wide" value={haUrl} spellCheck={false} placeholder="http://homeassistant.local:8123" onChange={(e) => setHaUrl(e.target.value)} /></Row>
        <Row label="Access token" hint={st?.homeAssistant.hasToken ? 'Saved and encrypted.' : undefined}><span className="inline">
          <input className="field" type="password" autoComplete="off" value={haToken} placeholder={st?.homeAssistant.hasToken ? '••••••••••••' : 'Paste token'} onChange={(e) => setHaToken(e.target.value)} />
          <button className="btn" disabled={haToken.trim().length < 10 || !haUrl.trim() || busy === 'ha'} onClick={() => run('ha', async () => { setSt(await api.haSaveToken(haUrl.trim(), haToken.trim())); setHaToken('') })}>{busy === 'ha' ? 'Checking…' : 'Save'}</button>
          {st?.homeAssistant.hasToken && <button className="btn ghost" onClick={async () => setSt(await api.haForget())}>Remove</button>}
        </span></Row>
        {note('ha')}
      </Group>
    </>
  )
}

function AppearanceTab({ s }: { s: Settings }) {
  const a = s.appearance
  return (
    <>
      <h2>Appearance</h2>
      <Group>
        <Row label="Theme"><Select label="Theme" value={a.theme} onChange={(x) => set({ appearance: { theme: x } })} options={[['void', 'Void (near black)'], ['dusk', 'Dusk (deep indigo)']]} /></Row>
        <Row label="Animation" hint="Reduced slows the sphere and removes the floating motion."><Select label="Animation" value={a.motion} onChange={(x) => set({ appearance: { motion: x } })} options={[['system', 'Follow system'], ['full', 'Full'], ['reduced', 'Reduced']]} /></Row>
        <Row label="Sphere glow"><Slider label="Sphere glow" value={a.orbGlow} min={0} max={1} step={0.05} onChange={(x) => set({ appearance: { orbGlow: x } })} /></Row>
        <Row label="Show message times"><Toggle label="Show message times" on={a.showTimestamps} onChange={(x) => set({ appearance: { showTimestamps: x } })} /></Row>
      </Group>
    </>
  )
}

function Updates() {
  const [u, setU] = useState<UpdateStatus | null>(null)
  useEffect(() => { const load = () => void window.juno.updates.status().then(setU); load(); return window.juno.updates.onChange(load) }, [])
  if (!u) return null
  const text = {
    idle: 'Checks automatically.', unsupported: 'Updates work in the installed app only.', checking: 'Checking…', none: 'You have the latest version.',
    available: `Version ${u.version} is out.`, downloading: `Downloading ${u.version ?? ''}${u.percent !== undefined ? ` (${u.percent}%)` : ''}…`,
    ready: `Version ${u.version} is ready.`, error: `Couldn’t check: ${u.error}`
  }[u.state]
  return (
    <Group title="Updates">
      <Row label="Juno updates" hint={text}>
        <span className="inline">
          {u.state === 'ready' ? <button className="btn primary" onClick={() => window.juno.updates.install()}>Restart to update</button>
            : u.state === 'available' ? <button className="btn primary" onClick={() => window.juno.updates.install()}>Download</button>
            : <button className="btn" disabled={u.state === 'unsupported' || u.state === 'checking' || u.state === 'downloading'} onClick={() => window.juno.updates.check().then(setU)}>Check now</button>}
        </span>
      </Row>
    </Group>
  )
}

function AppTab({ s, info }: { s: Settings; info: AppInfo }) {
  const a = s.app
  const mode = (m: WindowMode) => window.juno.window.setMode(m)
  return (
    <>
      <h2>Application</h2>
      <Group title="Window">
        <Row label="Layout"><span className="inline"><button className="btn" onClick={() => mode('full')}>Full window</button><button className="btn" onClick={() => mode('compact')}>Compact</button><button className="btn" onClick={() => mode('floating')}>Floating Juno</button></span></Row>
        <Row label="Open Juno as"><Select label="Start mode" value={a.startMode} onChange={(x) => set({ app: { startMode: x } })} options={[['full', 'Full window'], ['compact', 'Compact window'], ['floating', 'Floating sphere']]} /></Row>
        <Row label="Floating sphere opacity" hint="Lower it so it stays out of the way."><Slider label="Floating opacity" value={a.floatOpacity} min={0.4} max={1} step={0.05} onChange={(x) => set({ app: { floatOpacity: x } })} /></Row>
        <Row label="Keep running in the tray when closed" hint="Needed for the wake word and the shortcut."><Toggle label="Close to tray" on={a.closeToTray} onChange={(x) => set({ app: { closeToTray: x } })} /></Row>
      </Group>
      <Group title="General">
        <Row label="Open at login"><Toggle label="Launch at login" on={a.launchAtLogin} onChange={(x) => set({ app: { launchAtLogin: x } })} /></Row>
        <Row label="Summon shortcut" hint="Electron accelerator, for example CommandOrControl+Alt+J."><input className="field" value={a.hotkey} spellCheck={false} onChange={(e) => set({ app: { hotkey: e.target.value } })} /></Row>
        <Row label="Version"><span className="static">{info.version} on {info.platform}</span></Row>
      </Group>
      <Updates />
    </>
  )
}
