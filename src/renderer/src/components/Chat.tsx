import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ConfirmDecision, ConfirmRequest, Message } from '@shared/types'
import type { MicMode } from '../state/useJuno'
import * as Ic from './icons'
import { timeOf } from './ui'

const SUGGESTIONS = ['What can you do?', 'Open my Downloads', 'Surprise me']

export function Transcript({ messages, streamText, busy, showTimes, error, onDismissError, onSuggest, name }: {
  messages: Message[]; streamText: string; busy: boolean; showTimes: boolean
  error: { message: string; hint?: string } | null; onDismissError(): void; onSuggest(t: string): void; name: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  useLayoutEffect(() => { const el = ref.current; if (el && stick.current) el.scrollTop = el.scrollHeight }, [messages, streamText, error])
  const empty = messages.length === 0 && !streamText

  if (empty) return (
    <div className="empty">
      <p className="greeting">{name}</p>
      <div className="suggest">{SUGGESTIONS.map((s) => <button key={s} onClick={() => onSuggest(s)}>{s}</button>)}</div>
      {error && <ErrorNote error={error} onDismiss={onDismissError} />}
    </div>
  )
  return (
    <div className="transcript" ref={ref} onScroll={(e) => { const t = e.currentTarget; stick.current = t.scrollHeight - t.scrollTop - t.clientHeight < 60 }}>
      <div className="thread">
        {messages.map((m) => {
          if (m.role === 'tool') return <div key={m.id} className={`act ${m.toolOk ? 'ok' : 'bad'}`}><i />{m.toolSummary}</div>
          if (m.role === 'assistant' && !m.content) return null
          return (
            <div key={m.id} className={`msg ${m.role}`}>
              <p>{m.content}</p>
              {showTimes && <time>{timeOf(m.createdAt)}{m.via === 'voice' ? ' · voice' : ''}</time>}
            </div>
          )
        })}
        {streamText && <div className="msg assistant live"><p>{streamText}</p></div>}
        {busy && !streamText && <div className="dots" aria-label="Juno is thinking"><i /><i /><i /></div>}
        {error && <ErrorNote error={error} onDismiss={onDismissError} />}
      </div>
    </div>
  )
}

/** The centred "now" view: your last words above the sphere, Juno's reply beneath it. */
export function Exchange({ messages, streamText, busy, error, onDismissError, onSuggest, greeting, caption, state }: {
  messages: Message[]; streamText: string; busy: boolean; error: { message: string; hint?: string } | null
  onDismissError(): void; onSuggest(t: string): void; greeting: string; caption: string; state: string
}) {
  const lastUser = messages.map((m) => m.role).lastIndexOf('user')
  const user = lastUser >= 0 ? messages[lastUser] : null
  const since = lastUser >= 0 ? messages.slice(lastUser + 1) : []
  const reply = streamText || [...since].reverse().find((m) => m.role === 'assistant' && m.content)?.content || ''
  const acts = since.filter((m) => m.role === 'tool')
  const fresh = !user && !streamText
  return (
    <>
      <div className="hero-top">{user && <p className="said" key={user.id}>{user.content}</p>}</div>
      <div className="hero-bot">
        <div className="caption" role="status" aria-live="polite" data-state={state}>{caption}</div>
        {fresh && (
          <>
            <p className="greeting">{greeting}</p>
            <div className="suggest">{SUGGESTIONS.map((s) => <button key={s} onClick={() => onSuggest(s)}>{s}</button>)}</div>
          </>
        )}
        {acts.map((m) => <div key={m.id} className={`act ${m.toolOk ? 'ok' : 'bad'}`}><i />{m.toolSummary}</div>)}
        {reply && <p className="reply">{reply}</p>}
        {busy && !reply && !acts.length && <div className="dots" aria-label="Juno is thinking"><i /><i /><i /></div>}
        {error && <ErrorNote error={error} onDismiss={onDismissError} />}
      </div>
    </>
  )
}

const ErrorNote = ({ error, onDismiss }: { error: { message: string; hint?: string }; onDismiss(): void }) => (
  <div className="errnote" role="alert">
    <div><b>{error.message}</b>{error.hint && <span> {error.hint}</span>}</div>
    <button onClick={onDismiss} aria-label="Dismiss"><Ic.Close /></button>
  </div>
)

export function ConfirmSheet({ req, onAnswer }: { req: ConfirmRequest; onAnswer(d: ConfirmDecision): void }) {
  const allow = useRef<HTMLButtonElement>(null)
  useEffect(() => { allow.current?.focus() }, [req.id])
  return (
    <div className={`confirm ${req.risk}`} role="alertdialog" aria-label="Confirm action" onKeyDown={(e) => { if (e.key === 'Escape') onAnswer('deny') }}>
      <div className="confirm-text">
        <span>{req.risk === 'destructive' ? 'Juno wants to permanently change something' : 'Juno wants to'}</span>
        <strong>{req.summary}</strong>
      </div>
      <div className="confirm-btns">
        <button className="btn primary" ref={allow} onClick={() => onAnswer('allow')}>Allow</button>
        {req.alwaysLabel && <button className="btn" onClick={() => onAnswer('always')}>{req.alwaysLabel}</button>}
        <button className="btn ghost" onClick={() => onAnswer('deny')}>Don’t allow</button>
      </div>
    </div>
  )
}

export function Composer({ busy, micMode, micError, speaking, speakOn, wakePhrase, onSend, onCancel, onMic, onSpeakToggle, onStopSpeaking }: {
  busy: boolean; micMode: MicMode; micError: string | null; speaking: boolean; speakOn: boolean; wakePhrase: string
  onSend(t: string): void; onCancel(): void; onMic(): void; onSpeakToggle(): void; onStopSpeaking(): void
}) {
  const [text, setText] = useState('')
  const ta = useRef<HTMLInputElement>(null)
  const submit = () => { if (text.trim() && !busy) { onSend(text); setText('') } }
  const micLabel = micMode === 'off' ? 'Talk to Juno' : micMode === 'wake' ? 'Turn off wake word listening' : 'Stop listening'
  return (
    <div className="composer-wrap">
      {(micMode !== 'off' || micError) && (
        <div className={`micstate ${micError ? 'err' : ''}`} role="status">
          <i />{micError ?? (micMode === 'wake' ? `Mic is on, waiting for “${wakePhrase}”. Audio stays on this device.` : micMode === 'handsfree' ? 'Mic is on (hands-free).' : 'Mic is on.')}
        </div>
      )}
      <div className="composer">
        <input ref={ta} value={text} placeholder="Say something to Juno" aria-label="Message" maxLength={8000}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }} />
        <button className="icon" onClick={speaking ? onStopSpeaking : onSpeakToggle} aria-label={speaking ? 'Stop speaking' : speakOn ? 'Mute spoken replies' : 'Speak replies'} title={speaking ? 'Stop speaking' : speakOn ? 'Spoken replies on' : 'Spoken replies off'}>
          {speakOn ? <Ic.Speaker /> : <Ic.SpeakerOff />}
        </button>
        <button className={`icon mic ${micMode !== 'off' ? 'on' : ''}`} onClick={onMic} aria-label={micLabel} aria-pressed={micMode !== 'off'} title={micLabel}>
          {micMode === 'off' ? <Ic.Mic /> : <Ic.MicOff />}
        </button>
        {busy
          ? <button className="icon send" onClick={onCancel} aria-label="Stop"><Ic.Stop /></button>
          : <button className="icon send" onClick={submit} disabled={!text.trim()} aria-label="Send"><Ic.Send /></button>}
      </div>
    </div>
  )
}

export const greetingFor = () => {
  const h = new Date().getHours()
  return h < 5 ? 'Still up? I’m here.' : h < 12 ? 'Good morning.' : h < 18 ? 'Hey there.' : 'Good evening.'
}
