import { Component, useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { AppInfo, Settings } from '@shared/types'
import { App } from './App'
import '@fontsource-variable/recursive/full.css'
import './styles.css'

/** A render error shows a way back instead of a blank window. Conversations and settings live in the main process, so reloading loses nothing. */
class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="crash" role="alert">
        <h1>Oops, I tripped over something.</h1>
        <p className="muted">Your chats and settings are safe. Reloading usually fixes it.</p>
        <pre>{this.state.error.message}</pre>
        <p><button className="btn primary" onClick={() => location.reload()}>Reload Juno</button></p>
      </div>
    )
  }
}

function Root() {
  const [boot, setBoot] = useState<{ info: AppInfo; settings: Settings } | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  useEffect(() => {
    void (async () => {
      if (import.meta.env.DEV && !window.juno) (await import('./dev/mock')).installMock() // browser preview only
      const [info, s] = await Promise.all([window.juno.app.info(), window.juno.settings.get()])
      setBoot({ info, settings: s }); setSettings(s)
    })()
    return () => {}
  }, [])
  useEffect(() => (boot ? window.juno.settings.onChange(setSettings) : undefined), [boot])
  useEffect(() => {
    if (!settings || !boot) return
    document.documentElement.dataset.theme = settings.appearance.theme
    document.documentElement.dataset.mode = boot.info.mode
  }, [settings, boot])
  return boot && settings ? <Boundary><App info={boot.info} settings={settings} /></Boundary> : null
}
createRoot(document.getElementById('root')!).render(<Root />)
