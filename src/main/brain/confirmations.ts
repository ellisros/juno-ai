import type { ConfirmDecision, ConfirmRequest } from '@shared/types'

const pending = new Map<string, (d: ConfirmDecision) => void>()
const TIMEOUT_MS = 120_000

/** Resolves with the user's decision; declines on timeout or cancellation so nothing runs unattended. */
export function requestConfirmation(req: ConfirmRequest, announce: (r: ConfirmRequest) => void, signal: AbortSignal): Promise<ConfirmDecision> {
  return new Promise((resolve) => {
    const done = (d: ConfirmDecision) => { clearTimeout(t); signal.removeEventListener('abort', onAbort); pending.delete(req.id); resolve(d) }
    const onAbort = () => done('deny')
    const t = setTimeout(() => done('deny'), TIMEOUT_MS)
    signal.addEventListener('abort', onAbort, { once: true })
    pending.set(req.id, done)
    announce(req)
  })
}

export function answerConfirmation(id: string, decision: ConfirmDecision): void { pending.get(id)?.(decision) }
