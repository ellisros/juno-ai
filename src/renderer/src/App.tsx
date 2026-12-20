import { useEffect, useMemo, useState } from 'react'
import type { AppInfo, Settings, WindowMode } from '@shared/types'
import { Composer, ConfirmSheet, Exchange, greetingFor, Transcript } from './components/Chat'
import { HistoryDrawer } from './components/History'
import * as Ic from './components/icons'
import { SettingsView, type Tab } from './components/Settings'
import { Orb } from './orb/Orb'
import { useJuno } from './state/useJuno'

function useReducedMotion(s: Settings): boolean {
  const [sys, setSys] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const q = matchMedia('(prefers-reduced-motion: reduce)'), h = () => setSys(q.matches)
    q.addEventListener('change', h); return () => q.removeEventListener('change', h)
  }, [])
  return s.appearance.motion === 'reduced' || (s.appearance.motion === 'system' && sys)
}

export function App({ info, settings }: { info: AppInfo; settings: Settings }) {
  const [mode, setMode] = useState<WindowMode>(info.mode)
  useEffect(() => window.juno.window.onMode(setMode), [])
  const j = useJuno({ ...info, mode }, settings)
  const reduced = useReducedMotion(settings)
  const [view, setView] = useState<'chat' | 'settings'>('chat')
  const [tab, setTab] = useState<Tab>('ai')
  const [drawer, setDrawer] = useState(false)
  const [thread, setThread] = useState(false)
  const greeting = useMemo(greetingFor, [])
  const hasMsgs = j.messages.length > 0 || !!j.streamText
  const wake = settings.voice.wakeWord

  const toggleMic = () => {
    if (j.micMode === 'wake') void window.juno.settings.update({ voice: { wakeWord: { enabled: false } } }).then(() => j.setMicMode('off'))
    else void j.setMicMode(j.micMode === 'off' ? 'once' : 'off')
  }
  const openSettings = (t: Tab) => { setTab(t); setView('settings'); setDrawer(false) }
  const orb = <Orb state={j.state} levelRef={j.levelRef} glow={settings.appearance.orbGlow} reducedMotion={reduced} />
  const speakToggle = () => window.juno.settings.update({ voice: { autoSpeak: !settings.voice.autoSpeak } })

  if (mode === 'floating') return (
    <div className="float" data-state={j.state}>
      <div className="float-bubble" hidden={!j.streamText && !j.messages.length}>
        <p>{j.streamText || [...j.messages].reverse().find((m) => m.role === 'assistant' && m.content)?.content || ''}</p>
      </div>
      {j.confirm && <ConfirmSheet req={j.confirm} onAnswer={j.answer} />}
      <button className="float-orb" onClick={toggleMic} aria-label={j.micActive ? 'Stop listening' : 'Talk to Juno'}>{orb}</button>
      <div className="float-caption">{j.caption}</div>
      <div className="float-bar">
        <Composer busy={j.busy} micMode={j.micMode} micError={j.micError} speaking={j.speaking} speakOn={settings.voice.autoSpeak} wakePhrase={wake.phrase}
          onSend={(t) => j.send(t)} onCancel={j.cancel} onMic={toggleMic} onSpeakToggle={speakToggle} onStopSpeaking={j.stopSpeaking} />
        <div className="float-tools">
          <button className="icon sm" aria-label="Open full window" onClick={() => window.juno.window.setMode('full')}><Ic.Back /></button>
          <button className="icon sm" aria-label="Hide Juno" onClick={() => window.juno.window.close()}><Ic.Close /></button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="app" data-mode={mode} data-state={j.state}>
      <header className="titlebar">
        <span className="word">juno</span>
        <div className="tools">
          <button className="icon" aria-label="Conversations" title="Conversations" onClick={() => setDrawer(true)}><Ic.History /></button>
          <button className={`icon ${thread ? 'lit' : ''}`} aria-label={thread ? 'Back to centre view' : 'Full conversation'} title={thread ? 'Back to centre view' : 'Full conversation'} aria-pressed={thread} onClick={() => { setThread(!thread); setView('chat') }}><Ic.List /></button>
          <button className="icon" aria-label="Memory" title="What Juno remembers" onClick={() => openSettings('memory')}><Ic.Brain /></button>
          <button className="icon" aria-label="Settings" title="Settings" onClick={() => openSettings('ai')}><Ic.Gear /></button>
          <span className="sep" />
          <button className="icon" aria-label={mode === 'compact' ? 'Full window' : 'Compact window'} title={mode === 'compact' ? 'Full window' : 'Compact window'} onClick={() => window.juno.window.setMode(mode === 'compact' ? 'full' : 'compact')}><Ic.Compact /></button>
          <button className="icon" aria-label="Floating Juno" title="Floating Juno" onClick={() => window.juno.window.setMode('floating')}><Ic.Float /></button>
          <button className="icon" aria-label="Minimise" onClick={() => window.juno.window.minimize()}><Ic.Minus /></button>
          <button className="icon" aria-label="Close" onClick={() => window.juno.window.close()}><Ic.Close /></button>
        </div>
      </header>

      {view === 'settings' ? (
        <SettingsView s={settings} info={info} tab={tab} onTab={setTab} onClose={() => setView('chat')} speaker={j.speaker} />
      ) : (
        <main className={thread ? `stage ${hasMsgs ? 'has-msgs' : 'fresh'}` : `hero ${hasMsgs ? 'talking' : ''}`} data-state={j.state}>
          {thread ? (
            <>
              <div className="orb-wrap">{orb}</div>
              <div className="caption" role="status" aria-live="polite" data-state={j.state}>{j.caption}</div>
              <Transcript messages={j.messages} streamText={j.streamText} busy={j.busy} showTimes={settings.appearance.showTimestamps}
                error={j.error} onDismissError={j.dismissError} onSuggest={(t) => j.send(t)} name={greeting} />
            </>
          ) : (
            <>
              <div className="orb-wrap">{orb}</div>
              <Exchange messages={j.messages} streamText={j.streamText} busy={j.busy} error={j.error} onDismissError={j.dismissError}
                onSuggest={(t) => j.send(t)} greeting={greeting} caption={j.caption} state={j.state} />
            </>
          )}
          <div className="dock">
            {j.confirm && <ConfirmSheet req={j.confirm} onAnswer={j.answer} />}
            <Composer busy={j.busy} micMode={j.micMode} micError={j.micError} speaking={j.speaking} speakOn={settings.voice.autoSpeak} wakePhrase={wake.phrase}
              onSend={(t) => j.send(t)} onCancel={j.cancel} onMic={toggleMic} onSpeakToggle={speakToggle} onStopSpeaking={j.stopSpeaking} />
          </div>
        </main>
      )}
      {drawer && <HistoryDrawer list={j.list} activeId={j.activeId} onOpen={(id) => { void j.open(id); setView('chat') }} onNew={() => { void j.newChat(); setView('chat') }} onRemove={j.removeChat} onClose={() => setDrawer(false)} />}
    </div>
  )
}
