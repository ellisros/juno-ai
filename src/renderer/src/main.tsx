import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { AppInfo, Settings } from '@shared/types'
import { App } from './App'
import '@fontsource-variable/recursive/full.css'
import './styles.css'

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
  return boot && settings ? <App info={boot.info} settings={settings} /> : null
}
createRoot(document.getElementById('root')!).render(<Root />)
