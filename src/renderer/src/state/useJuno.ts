import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AppInfo, ChatEvent, ConfirmDecision, ConfirmRequest, ConversationMeta, JunoState, Message, Settings } from '@shared/types'
import { Mic } from '../voice/mic'
import { cleanTranscript, Stt } from '../voice/stt'
import { Speaker } from '../voice/tts'

export type MicMode = 'off' | 'once' | 'handsfree' | 'wake'
const api = () => window.juno
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

/** Central controller: wires chat events, voice, and the character's state together. */
export function useJuno(info: AppInfo, settings: Settings) {
  const [list, setList] = useState<ConversationMeta[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [streamText, setStreamText] = useState('')
  const [busy, setBusy] = useState(false)
  const [actions, setActions] = useState<Map<string, string>>(new Map())
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null)
  const [error, setError] = useState<{ message: string; hint?: string; code: string } | null>(null)
  const [errorUntil, setErrorUntil] = useState(0)
  const [micMode, setMicModeState] = useState<MicMode>('off')
  const [heard, setHeard] = useState(false) // speech currently detected
  const [transcribing, setTranscribing] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [sttProgress, setSttProgress] = useState<number | null>(null)
  const [micError, setMicError] = useState<string | null>(null)
  const [ttsProgress, setTtsProgress] = useState<number | null>(null)
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null)
  const [, tick] = useState(0)

  const levelRef = useRef(0)
  const micLevel = useRef(0)
  const S = useRef(settings); S.current = settings
  const active = useRef<string | null>(null); active.current = activeId
  const busyRef = useRef(false); busyRef.current = busy
  const modeRef = useRef<MicMode>('off'); modeRef.current = micMode
  const spokenRun = useRef(false)

  const speaker = useMemo(() => {
    const sp = new Speaker(() => ({ engine: S.current.voice.engine, neuralVoice: S.current.voice.neuralVoice, voiceURI: S.current.voice.voiceURI, rate: S.current.voice.rate, pitch: S.current.voice.pitch }))
    sp.onChange = setSpeaking
    sp.onProgress = setTtsProgress
    sp.onNotice = setVoiceNotice
    return sp
  }, [])
  const stt = useRef<Stt | null>(null)
  const getStt = () => {
    if (!stt.current) { stt.current = new Stt(S.current.voice.sttModel); stt.current.onProgress = setSttProgress }
    return stt.current
  }
  useEffect(() => { if (stt.current) { stt.current.dispose(); stt.current = null } }, [settings.voice.sttModel])
  const mic = useRef<Mic | null>(null)

  // ── conversations ──────────────────────────────────────────────
  const refreshList = useCallback(async () => setList(await api().chat.list()), [])
  const open = useCallback(async (id: string | null) => {
    speaker.stop(); setStreamText(''); setBusy(false); setError(null); setConfirm(null); setActions(new Map())
    setActiveId(id)
    setMessages(id ? (await api().chat.get(id))?.messages ?? [] : [])
  }, [speaker])
  useEffect(() => {
    void (async () => {
      const l = await api().chat.list(); setList(l)
      if (l[0] && info.mode !== 'compact') await open(l[0].id)
    })()
    return api().chat.onListChange(() => void refreshList())
  }, [info.mode, open, refreshList])

  const newChat = useCallback(async () => { await open(null) }, [open])
  const removeChat = useCallback(async (id: string) => {
    await api().chat.remove(id)
    if (active.current === id) await open(null)
    await refreshList()
  }, [open, refreshList])

  // ── chat events ────────────────────────────────────────────────
  useEffect(() => api().chat.onEvent((e: ChatEvent) => {
    if (e.conversationId !== active.current) return
    const mine = e.originId === info.originId
    switch (e.type) {
      case 'message':
        setMessages((m) => (m.some((x) => x.id === e.message.id) ? m.map((x) => (x.id === e.message.id ? e.message : x)) : [...m, e.message]))
        if (e.message.role === 'assistant') setStreamText('')
        break
      case 'start': setBusy(true); setStreamText(''); setError(null); if (mine && S.current.voice.autoSpeak) speaker.begin(); spokenRun.current = mine; break
      case 'delta': setStreamText((t) => t + e.text); if (spokenRun.current && S.current.voice.autoSpeak) speaker.feed(e.text); break
      case 'tool_start': setActions((a) => new Map(a).set(e.callId, e.summary)); break
      case 'tool_confirm': setConfirm(e.confirm); break
      case 'tool_end':
        setActions((a) => { const n = new Map(a); n.delete(e.callId); return n })
        setConfirm(null)
        break
      case 'done': setBusy(false); setConfirm(null); setActions(new Map()); if (spokenRun.current) speaker.end(); break
      case 'error':
        setBusy(false); setConfirm(null); setActions(new Map()); setStreamText(''); speaker.stop()
        setError({ message: e.message, hint: e.hint, code: e.code }); setErrorUntil(Date.now() + 6000)
        setTimeout(() => tick((n) => n + 1), 6100)
        break
    }
  }), [info.originId, speaker])

  const send = useCallback(async (text: string, via: 'voice' | 'text' = 'text') => {
    const t = text.trim()
    if (!t || busyRef.current) return
    let id = active.current
    if (!id) { id = (await api().chat.create()).id; active.current = id; setActiveId(id); setMessages([]) }
    setBusy(true); setError(null)
    try { await api().chat.send(id, t, via) } catch (err) { setBusy(false); setError({ message: (err as Error).message, code: 'unknown' }); setErrorUntil(Date.now() + 6000) }
  }, [])
  const cancel = useCallback(() => { speaker.stop(); if (active.current) void api().chat.cancel(active.current); setBusy(false) }, [speaker])
  const answer = useCallback((d: ConfirmDecision) => { if (confirm) void api().hands.confirm(confirm.id, d); setConfirm(null) }, [confirm])

  // ── voice ──────────────────────────────────────────────────────
  const handleUtterance = useCallback(async (pcm: Float32Array) => {
    setTranscribing(true)
    try {
      const text = cleanTranscript(await getStt().transcribe(pcm))
      if (!text) return
      const mode = modeRef.current
      if (mode === 'wake') {
        const phrase = norm(S.current.voice.wakeWord.phrase), heardText = norm(text), at = heardText.indexOf(phrase)
        if (!phrase || at < 0) return
        api().window.summon()
        const rest = heardText.slice(at + phrase.length).trim()
        if (rest.split(' ').length >= 2) void send(rest, 'voice')
        else setMicMode('once')
        return
      }
      void send(text, 'voice')
    } catch (err) {
      setMicError((err as Error).message)
    } finally { setTranscribing(false); setSttProgress(null) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [send])

  const closeMic = useCallback(() => { mic.current?.close(); mic.current = null; micLevel.current = 0; setHeard(false) }, [])
  const setMicMode = useCallback(async (m: MicMode) => {
    setMicError(null)
    if (m === modeRef.current && mic.current) return
    closeMic(); modeRef.current = m; setMicModeState(m)
    if (m === 'off') return
    try {
      if (info.micAccess === 'denied') throw new Error('Microphone access is blocked for Juno in your system settings.')
      if (info.micAccess === 'not-determined') await api().app.requestMic()
      getStt().preload()
      mic.current = await Mic.open({
        deviceId: S.current.voice.micDeviceId || undefined,
        silenceMs: m === 'wake' ? 700 : S.current.voice.silenceMs,
        onLevel: (l) => { micLevel.current = l },
        onSpeechStart: () => {
          setHeard(true)
          if (S.current.voice.bargeIn && (speaker.speaking || busyRef.current)) cancel() // talking over Juno interrupts it
        },
        onUtterance: (pcm) => {
          setHeard(false)
          if (modeRef.current === 'once') { closeMic(); modeRef.current = 'off'; setMicModeState('off') }
          void handleUtterance(pcm)
        }
      })
    } catch (err) {
      const e = err as Error
      setMicError(e.name === 'NotAllowedError' ? 'Microphone permission was denied.' : e.name === 'NotFoundError' ? 'No microphone was found.' : e.message)
      modeRef.current = 'off'; setMicModeState('off')
    }
  }, [cancel, closeMic, handleUtterance, info.micAccess, speaker])

  // While Juno talks or thinks, only an obvious interruption (or nothing) opens the gate.
  useEffect(() => {
    if (!mic.current) return
    const occupied = speaking || busy
    mic.current.gate = occupied ? (settings.voice.bargeIn && micMode !== 'wake' ? 'barge' : 'off') : 'listen'
  }, [speaking, busy, micMode, settings.voice.bargeIn])

  // Hands-free: after Juno finishes, keep the conversation open. Wake word re-arms itself.
  useEffect(() => { if (micMode === 'wake' && !settings.voice.wakeWord.enabled) void setMicMode('off') }, [micMode, settings.voice.wakeWord.enabled, setMicMode])
  useEffect(() => {
    if (info.mode === 'full' && settings.voice.wakeWord.enabled && modeRef.current === 'off') void setMicMode('wake')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.voice.wakeWord.enabled, micMode])
  useEffect(() => api().window.onSummon(() => { if (modeRef.current === 'off' || modeRef.current === 'wake') void setMicMode('once') }), [setMicMode])
  useEffect(() => () => { closeMic(); speaker.dispose(); stt.current?.dispose() }, [closeMic, speaker])
  // Fetch the voice model quietly in the background (full and compact windows only).
  useEffect(() => {
    if (info.mode === 'floating' || !settings.voice.autoSpeak || settings.voice.engine !== 'neural') return
    const t = setTimeout(() => speaker.preload(), 2500)
    return () => clearTimeout(t)
  }, [info.mode, settings.voice.autoSpeak, settings.voice.engine, speaker])

  // One loop owns the orb's level so it can follow the mic or the voice.
  useEffect(() => {
    let raf = 0
    const loop = () => { levelRef.current = speaker.speaking ? speaker.level() : micLevel.current; raf = requestAnimationFrame(loop) }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [speaker])

  // ── derived state ──────────────────────────────────────────────
  const action = [...actions.values()].pop()
  const capturing = micMode === 'once' || micMode === 'handsfree' || heard
  let state: JunoState = 'idle', caption = ''
  if (Date.now() < errorUntil && error) { state = 'error'; caption = error.message }
  else if (confirm) { state = 'working'; caption = 'waiting for your OK' }
  else if (action) { state = 'working'; caption = action }
  else if (speaking || streamText) { state = 'speaking' }
  else if (busy || transcribing) { state = 'thinking'; caption = transcribing ? 'transcribing…' : 'thinking' }
  else if (capturing) { state = 'listening'; caption = heard ? 'listening' : 'go ahead, i’m listening' }
  if (sttProgress !== null && state !== 'error') caption = `getting speech model ready · ${sttProgress}%`
  else if (ttsProgress !== null && state !== 'error') caption = `getting my voice ready · ${ttsProgress}%`

  return {
    list, activeId, messages, streamText, busy, confirm, error, state, caption, levelRef, micMode, micError: micError ?? voiceNotice, speaking, speaker,
    micActive: micMode !== 'off',
    open, newChat, removeChat, send, cancel, answer, setMicMode, stopSpeaking: () => speaker.stop(),
    dismissError: () => { setError(null); setErrorUntil(0) }
  }
}
